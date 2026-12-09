# -*- coding: utf-8 -*-
"""
Service quản lý và thực thi Lịch Hẹn Gửi Báo Cáo Tự Động (/autodidong).
Đến giờ hẹn (giờ Việt Nam UTC+7), tự động:
1. Truy vấn số liệu mới nhất tại thời điểm chạy
2. Tạo nội dung báo cáo (Gemini AI hoặc mẫu chuẩn)
3. Cắt/ghép ảnh bảng PNG trên server (Pillow)
4. Gửi lên nhóm/DM NetChat và ghi lịch sử AutoReportLog
"""

import json
import threading
import time
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional

from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from backend.database import SessionLocal
from backend.models.auto_report import AutoReportSchedule, AutoReportLog, NetChatGroup, AutoScheduleHistory
from backend.services.autodidong_service import (
    get_autodidong_settings,
    save_autodidong_settings,
    fetch_report_dataset,
    build_template_report,
    generate_report_with_gemini,
)
from backend.services.table_image_service import render_report_images_bytes
from backend.services import netchat_service


_scheduler_lock = threading.Lock()
_scheduler_stop_event = threading.Event()
_scheduler_thread: Optional[threading.Thread] = None


def build_schedule_snapshot(sched: AutoReportSchedule) -> str:
    """Chụp toàn bộ cấu hình lịch hẹn để lưu vào lịch sử và hỗ trợ khôi phục nếu bị xóa nhầm."""
    payload = {
        "name": sched.name,
        "schedule_time": sched.schedule_time,
        "frequency": sched.frequency,
        "days_of_week": sched.days_of_week,
        "run_date": sched.run_date,
        "scope": sched.scope,
        "source_type": sched.source_type,
        "source_id": sched.source_id,
        "sub_id": sched.sub_id,
        "tag": sched.tag,
        "report_title_hint": sched.report_title_hint,
        "exclude_tu_choi": bool(sched.exclude_tu_choi),
        "sort_by": sched.sort_by,
        "sort_order": sched.sort_order,
        "only_no_progress_yesterday": bool(sched.only_no_progress_yesterday),
        "max_groups": sched.max_groups,
        "max_employees": sched.max_employees,
        "use_gemini": bool(sched.use_gemini),
        "custom_instruction": sched.custom_instruction or "",
        "image_mode": sched.image_mode,
        "max_emp_rows_img": sched.max_emp_rows_img,
        "target_type": sched.target_type,
        "netchat_group_id": sched.netchat_group_id,
        "channel_id": sched.channel_id,
        "channel_name": sched.channel_name,
        "dm_username": sched.dm_username,
        "root_id": sched.root_id,
    }
    return json.dumps(payload, ensure_ascii=False)


def record_schedule_history(
    db: Session,
    sched: AutoReportSchedule,
    action: str,
    status: str = "OK",
    detail: Optional[str] = None,
    report_name: Optional[str] = None,
    channel_name: Optional[str] = None,
    commit: bool = False,
):
    """Ghi 1 dòng lịch sử thao tác / chạy lịch hẹn vào bảng auto_schedule_histories."""
    entry = AutoScheduleHistory(
        schedule_id=sched.id,
        schedule_name=sched.name,
        action=action,
        status=status,
        schedule_time=sched.schedule_time,
        frequency=sched.frequency,
        report_name=report_name or sched.report_title_hint or sched.scope,
        channel_name=channel_name or sched.channel_name or (f"DM @{sched.dm_username}" if sched.dm_username else None),
        detail=detail,
        snapshot_json=build_schedule_snapshot(sched),
    )
    db.add(entry)
    if commit:
        db.commit()


def _now_vn() -> datetime:
    return datetime.utcnow() + timedelta(hours=7)


def _parse_hhmm(time_str: str) -> Optional[int]:
    try:
        parts = str(time_str or "").strip().split(":")
        if len(parts) != 2:
            return None
        hh = int(parts[0])
        mm = int(parts[1])
        if 0 <= hh <= 23 and 0 <= mm <= 59:
            return hh * 60 + mm
        return None
    except Exception:
        return None


