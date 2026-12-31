from bisect import bisect_left
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session

from backend.database import is_sqlite
from backend.models.import_log import ImportLog
from backend.models.task_qlctkt import TaskQlctkt
from backend.services.codinh.importer_qlctkt import _get_setting
from backend.services.codinh.normalize import normalize_key
from backend.services.codinh.org import get_org_lookup
from backend.services.codinh.qlctkt_metrics import get_qlctkt_ton_tk_condition
from backend.services.codinh.reports.nghiem_thu_theo_ngay import NghiemThuTheoNgayReport
from backend.services.codinh.reports.ton_tk_theo_ngay import normalize_target_date


def _short_cluster_label(name: str, ma_cum: str = "") -> str:
    s = (name or "").strip()
    if s.lower().startswith("trung tâm "):
        s = s[10:].strip()
    idx = s.find("(")
    if idx > 0:
        s = s[:idx].strip()
    return s or ma_cum or name


def _short_team_label(name: str) -> str:
    s = (name or "").strip()
    if s.lower().startswith("đội "):
        s = s[4:].strip()
    return s or name


def get_tk_charts_data(
    db: Session,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    cluster_id: Optional[int] = None,
    team_id: Optional[int] = None,
    now_override: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Tổng hợp dữ liệu biểu đồ Nghiệm thu theo ngày & Tồn TK theo ngày theo Cụm / Đội.
    - Mặc định khoảng ngày: từ ngày 01 đầu tháng hiện tại đến hôm nay (giờ VN).
    - Không tính cấp Nhân viên (chỉ Cụm / Đội + chuỗi xu hướng theo ngày).
    """
    tz_vn = ZoneInfo("Asia/Ho_Chi_Minh")
    now = now_override if now_override else datetime.now(tz_vn).replace(tzinfo=None)

    today_str = now.strftime("%Y-%m-%d")
    month_start_str = f"{now.year:04d}-{now.month:02d}-01"

    norm_start = normalize_target_date(start_date) or month_start_str
    norm_end = normalize_target_date(end_date) or today_str
    if norm_start > norm_end:
        norm_start, norm_end = norm_end, norm_start

    # Guard max 120 days span
    dt_start = datetime.strptime(norm_start, "%Y-%m-%d")
    dt_end = datetime.strptime(norm_end, "%Y-%m-%d")
    if (dt_end - dt_start).days > 120:
        dt_start = dt_end - timedelta(days=120)
        norm_start = dt_start.strftime("%Y-%m-%d")

    date_list: List[str] = []
    cur_dt = dt_start
    while cur_dt <= dt_end:
        date_list.append(cur_dt.strftime("%Y-%m-%d"))
        cur_dt += timedelta(days=1)

    # Org lookup
    org = get_org_lookup(db)
    users_by_ho_ten = org.get("users_by_ho_ten", {})
    org_clusters = org.get("clusters", [])
    org_teams = org.get("teams", [])

    def _init_org_bucket(name: str, short_name: str, extra: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "name": name,
            "short_name": short_name,
            "so_nv": 0,
            "ptm": 0,
            "dd": 0,
            "vtci": 0,
            "dd_other": 0,
            "ld": 0,
            "ton_in_range": 0,
            "ton_total": 0,
            "ton_dd": 0,
            "ton_ldtb": 0,
            **extra,
        }

    cluster_map: Dict[Any, Dict[str, Any]] = {}
    for c in org_clusters:
        cid = c["id"]
        cluster_map[cid] = _init_org_bucket(
            c["ten_cum"],
            _short_cluster_label(c["ten_cum"], c.get("ma_cum", "")),
            {
                "cluster_id": cid,
                "ma_cum": c.get("ma_cum", ""),
                "ten_cum": c["ten_cum"],
                "sort_order": c.get("sort_order", 0),
                "is_other": False,
            },
        )

    other_cluster = _init_org_bucket(
        "Chưa phân cụm",
        "Chưa phân cụm",
        {
            "cluster_id": None,
            "ma_cum": "OTHER",
            "ten_cum": "Chưa phân cụm",
            "sort_order": 99999,
            "is_other": True,
        },
    )

    team_map: Dict[Any, Dict[str, Any]] = {}
    for t in org_teams:
        tid = t["id"]
        cid = t.get("cluster_id")
        team_map[tid] = _init_org_bucket(
            t["ten_doi"],
            _short_team_label(t["ten_doi"]),
            {
                "team_id": tid,
                "cluster_id": cid,
                "ma_doi": t.get("ma_doi", ""),
                "ten_doi": t["ten_doi"],
                "ten_cum": t.get("ten_cum", ""),
                "ten_cum_short": _short_cluster_label(t.get("ten_cum", "")),
                "sort_order": t.get("sort_order", 0),
                "is_other": False,
            },
        )

    other_team = _init_org_bucket(
        "Chưa phân đội",
        "Chưa phân đội",
        {
            "team_id": None,
            "cluster_id": None,
            "ma_doi": "OTHER",
            "ten_doi": "Chưa phân đội",
            "ten_cum": "Chưa phân cụm",
            "ten_cum_short": "Chưa phân cụm",
            "sort_order": 99999,
            "is_other": True,
        },
    )

    for u in users_by_ho_ten.values():
        cid = u.get("cluster_id")
        tid = u.get("team_id")
        if cid in cluster_map:
            cluster_map[cid]["so_nv"] += 1
        if tid in team_map:
            team_map[tid]["so_nv"] += 1

    # Daily series map
    daily_map: Dict[str, Dict[str, Any]] = {}
    for d_str in date_list:
        dt_obj = datetime.strptime(d_str, "%Y-%m-%d")
        daily_map[d_str] = {
            "date": d_str,
            "label": dt_obj.strftime("%d/%m"),
            "full_date_vn": dt_obj.strftime("%d/%m/%Y"),
            "ptm": 0,
            "dd": 0,
            "vtci": 0,
            "dd_other": 0,
            "dd_thay_doi_dc": 0,
            "ld": 0,
            "ton_tk": 0,
            "ton_dd_tk": 0,
            "ton_dd": 0,
            "ton_ldtb": 0,
        }

    # SQL expressions
    if is_sqlite:
        date_kt_expr = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_ket_thuc_thuc_te)
        date_tao_expr = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_tao)
    else:
        date_kt_expr = func.date_format(TaskQlctkt.ngay_ket_thuc_thuc_te, "%Y-%m-%d")
        date_tao_expr = func.date_format(TaskQlctkt.ngay_tao, "%Y-%m-%d")

    def _resolve_org(nv_key_val: Optional[str]):
        k = normalize_key(nv_key_val)
        u = users_by_ho_ten.get(k)
        if not u:
            return None, None
        return u.get("cluster_id"), u.get("team_id")

    def _matches_daily_scope(cid: Any, tid: Any) -> bool:
        if team_id is not None:
            return tid == team_id
        if cluster_id is not None:
            return cid == cluster_id
        return True

    # 1. Nghiệm thu theo ngày + Cụm/Đội
    cond_nt, cond_dd, cond_vtci, cond_dd_other, cond_ld = NghiemThuTheoNgayReport._build_conditions()
    cond_tdc = func.lower(func.trim(func.coalesce(TaskQlctkt.loai_yeu_cau, ""))) == "triển khai thay đổi địa chỉ lắp đặt"
    nt_rows = (
        db.query(
            TaskQlctkt.nv_key,
            date_kt_expr.label("d_str"),
            func.sum(case((cond_nt, 1), else_=0)).label("ptm"),
            func.sum(case((and_(cond_nt, cond_dd), 1), else_=0)).label("dd"),
            func.sum(case((and_(cond_nt, cond_vtci), 1), else_=0)).label("vtci"),
            func.sum(case((and_(cond_nt, cond_dd_other), 1), else_=0)).label("dd_other"),
            func.sum(case((and_(cond_nt, cond_tdc), 1), else_=0)).label("dd_thay_doi_dc"),
            func.sum(case((and_(cond_nt, cond_ld), 1), else_=0)).label("ld"),
        )
        .filter(cond_nt, date_kt_expr >= norm_start, date_kt_expr <= norm_end)
        .group_by(TaskQlctkt.nv_key, date_kt_expr)
        .all()
    )

    for row in nt_rows:
        cid, tid = _resolve_org(row.nv_key)
        ptm_v = int(row.ptm or 0)
        dd_v = int(row.dd or 0)
        vtci_v = int(row.vtci or 0)
        dd_other_v = int(row.dd_other or 0)
        ld_v = int(row.ld or 0)

        c_target = cluster_map.get(cid, other_cluster)
        c_target["ptm"] += ptm_v
        c_target["dd"] += dd_v
        c_target["vtci"] += vtci_v
        c_target["dd_other"] += dd_other_v
        c_target["ld"] += ld_v

        t_target = team_map.get(tid, other_team)
        t_target["ptm"] += ptm_v
        t_target["dd"] += dd_v
        t_target["vtci"] += vtci_v
        t_target["dd_other"] += dd_other_v
        t_target["ld"] += ld_v

        if row.d_str in daily_map and _matches_daily_scope(cid, tid):
            d_bucket = daily_map[row.d_str]
            d_bucket["ptm"] += ptm_v
            d_bucket["dd"] += dd_v
            d_bucket["vtci"] += vtci_v
            d_bucket["dd_other"] += dd_other_v
            d_bucket["dd_thay_doi_dc"] += int(row.dd_thay_doi_dc or 0)
            d_bucket["ld"] += ld_v

    # 2. Tồn TK theo ngày + Cụm/Đội (both in-range and total current Tồn)
    cond_ton = get_qlctkt_ton_tk_condition()
    c_ton_dd = (TaskQlctkt.is_duong_day_moi == True)
    c_ton_ldtb = or_(TaskQlctkt.is_duong_day_moi == False, TaskQlctkt.is_duong_day_moi == None)

    ton_rows = (
        db.query(
            TaskQlctkt.nv_key,
            date_tao_expr.label("d_str"),
            func.count().label("ton_cnt"),
            func.sum(case((c_ton_dd, 1), else_=0)).label("ton_dd"),
            func.sum(case((c_ton_ldtb, 1), else_=0)).label("ton_ldtb"),
        )
        .filter(cond_ton)
        .group_by(TaskQlctkt.nv_key, date_tao_expr)
        .all()
    )

    for row in ton_rows:
        cid, tid = _resolve_org(row.nv_key)
        cnt_v = int(row.ton_cnt or 0)
        dd_v = int(row.ton_dd or 0)
        ldtb_v = int(row.ton_ldtb or 0)
        in_range = bool(row.d_str and norm_start <= row.d_str <= norm_end)

        c_target = cluster_map.get(cid, other_cluster)
        c_target["ton_total"] += cnt_v
        c_target["ton_dd"] += dd_v
        c_target["ton_ldtb"] += ldtb_v
        if in_range:
            c_target["ton_in_range"] += cnt_v

        t_target = team_map.get(tid, other_team)
        t_target["ton_total"] += cnt_v
        t_target["ton_dd"] += dd_v
        t_target["ton_ldtb"] += ldtb_v
        if in_range:
            t_target["ton_in_range"] += cnt_v

        if in_range and row.d_str in daily_map and _matches_daily_scope(cid, tid):
            d_bucket = daily_map[row.d_str]
            d_bucket["ton_dd"] += dd_v
            d_bucket["ton_ldtb"] += ldtb_v

    # 2b. Tồn TKM trong ngày & Tồn triển khai đường dây trong ngày (khớp Tổng Hợp TK)
    is_cur_ton_expr = case((cond_ton, 1), else_=0)
    is_dd_moi_expr = case((TaskQlctkt.is_duong_day_moi == True, 1), else_=0)
    hist_ton_rows = (
        db.query(
            TaskQlctkt.nv_key,
            date_tao_expr.label("d_tao"),
            date_kt_expr.label("d_kt"),
            is_cur_ton_expr.label("is_cur_ton"),
            is_dd_moi_expr.label("is_dd_moi"),
            func.count().label("cnt"),
        )
        .filter(
            TaskQlctkt.is_cskh_2022 == False,
            TaskQlctkt.is_huy == False,
            date_tao_expr.isnot(None),
            date_tao_expr <= norm_end,
            or_(cond_ton, date_kt_expr > norm_start),
        )
        .group_by(TaskQlctkt.nv_key, date_tao_expr, date_kt_expr, is_cur_ton_expr, is_dd_moi_expr)
        .all()
    )

    n_days = len(date_list)
    ton_diff = [0] * (n_days + 1)
    ton_dd_diff = [0] * (n_days + 1)
    for row in hist_ton_rows:
        cid, tid = _resolve_org(row.nv_key)
        if not _matches_daily_scope(cid, tid):
            continue
        cnt_v = int(row.cnt or 0)
        if cnt_v <= 0:
            continue
        start_idx = bisect_left(date_list, row.d_tao) if row.d_tao > norm_start else 0
        if row.is_cur_ton:
            end_idx = n_days
        elif row.d_kt:
            end_idx = bisect_left(date_list, row.d_kt)
        else:
            continue
        if start_idx < end_idx:
            ton_diff[start_idx] += cnt_v
            ton_diff[end_idx] -= cnt_v
            if row.is_dd_moi:
                ton_dd_diff[start_idx] += cnt_v
                ton_dd_diff[end_idx] -= cnt_v

    running_ton = 0
    running_ton_dd = 0
    for idx, d_str in enumerate(date_list):
        running_ton += ton_diff[idx]
        running_ton_dd += ton_dd_diff[idx]
        daily_map[d_str]["ton_tk"] = running_ton
        daily_map[d_str]["ton_dd_tk"] = running_ton_dd

    clusters_list = sorted(cluster_map.values(), key=lambda x: x.get("sort_order", 0))
    if other_cluster["ptm"] > 0 or other_cluster["ton_total"] > 0:
        clusters_list.append(other_cluster)

    teams_list = sorted(team_map.values(), key=lambda x: (x.get("cluster_id") or 99999, x.get("sort_order", 0)))
    if other_team["ptm"] > 0 or other_team["ton_total"] > 0:
        teams_list.append(other_team)

    # Scoped summary matching daily/cluster/team selection
    if team_id is not None and team_id in team_map:
        scoped_buckets = [team_map[team_id]]
    elif cluster_id is not None and cluster_id in cluster_map:
        scoped_buckets = [cluster_map[cluster_id]]
    else:
        scoped_buckets = clusters_list

    summary = {
        "ptm": sum(b["ptm"] for b in scoped_buckets),
        "dd": sum(b["dd"] for b in scoped_buckets),
        "vtci": sum(b["vtci"] for b in scoped_buckets),
        "dd_other": sum(b["dd_other"] for b in scoped_buckets),
        "ld": sum(b["ld"] for b in scoped_buckets),
        "ton_in_range": sum(b["ton_in_range"] for b in scoped_buckets),
        "ton_total": sum(b["ton_total"] for b in scoped_buckets),
        "ton_dd": sum(b["ton_dd"] for b in scoped_buckets),
        "ton_ldtb": sum(b["ton_ldtb"] for b in scoped_buckets),
    }

    qlctkt_update = _get_setting(db, "qlctkt_last_update_vn")
    if not qlctkt_update:
        latest_ql = (
            db.query(ImportLog)
            .filter(ImportLog.domain == "qlctkt", ImportLog.is_active == 1)
            .order_by(ImportLog.imported_at.desc())
            .first()
        )
        if latest_ql and latest_ql.imported_at:
            qlctkt_update = (latest_ql.imported_at + timedelta(hours=7)).strftime("%d/%m/%Y %H:%M")

    return {
        "start_date": norm_start,
        "end_date": norm_end,
        "today_str": today_str,
        "month_start_str": month_start_str,
        "cluster_id": cluster_id,
        "team_id": team_id,
        "summary": summary,
        "daily": [daily_map[d] for d in date_list],
        "clusters": clusters_list,
        "teams": teams_list,
        "qlctkt_updated_at": qlctkt_update,
    }
