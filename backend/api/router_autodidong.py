# -*- coding: utf-8 -*-
import json
from typing import Optional, List, Dict, Any
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models.auto_report import NetChatGroup, AutoReportLog, AutoReportSchedule, AutoScheduleHistory
from backend.services.autodidong_service import (
    get_autodidong_settings,
    save_autodidong_settings,
    list_report_sources,
    fetch_report_dataset,
    build_template_report,
    generate_report_with_gemini,
)
from backend.services import netchat_service
from backend.services.schedule_service import (
    compute_next_run_display,
    execute_schedule_job,
    record_schedule_history,
    _parse_hhmm,
    _now_vn,
)

router = APIRouter(prefix="/api/autodidong", tags=["Auto Di Dong"])


def _mask_secret(val: str) -> str:
    s = (val or "").strip()
    if not s:
        return ""
    if len(s) <= 8:
        return "*" * len(s)
    return f"{s[:4]}...{s[-4:]}"


class AutoSettingsUpdate(BaseModel):
    gemini_api_key: Optional[str] = None
    clear_gemini_api_key: Optional[bool] = False
    gemini_model: Optional[str] = None
    netchat_base_url: Optional[str] = None
    netchat_bot_token: Optional[str] = None
    clear_netchat_bot_token: Optional[bool] = False
    netchat_bot_user_id: Optional[str] = None
    netchat_ssl_verify: Optional[bool] = None
    netchat_ignore_proxy: Optional[bool] = None
    cluster_leaders: Optional[Dict[str, str]] = None
    username_aliases: Optional[Dict[str, str]] = None
    prompt_template: Optional[str] = None


class GenerateReportRequest(BaseModel):
    scope: str = "codien"  # all_wo_hth | codien | nhatram
    source_type: Optional[str] = None
    source_id: Optional[int] = None
    sub_id: Optional[int] = None
    tag: Optional[str] = None
    exclude_tu_choi: bool = True
    sort_by: str = "overdue"
    sort_order: str = "desc"
    only_no_progress_yesterday: bool = False
    max_groups: int = 5
    max_employees: int = 12
    use_gemini: bool = True
    custom_instruction: Optional[str] = ""


class NetChatGroupCreate(BaseModel):
    name: str
    channel_id: str
    description: Optional[str] = None
    default_scope: Optional[str] = "all"
    is_active: Optional[bool] = True


class NetChatGroupUpdate(BaseModel):
    name: Optional[str] = None
    channel_id: Optional[str] = None
    description: Optional[str] = None
    default_scope: Optional[str] = None
    is_active: Optional[bool] = None


class SearchUsersRequest(BaseModel):
    term: str


class DirectChannelRequest(BaseModel):
    username: str


@router.get("/settings")
def get_settings_endpoint(db: Session = Depends(get_db)):
    s = get_autodidong_settings(db)
    return {
        "has_gemini_api_key": bool(s["gemini_api_key"]),
        "gemini_api_key_masked": _mask_secret(s["gemini_api_key"]),
        "gemini_model": s["gemini_model"],
        "netchat_base_url": s["netchat_base_url"],
        "has_netchat_bot_token": bool(s["netchat_bot_token"]),
        "netchat_bot_token_masked": _mask_secret(s["netchat_bot_token"]),
        "netchat_bot_user_id": s["netchat_bot_user_id"],
        "netchat_ssl_verify": s["netchat_ssl_verify"],
        "netchat_ignore_proxy": s["netchat_ignore_proxy"],
        "cluster_leaders": s["cluster_leaders"],
        "username_aliases": s["username_aliases"],
        "prompt_template": s["prompt_template"],
    }