def _matches_day(sched: AutoReportSchedule, dt_vn: datetime) -> bool:
    freq = (sched.frequency or "daily").strip()
    date_str = dt_vn.strftime("%Y-%m-%d")
    wd = dt_vn.weekday()  # 0=Mon .. 6=Sun

    if freq == "daily":
        return True
    if freq == "weekdays":
        return wd in (0, 1, 2, 3, 4)
    if freq == "custom_days":
        raw_days = [d.strip() for d in (sched.days_of_week or "").split(",") if d.strip() != ""]
        return str(wd) in raw_days
    if freq == "once":
        if sched.run_date:
            return sched.run_date.strip() == date_str
        return True
    return True


def _is_schedule_due_now(sched: AutoReportSchedule, now_vn: datetime) -> bool:
    if not sched.is_active:
        return False
    today_str = now_vn.strftime("%Y-%m-%d")
    if sched.last_run_date == today_str:
        return False
    sched_min = _parse_hhmm(sched.schedule_time)
    if sched_min is None:
        return False
    if not _matches_day(sched, now_vn):
        return False
    now_min = now_vn.hour * 60 + now_vn.minute
    diff = now_min - sched_min
    # Trigger inside a 5-minute window starting at the exact scheduled minute
    return 0 <= diff <= 5


def compute_next_run_display(sched: AutoReportSchedule) -> str:
    if not sched.is_active:
        return "Đang tạm dừng"
    sched_min = _parse_hhmm(sched.schedule_time)
    if sched_min is None:
        return "Giờ không hợp lệ"

    now_vn = _now_vn()
    today_str = now_vn.strftime("%Y-%m-%d")
    now_min = now_vn.hour * 60 + now_vn.minute
    hhmm = f"{sched_min // 60:02d}:{sched_min % 60:02d}"

    if sched.frequency == "once":
        target_date = (sched.run_date or today_str).strip()
        if sched.last_run_date == target_date:
            return "Đã chạy xong"
        if target_date == today_str:
            return f"Hôm nay lúc {hhmm}" if now_min <= sched_min + 5 else f"Đã qua ({target_date} {hhmm})"
        return f"{target_date} lúc {hhmm}"

    # Search next 8 days
    day_names = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"]
    for offset in range(0, 8):
        cand_dt = now_vn + timedelta(days=offset)
        cand_str = cand_dt.strftime("%Y-%m-%d")
        if offset == 0:
            if sched.last_run_date == today_str or now_min > sched_min + 5:
                continue
        if _matches_day(sched, cand_dt):
            if offset == 0:
                return f"Hôm nay lúc {hhmm}"
            if offset == 1:
                return f"Ngày mai lúc {hhmm}"
            return f"{day_names[cand_dt.weekday()]} ({cand_dt.strftime('%d/%m')}) lúc {hhmm}"
    return f"Hằng ngày lúc {hhmm}"


def _resolve_target_channel(db: Session, sched: AutoReportSchedule, settings: Dict[str, Any]) -> Dict[str, str]:
    target_type = (sched.target_type or "group").strip().lower()
    if target_type == "dm":
        uname = (sched.dm_username or "").strip().lstrip("@")
        if not uname:
            raise ValueError("Chưa cấu hình username người nhận DM!")
        bot_uid = settings.get("netchat_bot_user_id") or ""
        if not bot_uid:
            me = netchat_service.get_bot_me(
                settings["netchat_base_url"],
                settings["netchat_bot_token"],
                verify_ssl=settings["netchat_ssl_verify"],
                ignore_proxy=settings["netchat_ignore_proxy"],
            )
            bot_uid = me.get("id", "")
            if bot_uid:
                save_autodidong_settings(db, {"netchat_bot_user_id": bot_uid})
        target_user = netchat_service.get_user_by_username(
            settings["netchat_base_url"],
            settings["netchat_bot_token"],
            uname,
            verify_ssl=settings["netchat_ssl_verify"],
            ignore_proxy=settings["netchat_ignore_proxy"],
        )
        target_uid = target_user.get("id", "")
        if not target_uid:
            raise ValueError(f"Không tìm thấy user NetChat @{uname}")
        dm = netchat_service.create_direct_channel(
            settings["netchat_base_url"],
            settings["netchat_bot_token"],
            bot_uid,
            target_uid,
            verify_ssl=settings["netchat_ssl_verify"],
            ignore_proxy=settings["netchat_ignore_proxy"],
        )
        ch_id = dm.get("id", "")
        if not ch_id:
            raise ValueError(f"Không tạo được kênh DM với @{uname}")
        return {"channel_id": ch_id, "channel_name": f"DM @{target_user.get('username') or uname}"}

    # Group channel
    if sched.netchat_group_id:
        grp = db.query(NetChatGroup).filter(NetChatGroup.id == sched.netchat_group_id).first()
        if grp and grp.channel_id:
            return {"channel_id": grp.channel_id.strip(), "channel_name": grp.name}
    if sched.channel_id and sched.channel_id.strip():
        return {"channel_id": sched.channel_id.strip(), "channel_name": sched.channel_name or sched.channel_id.strip()}
    raise ValueError("Chưa chọn nhóm NetChat đích để gửi!")


def execute_schedule_job(db: Session, sched: AutoReportSchedule, manual: bool = False) -> Dict[str, Any]:
    """
    Chạy trọn quy trình báo cáo hẹn giờ với số liệu thực tế tại thời điểm kích hoạt:
    Fetch dataset -> Generate text (Gemini/Template) -> Render PNG images -> Send NetChat -> Log.
    """
    report_name = sched.report_title_hint or sched.name or sched.scope
    resolved_ch_id = sched.channel_id or ""
    resolved_ch_name = sched.channel_name or (f"DM @{sched.dm_username}" if sched.target_type == "dm" else "")
    message_text = ""
    image_count = 0

    try:
        settings = get_autodidong_settings(db)
        target_info = _resolve_target_channel(db, sched, settings)
        resolved_ch_id = target_info["channel_id"]
        resolved_ch_name = target_info["channel_name"]

        # 1. Fetch fresh live dataset right now
        dataset = fetch_report_dataset(
            db=db,
            scope=sched.scope,
            source_type=sched.source_type,
            source_id=sched.source_id,
            sub_id=sched.sub_id,
            tag=sched.tag,
            exclude_tu_choi=bool(sched.exclude_tu_choi),
            sort_by=sched.sort_by or "overdue",
            sort_order=sched.sort_order or "desc",
        )
        report_name = dataset.get("report_title") or report_name

        # 2. Generate message text
        if sched.use_gemini:
            gen = generate_report_with_gemini(
                db=db,
                dataset=dataset,
                only_no_progress_yesterday=bool(sched.only_no_progress_yesterday),
                max_groups=sched.max_groups or 5,
                max_employees=sched.max_employees or 12,
                custom_instruction=sched.custom_instruction or "",
            )
            message_text = gen.get("text") or ""
        else:
            message_text = build_template_report(
                dataset=dataset,
                only_no_progress_yesterday=bool(sched.only_no_progress_yesterday),
                max_groups=sched.max_groups or 5,
                max_employees=sched.max_employees or 12,
            )

        # 3. Render PNG images on server
        images = render_report_images_bytes(
            dataset=dataset,
            image_mode=sched.image_mode or "merged",
            max_emp_rows=sched.max_emp_rows_img if sched.max_emp_rows_img is not None else 25,
        )
        image_count = len(images)

        # 4. Send to NetChat
        prefix_tag = "[Hẹn giờ] " if not manual else "[Chạy thử lịch] "
        post_res = netchat_service.send_report_with_images(
            base_url=settings["netchat_base_url"],
            token=settings["netchat_bot_token"],
            channel_id=resolved_ch_id,
            message=message_text,
            images=images,
            root_id=(sched.root_id or "").strip() or None,
            verify_ssl=settings["netchat_ssl_verify"],
            ignore_proxy=settings["netchat_ignore_proxy"],
        )

        # 5. Log success & update schedule status
        log = AutoReportLog(
            scope=sched.scope,
            report_name=f"{prefix_tag}{report_name}",
            channel_name=resolved_ch_name,
            channel_id=resolved_ch_id,
            message_text=message_text,
            image_count=image_count,
            status="SENT",
            post_id=post_res.get("id"),
        )
        db.add(log)

        sched.last_run_at = datetime.utcnow()
        sched.last_status = "SENT"
        sched.last_error = None
        if not manual:
            sched.last_run_date = _now_vn().strftime("%Y-%m-%d")
            if sched.frequency == "once":
                sched.is_active = False

        record_schedule_history(
            db,
            sched,
            action="RUN_MANUAL" if manual else "RUN_AUTO",
            status="SENT",
            report_name=report_name,
            channel_name=resolved_ch_name,
            detail=f"Đã gửi {report_name} ({image_count} ảnh) tới {resolved_ch_name} (Post ID: {post_res.get('id') or '--'})",
        )
        db.commit()

        return {
            "success": True,
            "post_id": post_res.get("id"),
            "report_name": report_name,
            "channel_name": resolved_ch_name,
            "image_count": image_count,
            "message": f"Đã tạo số liệu mới và gửi '{report_name}' ({image_count} ảnh) tới {resolved_ch_name}!",
        }
    except Exception as exc:
        err_str = str(exc)
        try:
            log = AutoReportLog(
                scope=sched.scope,
                report_name=f"[Hẹn giờ lỗi] {report_name}",
                channel_name=resolved_ch_name or "N/A",
                channel_id=resolved_ch_id or "N/A",
                message_text=message_text or "(Không tạo được nội dung)",
                image_count=image_count,
                status="FAILED",
                error_detail=err_str,
            )
            db.add(log)
            sched.last_run_at = datetime.utcnow()
            sched.last_status = "FAILED"
            sched.last_error = err_str
            if not manual:
                sched.last_run_date = _now_vn().strftime("%Y-%m-%d")
                if sched.frequency == "once":
                    sched.is_active = False
            record_schedule_history(
                db,
                sched,
                action="RUN_MANUAL" if manual else "RUN_AUTO",
                status="FAILED",
                report_name=report_name,
                channel_name=resolved_ch_name or "N/A",
                detail=f"Lỗi: {err_str}",
            )
            db.commit()
        except Exception:
            db.rollback()
        return {
            "success": False,
            "error": err_str,
        }