@router.put("/settings")
def update_settings_endpoint(payload: AutoSettingsUpdate, db: Session = Depends(get_db)):
    updates: Dict[str, Any] = {}
    if payload.clear_gemini_api_key:
        updates["gemini_api_key"] = ""
    elif payload.gemini_api_key is not None and payload.gemini_api_key.strip():
        updates["gemini_api_key"] = payload.gemini_api_key.strip()

    if payload.gemini_model is not None:
        updates["gemini_model"] = payload.gemini_model
    if payload.netchat_base_url is not None:
        updates["netchat_base_url"] = payload.netchat_base_url

    if payload.clear_netchat_bot_token:
        updates["netchat_bot_token"] = ""
    elif payload.netchat_bot_token is not None and payload.netchat_bot_token.strip():
        updates["netchat_bot_token"] = payload.netchat_bot_token.strip()

    if payload.netchat_bot_user_id is not None:
        updates["netchat_bot_user_id"] = payload.netchat_bot_user_id
    if payload.netchat_ssl_verify is not None:
        updates["netchat_ssl_verify"] = payload.netchat_ssl_verify
    if payload.netchat_ignore_proxy is not None:
        updates["netchat_ignore_proxy"] = payload.netchat_ignore_proxy
    if payload.cluster_leaders is not None:
        updates["cluster_leaders"] = payload.cluster_leaders
    if payload.username_aliases is not None:
        updates["username_aliases"] = payload.username_aliases
    if payload.prompt_template is not None:
        updates["prompt_template"] = payload.prompt_template

    s = save_autodidong_settings(db, updates)
    return {
        "success": True,
        "has_gemini_api_key": bool(s["gemini_api_key"]),
        "gemini_api_key_masked": _mask_secret(s["gemini_api_key"]),
        "gemini_model": s["gemini_model"],
        "netchat_base_url": s["netchat_base_url"],
        "has_netchat_bot_token": bool(s["netchat_bot_token"]),
        "netchat_bot_token_masked": _mask_secret(s["netchat_bot_token"]),
        "netchat_bot_user_id": s["netchat_bot_user_id"],
        "netchat_ssl_verify": s["netchat_ssl_verify"],
        "netchat_ignore_proxy": s["netchat_ignore_proxy"],
        "cluster_leaders": s["cluster_leaders"],
        "username_aliases": s["username_aliases"],
        "prompt_template": s["prompt_template"],
    }


@router.get("/sources")
def get_sources_endpoint(db: Session = Depends(get_db)):
    return list_report_sources(db)


@router.get("/data")
def get_report_data_endpoint(
    scope: str = Query("codien"),
    source_type: Optional[str] = Query(None),
    source_id: Optional[int] = Query(None),
    sub_id: Optional[int] = Query(None),
    tag: Optional[str] = Query(None),
    exclude_tu_choi: bool = Query(True),
    sort_by: str = Query("overdue"),
    sort_order: str = Query("desc"),
    db: Session = Depends(get_db),
):
    return fetch_report_dataset(
        db=db,
        scope=scope,
        source_type=source_type,
        source_id=source_id,
        sub_id=sub_id,
        tag=tag,
        exclude_tu_choi=exclude_tu_choi,
        sort_by=sort_by,
        sort_order=sort_order,
    )


@router.post("/generate")
def generate_report_endpoint(payload: GenerateReportRequest, db: Session = Depends(get_db)):
    dataset = fetch_report_dataset(
        db=db,
        scope=payload.scope,
        source_type=payload.source_type,
        source_id=payload.source_id,
        sub_id=payload.sub_id,
        tag=payload.tag,
        exclude_tu_choi=payload.exclude_tu_choi,
        sort_by=payload.sort_by,
        sort_order=payload.sort_order,
    )

    if payload.use_gemini:
        gen = generate_report_with_gemini(
            db=db,
            dataset=dataset,
            only_no_progress_yesterday=payload.only_no_progress_yesterday,
            max_groups=payload.max_groups,
            max_employees=payload.max_employees,
            custom_instruction=payload.custom_instruction or "",
        )
    else:
        text = build_template_report(
            dataset=dataset,
            only_no_progress_yesterday=payload.only_no_progress_yesterday,
            max_groups=payload.max_groups,
            max_employees=payload.max_employees,
        )
        gen = {
            "text": text,
            "used_gemini": False,
            "model": None,
            "notice": "Đã tạo báo cáo theo mẫu chuẩn (không dùng Gemini).",
        }

    return {
        "dataset": dataset,
        **gen,
    }


# ================== NETCHAT GROUPS CRUD ==================