def run_due_schedules_once() -> int:
    """Kiểm tra toàn bộ lịch active và chạy những lịch đến giờ (an toàn đa worker)."""
    db = SessionLocal()
    executed_count = 0
    try:
        now_vn = _now_vn()
        today_str = now_vn.strftime("%Y-%m-%d")
        active_list = db.query(AutoReportSchedule).filter(AutoReportSchedule.is_active == True).all()

        due_ids = [s.id for s in active_list if _is_schedule_due_now(s, now_vn)]
        for sid in due_ids:
            # Atomic claim to prevent double execution across threads/workers
            claimed = (
                db.query(AutoReportSchedule)
                .filter(
                    AutoReportSchedule.id == sid,
                    AutoReportSchedule.is_active == True,
                    or_(AutoReportSchedule.last_run_date == None, AutoReportSchedule.last_run_date != today_str),
                    or_(AutoReportSchedule.last_status == None, AutoReportSchedule.last_status != "RUNNING"),
                )
                .update(
                    {"last_run_date": today_str, "last_status": "RUNNING"},
                    synchronize_session=False,
                )
            )
            db.commit()
            if claimed != 1:
                continue

            sched = db.query(AutoReportSchedule).filter(AutoReportSchedule.id == sid).first()
            if sched:
                print(f"[AutoDidong Scheduler] Triggering schedule #{sched.id} '{sched.name}' at {now_vn.strftime('%Y-%m-%d %H:%M:%S')} VN")
                res = execute_schedule_job(db, sched, manual=False)
                if res.get("success"):
                    print(f"[AutoDidong Scheduler] Schedule #{sched.id} SENT: {res.get('message')}")
                else:
                    print(f"[AutoDidong Scheduler] Schedule #{sched.id} FAILED: {res.get('error')}")
                executed_count += 1
    except Exception as exc:
        print(f"[AutoDidong Scheduler] Tick error: {exc}")
    finally:
        db.close()
    return executed_count


def _scheduler_loop():
    # Small initial delay to let DB migrations finish cleanly
    _scheduler_stop_event.wait(3.0)
    while not _scheduler_stop_event.is_set():
        run_due_schedules_once()
        _scheduler_stop_event.wait(20.0)


def start_scheduler():
    """Khởi động background daemon thread kiểm tra lịch hẹn mỗi 20 giây."""
    global _scheduler_thread
    with _scheduler_lock:
        if _scheduler_thread and _scheduler_thread.is_alive():
            return
        _scheduler_stop_event.clear()
        _scheduler_thread = threading.Thread(
            target=_scheduler_loop,
            name="autodidong-scheduler",
            daemon=True,
        )
        _scheduler_thread.start()
        print("[AutoDidong Scheduler] Background scheduler thread started (UTC+7).")


def stop_scheduler():
    _scheduler_stop_event.set()