@router.get("/groups")
def list_groups_endpoint(db: Session = Depends(get_db)):
    rows = db.query(NetChatGroup).order_by(NetChatGroup.id.asc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "channel_id": r.channel_id,
            "description": r.description,
            "default_scope": r.default_scope,
            "is_active": r.is_active,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/groups")
def create_group_endpoint(payload: NetChatGroupCreate, db: Session = Depends(get_db)):
    if not payload.name.strip() or not payload.channel_id.strip():
        raise HTTPException(status_code=400, detail="Tên nhóm và Channel ID không được để trống!")
    grp = NetChatGroup(
        name=payload.name.strip(),
        channel_id=payload.channel_id.strip(),
        description=payload.description.strip() if payload.description else None,
        default_scope=payload.default_scope or "all",
        is_active=payload.is_active if payload.is_active is not None else True,
    )
    db.add(grp)
    db.commit()
    db.refresh(grp)
    return {
        "id": grp.id,
        "name": grp.name,
        "channel_id": grp.channel_id,
        "description": grp.description,
        "default_scope": grp.default_scope,
        "is_active": grp.is_active,
    }


@router.put("/groups/{group_id}")
def update_group_endpoint(group_id: int, payload: NetChatGroupUpdate, db: Session = Depends(get_db)):
    grp = db.query(NetChatGroup).filter(NetChatGroup.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhóm NetChat!")
    if payload.name is not None:
        grp.name = payload.name.strip()
    if payload.channel_id is not None:
        grp.channel_id = payload.channel_id.strip()
    if payload.description is not None:
        grp.description = payload.description.strip() or None
    if payload.default_scope is not None:
        grp.default_scope = payload.default_scope
    if payload.is_active is not None:
        grp.is_active = payload.is_active
    db.commit()
    db.refresh(grp)
    return {
        "id": grp.id,
        "name": grp.name,
        "channel_id": grp.channel_id,
        "description": grp.description,
        "default_scope": grp.default_scope,
        "is_active": grp.is_active,
    }


@router.delete("/groups/{group_id}")
def delete_group_endpoint(group_id: int, db: Session = Depends(get_db)):
    grp = db.query(NetChatGroup).filter(NetChatGroup.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhóm NetChat!")
    db.delete(grp)
    db.commit()
    return {"success": True}


# ================== NETCHAT BOT UTILITIES ==================

@router.post("/netchat/test")
def test_netchat_connection(db: Session = Depends(get_db)):
    s = get_autodidong_settings(db)
    try:
        me = netchat_service.get_bot_me(
            s["netchat_base_url"],
            s["netchat_bot_token"],
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        bot_uid = me.get("id", "")
        if bot_uid:
            save_autodidong_settings(db, {"netchat_bot_user_id": bot_uid})
        return {
            "success": True,
            "bot_id": bot_uid,
            "username": me.get("username"),
            "nickname": me.get("nickname") or me.get("first_name") or me.get("username"),
            "email": me.get("email"),
        }
    except netchat_service.NetChatError as e:
        raise HTTPException(status_code=e.status_code or 400, detail=str(e))


@router.get("/netchat/channels")
def fetch_netchat_channels(db: Session = Depends(get_db)):
    s = get_autodidong_settings(db)
    try:
        channels = netchat_service.get_bot_channels(
            s["netchat_base_url"],
            s["netchat_bot_token"],
            s["netchat_bot_user_id"],
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        return [
            {
                "id": ch.get("id"),
                "name": ch.get("name"),
                "display_name": ch.get("display_name") or ch.get("name"),
                "type": ch.get("type"),  # O=Public, P=Private, D=DM, G=GroupDM
                "purpose": ch.get("purpose") or "",
            }
            for ch in channels
            if ch.get("id")
        ]
    except netchat_service.NetChatError as e:
        raise HTTPException(status_code=e.status_code or 400, detail=str(e))


@router.post("/netchat/search-users")
def search_netchat_users(payload: SearchUsersRequest, db: Session = Depends(get_db)):
    s = get_autodidong_settings(db)
    if not payload.term.strip():
        return []
    try:
        users = netchat_service.search_users(
            s["netchat_base_url"],
            s["netchat_bot_token"],
            payload.term,
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        return [
            {
                "id": u.get("id"),
                "username": u.get("username"),
                "full_name": f"{u.get('first_name', '')} {u.get('last_name', '')}".strip() or u.get("nickname") or u.get("username"),
                "email": u.get("email"),
            }
            for u in users
        ]
    except netchat_service.NetChatError as e:
        raise HTTPException(status_code=e.status_code or 400, detail=str(e))


@router.post("/netchat/dm")
def create_netchat_dm(payload: DirectChannelRequest, db: Session = Depends(get_db)):
    s = get_autodidong_settings(db)
    try:
        bot_uid = s["netchat_bot_user_id"]
        if not bot_uid:
            me = netchat_service.get_bot_me(
                s["netchat_base_url"],
                s["netchat_bot_token"],
                verify_ssl=s["netchat_ssl_verify"],
                ignore_proxy=s["netchat_ignore_proxy"],
            )
            bot_uid = me.get("id", "")
            if bot_uid:
                save_autodidong_settings(db, {"netchat_bot_user_id": bot_uid})
        target = netchat_service.get_user_by_username(
            s["netchat_base_url"],
            s["netchat_bot_token"],
            payload.username.lstrip("@"),
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        target_uid = target.get("id", "")
        if not target_uid:
            raise HTTPException(status_code=404, detail="Không tìm thấy user trên NetChat")
        dm = netchat_service.create_direct_channel(
            s["netchat_base_url"],
            s["netchat_bot_token"],
            bot_uid,
            target_uid,
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        return {
            "channel_id": dm.get("id"),
            "target_username": target.get("username"),
            "target_name": f"{target.get('first_name', '')} {target.get('last_name', '')}".strip() or target.get("username"),
        }
    except netchat_service.NetChatError as e:
        raise HTTPException(status_code=e.status_code or 400, detail=str(e))


# ================== SEND REPORT + IMAGES TO NETCHAT ==================

@router.post("/send")
async def send_report_to_netchat(
    channel_id: str = Form(...),
    channel_name: str = Form(""),
    scope: str = Form("codien"),
    report_name: str = Form("Báo cáo"),
    message: str = Form(...),
    root_id: str = Form(""),
    files: Optional[List[UploadFile]] = File(None),
    db: Session = Depends(get_db),
):
    s = get_autodidong_settings(db)
    images_payload = []
    for f in (files or []):
        raw = await f.read()
        if raw:
            images_payload.append((f.filename or "report.png", raw, f.content_type or "image/png"))

    try:
        post_res = netchat_service.send_report_with_images(
            base_url=s["netchat_base_url"],
            token=s["netchat_bot_token"],
            channel_id=channel_id,
            message=message,
            images=images_payload,
            root_id=root_id or None,
            verify_ssl=s["netchat_ssl_verify"],
            ignore_proxy=s["netchat_ignore_proxy"],
        )
        log = AutoReportLog(
            scope=scope,
            report_name=report_name,
            channel_name=channel_name or channel_id,
            channel_id=channel_id,
            message_text=message,
            image_count=len(images_payload),
            status="SENT",
            post_id=post_res.get("id"),
        )
        db.add(log)
        db.commit()
        return {
            "success": True,
            "post_id": post_res.get("id"),
            "image_count": len(images_payload),
            "message": "Đã gửi báo cáo lên NetChat thành công!",
        }
    except netchat_service.NetChatError as e:
        log = AutoReportLog(
            scope=scope,
            report_name=report_name,
            channel_name=channel_name or channel_id,
            channel_id=channel_id,
            message_text=message,
            image_count=len(images_payload),
            status="FAILED",
            error_detail=str(e),
        )
        db.add(log)
        db.commit()
        raise HTTPException(status_code=e.status_code or 400, detail=str(e))


@router.get("/logs")
def get_auto_report_logs(limit: int = Query(30, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(AutoReportLog).order_by(AutoReportLog.id.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "scope": r.scope,
            "report_name": r.report_name,
            "channel_name": r.channel_name,
            "channel_id": r.channel_id,
            "message_text": r.message_text,
            "image_count": r.image_count,
            "status": r.status,
            "error_detail": r.error_detail,
            "post_id": r.post_id,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


# ================== SCHEDULED AUTO REPORTS CRUD ==================

class AutoScheduleCreate(BaseModel):
    name: Optional[str] = None
    is_active: bool = True
    schedule_time: str = "08:30"
    frequency: str = "daily"  # daily | weekdays | custom_days | once
    days_of_week: Optional[str] = None
    run_date: Optional[str] = None

    scope: str = "codien"
    source_type: Optional[str] = None
    source_id: Optional[int] = None
    sub_id: Optional[int] = None
    tag: Optional[str] = None
    report_title_hint: Optional[str] = None

    exclude_tu_choi: bool = True
    sort_by: str = "overdue"
    sort_order: str = "desc"
    only_no_progress_yesterday: bool = False
    max_groups: int = 5
    max_employees: int = 12
    use_gemini: bool = True
    custom_instruction: Optional[str] = ""
    image_mode: str = "merged"
    max_emp_rows_img: int = 25

    target_type: str = "group"  # group | dm
    netchat_group_id: Optional[int] = None
    channel_id: Optional[str] = None
    channel_name: Optional[str] = None
    dm_username: Optional[str] = None
    root_id: Optional[str] = None


class AutoScheduleUpdate(BaseModel):
    name: Optional[str] = None
    is_active: Optional[bool] = None
    schedule_time: Optional[str] = None
    frequency: Optional[str] = None
    days_of_week: Optional[str] = None
    run_date: Optional[str] = None
    exclude_tu_choi: Optional[bool] = None
    sort_by: Optional[str] = None
    sort_order: Optional[str] = None
    only_no_progress_yesterday: Optional[bool] = None
    max_groups: Optional[int] = None
    max_employees: Optional[int] = None
    use_gemini: Optional[bool] = None
    custom_instruction: Optional[str] = None
    image_mode: Optional[str] = None
    max_emp_rows_img: Optional[int] = None
    target_type: Optional[str] = None
    netchat_group_id: Optional[int] = None
    channel_id: Optional[str] = None
    channel_name: Optional[str] = None
    dm_username: Optional[str] = None
    root_id: Optional[str] = None


def _serialize_schedule(s: AutoReportSchedule) -> Dict[str, Any]:
    return {
        "id": s.id,
        "name": s.name,
        "is_active": bool(s.is_active),
        "schedule_time": s.schedule_time,
        "frequency": s.frequency,
        "days_of_week": s.days_of_week or "",
        "run_date": s.run_date or "",
        "scope": s.scope,
        "source_type": s.source_type,
        "source_id": s.source_id,
        "sub_id": s.sub_id,
        "tag": s.tag,
        "report_title_hint": s.report_title_hint,
        "exclude_tu_choi": bool(s.exclude_tu_choi),
        "sort_by": s.sort_by,
        "sort_order": s.sort_order,
        "only_no_progress_yesterday": bool(s.only_no_progress_yesterday),
        "max_groups": s.max_groups,
        "max_employees": s.max_employees,
        "use_gemini": bool(s.use_gemini),
        "custom_instruction": s.custom_instruction or "",
        "image_mode": s.image_mode,
        "max_emp_rows_img": s.max_emp_rows_img,
        "target_type": s.target_type,
        "netchat_group_id": s.netchat_group_id,
        "channel_id": s.channel_id,
        "channel_name": s.channel_name,
        "dm_username": s.dm_username,
        "root_id": s.root_id or "",
        "last_run_date": s.last_run_date,
        "last_run_at": timedelta_hours_7(s.last_run_at) if s.last_run_at else None,
        "last_status": s.last_status,
        "last_error": s.last_error,
        "next_run_display": compute_next_run_display(s),
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


def timedelta_hours_7(dt) -> str:
    from datetime import timedelta
    return (dt + timedelta(hours=7)).strftime("%Y-%m-%d %H:%M:%S")


@router.get("/schedules")
def list_schedules_endpoint(db: Session = Depends(get_db)):
    rows = db.query(AutoReportSchedule).order_by(AutoReportSchedule.schedule_time.asc(), AutoReportSchedule.id.desc()).all()
    return {
        "server_time_vn": _now_vn().strftime("%Y-%m-%d %H:%M:%S"),
        "items": [_serialize_schedule(r) for r in rows],
    }


@router.post("/schedules")
def create_schedule_endpoint(payload: AutoScheduleCreate, db: Session = Depends(get_db)):
    sched_min = _parse_hhmm(payload.schedule_time)
    if sched_min is None:
        raise HTTPException(status_code=400, detail="Giờ hẹn không hợp lệ (định dạng chuẩn HH:MM, ví dụ 08:30)!")
    clean_time = f"{sched_min // 60:02d}:{sched_min % 60:02d}"

    target_type = (payload.target_type or "group").strip().lower()
    ch_id = (payload.channel_id or "").strip() or None
    ch_name = (payload.channel_name or "").strip() or None
    if target_type == "group":
        if payload.netchat_group_id:
            grp = db.query(NetChatGroup).filter(NetChatGroup.id == payload.netchat_group_id).first()
            if not grp:
                raise HTTPException(status_code=404, detail="Không tìm thấy nhóm NetChat đã chọn!")
            ch_id = grp.channel_id
            ch_name = grp.name
        elif not ch_id:
            raise HTTPException(status_code=400, detail="Vui lòng chọn nhóm NetChat nhận báo cáo!")
    elif target_type == "dm":
        dm_u = (payload.dm_username or "").strip().lstrip("@")
        if not dm_u:
            raise HTTPException(status_code=400, detail="Vui lòng nhập username người nhận DM!")
        ch_name = f"DM @{dm_u}"

    run_date_val = (payload.run_date or "").strip() or (_now_vn().strftime("%Y-%m-%d") if payload.frequency == "once" else None)
    hint = (payload.report_title_hint or payload.scope).strip()
    sched_name = (payload.name or "").strip() or f"{clean_time} - {hint}"

    row = AutoReportSchedule(
        name=sched_name[:250],
        is_active=payload.is_active,
        schedule_time=clean_time,
        frequency=payload.frequency or "daily",
        days_of_week=(payload.days_of_week or "").strip() or None,
        run_date=run_date_val,
        scope=payload.scope,
        source_type=payload.source_type,
        source_id=payload.source_id,
        sub_id=payload.sub_id,
        tag=payload.tag,
        report_title_hint=hint[:250],
        exclude_tu_choi=payload.exclude_tu_choi,
        sort_by=payload.sort_by,
        sort_order=payload.sort_order,
        only_no_progress_yesterday=payload.only_no_progress_yesterday,
        max_groups=payload.max_groups,
        max_employees=payload.max_employees,
        use_gemini=payload.use_gemini,
        custom_instruction=payload.custom_instruction or "",
        image_mode=payload.image_mode or "merged",
        max_emp_rows_img=payload.max_emp_rows_img if payload.max_emp_rows_img is not None else 25,
        target_type=target_type,
        netchat_group_id=payload.netchat_group_id if target_type == "group" else None,
        channel_id=ch_id,
        channel_name=ch_name,
        dm_username=(payload.dm_username or "").strip().lstrip("@") if target_type == "dm" else None,
        root_id=(payload.root_id or "").strip() or None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    record_schedule_history(
        db,
        row,
        action="CREATED",
        status="OK",
        detail=f"Tạo lịch {row.schedule_time} ({row.frequency}) -> {row.channel_name or row.dm_username}",
        commit=True,
    )
    return _serialize_schedule(row)


@router.put("/schedules/{schedule_id}")
def update_schedule_endpoint(schedule_id: int, payload: AutoScheduleUpdate, db: Session = Depends(get_db)):
    row = db.query(AutoReportSchedule).filter(AutoReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch hẹn!")

    prev_active = bool(row.is_active)
    prev_time = row.schedule_time
    data = payload.dict(exclude_unset=True)
    if "schedule_time" in data:
        sched_min = _parse_hhmm(data["schedule_time"])
        if sched_min is None:
            raise HTTPException(status_code=400, detail="Giờ hẹn không hợp lệ (HH:MM)!")
        new_time = f"{sched_min // 60:02d}:{sched_min % 60:02d}"
        if new_time != row.schedule_time:
            # Allow running again today if user reschedules to a new time today
            row.last_run_date = None
        row.schedule_time = new_time
        del data["schedule_time"]

    if "netchat_group_id" in data and data["netchat_group_id"]:
        grp = db.query(NetChatGroup).filter(NetChatGroup.id == data["netchat_group_id"]).first()
        if grp:
            row.channel_id = grp.channel_id
            row.channel_name = grp.name
            row.target_type = "group"
            row.dm_username = None

    for k, v in data.items():
        if hasattr(row, k):
            setattr(row, k, v)

    if (row.target_type or "").lower() == "dm":
        dm_u = (row.dm_username or "").strip().lstrip("@")
        if not dm_u:
            raise HTTPException(status_code=400, detail="Vui lòng nhập username người nhận DM!")
        row.dm_username = dm_u
        row.channel_name = f"DM @{dm_u}"
        row.netchat_group_id = None
        row.channel_id = None

    new_active = bool(row.is_active)
    if new_active != prev_active:
        act = "RESUMED" if new_active else "PAUSED"
        det = "Bật lại lịch hẹn" if new_active else "Tạm dừng lịch hẹn"
    else:
        act = "UPDATED"
        det = f"Cập nhật lịch ({prev_time} -> {row.schedule_time})"

    record_schedule_history(db, row, action=act, status="OK", detail=det)
    db.commit()
    db.refresh(row)
    return _serialize_schedule(row)


@router.delete("/schedules/{schedule_id}")
def delete_schedule_endpoint(schedule_id: int, db: Session = Depends(get_db)):
    row = db.query(AutoReportSchedule).filter(AutoReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch hẹn!")
    record_schedule_history(
        db,
        row,
        action="DELETED",
        status="OK",
        detail=f"Đã xóa lịch {row.schedule_time} ({row.frequency}) - Bảng: {row.report_title_hint or row.scope}",
    )
    db.delete(row)
    db.commit()
    return {"success": True}


@router.get("/schedules/history")
def get_schedule_history_endpoint(limit: int = Query(60, ge=1, le=200), db: Session = Depends(get_db)):
    rows = db.query(AutoScheduleHistory).order_by(AutoScheduleHistory.id.desc()).limit(limit).all()
    existing_ids = {r[0] for r in db.query(AutoReportSchedule.id).all()}
    return [
        {
            "id": h.id,
            "schedule_id": h.schedule_id,
            "schedule_exists": h.schedule_id in existing_ids if h.schedule_id else False,
            "schedule_name": h.schedule_name,
            "action": h.action,
            "status": h.status,
            "schedule_time": h.schedule_time,
            "frequency": h.frequency,
            "report_name": h.report_name,
            "channel_name": h.channel_name,
            "detail": h.detail,
            "can_restore": bool(h.snapshot_json and h.action == "DELETED"),
            "created_at": timedelta_hours_7(h.created_at) if h.created_at else None,
        }
        for h in rows
    ]


@router.post("/schedules/history/{history_id}/restore")
def restore_schedule_from_history_endpoint(history_id: int, db: Session = Depends(get_db)):
    h = db.query(AutoScheduleHistory).filter(AutoScheduleHistory.id == history_id).first()
    if not h or not h.snapshot_json:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản sao lịch hẹn để khôi phục!")
    try:
        snap = json.loads(h.snapshot_json)
    except Exception:
        raise HTTPException(status_code=400, detail="Dữ liệu snapshot lịch hẹn không hợp lệ!")

    row = AutoReportSchedule(
        name=snap.get("name") or h.schedule_name,
        is_active=True,
        schedule_time=snap.get("schedule_time") or "08:30",
        frequency=snap.get("frequency") or "daily",
        days_of_week=snap.get("days_of_week"),
        run_date=snap.get("run_date"),
        scope=snap.get("scope") or "codien",
        source_type=snap.get("source_type"),
        source_id=snap.get("source_id"),
        sub_id=snap.get("sub_id"),
        tag=snap.get("tag"),
        report_title_hint=snap.get("report_title_hint"),
        exclude_tu_choi=bool(snap.get("exclude_tu_choi", True)),
        sort_by=snap.get("sort_by") or "overdue",
        sort_order=snap.get("sort_order") or "desc",
        only_no_progress_yesterday=bool(snap.get("only_no_progress_yesterday", False)),
        max_groups=snap.get("max_groups") or 5,
        max_employees=snap.get("max_employees") or 12,
        use_gemini=bool(snap.get("use_gemini", True)),
        custom_instruction=snap.get("custom_instruction") or "",
        image_mode=snap.get("image_mode") or "merged",
        max_emp_rows_img=snap.get("max_emp_rows_img") if snap.get("max_emp_rows_img") is not None else 25,
        target_type=snap.get("target_type") or "group",
        netchat_group_id=snap.get("netchat_group_id"),
        channel_id=snap.get("channel_id"),
        channel_name=snap.get("channel_name"),
        dm_username=snap.get("dm_username"),
        root_id=snap.get("root_id"),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    record_schedule_history(
        db,
        row,
        action="RESTORED",
        status="OK",
        detail=f"Khôi phục lịch {row.schedule_time} ({row.frequency}) từ lịch sử #{h.id}",
        commit=True,
    )
    return _serialize_schedule(row)


@router.post("/schedules/{schedule_id}/run-now")
def run_schedule_now_endpoint(schedule_id: int, db: Session = Depends(get_db)):
    row = db.query(AutoReportSchedule).filter(AutoReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch hẹn!")
    res = execute_schedule_job(db, row, manual=True)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Chạy lịch hẹn thất bại!")
    db.refresh(row)
    return {
        **res,
        "schedule": _serialize_schedule(row),
    }
