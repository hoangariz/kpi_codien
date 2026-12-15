import threading
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_, or_, distinct

from backend.database import is_sqlite
from backend.models.task_codinh import TaskCodinh
from backend.models.task_qlctkt import TaskQlctkt
from backend.models.import_log import ImportLog
from backend.services.codinh.base import BaseReport, CLOSED_STATUSES
from backend.services.codinh.org import get_org_lookup, get_org_version
from backend.services.codinh.importer import get_wo_version, _get_setting
from backend.services.codinh.importer_qlctkt import get_qlctkt_version
from backend.services.codinh.normalize import normalize_key
from backend.services.codinh.qlctkt_metrics import (
    get_qlctkt_ton_tk_condition,
    get_qlctkt_nghiem_thu_condition,
)
from backend.services.codinh.reports.tong_hop_su_co import (
    normalize_target_date,
    _extract_account_from_content,
)

_stats_cache: Dict[str, Any] = {}
_cache_lock = threading.Lock()


def clear_nsld_tong_hop_cache():
    global _stats_cache
    with _cache_lock:
        _stats_cache.clear()


def _init_nsld_entry(key_name: str, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    entry = {
        "key_name": key_name,
        "so_nv": 0,
        "ton_tac_vu": 0,
        "ton_thc": 0,
        "ton_port_kem": 0,
        "ton_su_co": 0,
        "ton_bao_hong_thc": 0,
        "ton_soc": 0,
        "ton_htdv": 0,
        "ton_tk_dd": 0,
        "ton_tk_ldtb": 0,
        "tong_ton": 0,
        "wo_gnoc": 0,
        "tk_dd": 0,
        "tk_ldtb": 0,
        "nsld": None,
    }
    if extra:
        entry.update(extra)
    return entry


def _bump_nsld_entry(target: Dict[str, Any], source: Dict[str, Any]):
    for k in (
        "ton_tac_vu",
        "ton_thc",
        "ton_port_kem",
        "ton_su_co",
        "ton_bao_hong_thc",
        "ton_soc",
        "ton_htdv",
        "ton_tk_dd",
        "ton_tk_ldtb",
        "wo_gnoc",
        "tk_dd",
        "tk_ldtb",
    ):
        target[k] += source.get(k, 0)


def _finalize_nsld_entry(entry: Dict[str, Any]):
    ton_tac_vu = entry.get("ton_tac_vu", 0)
    entry["tong_ton"] = ton_tac_vu + entry.get("ton_tk_dd", 0) + entry.get("ton_tk_ldtb", 0)

    wo_gnoc = entry.get("wo_gnoc", 0)
    so_nv = entry.get("so_nv", 0)
    total_done = wo_gnoc + entry.get("tk_dd", 0) + entry.get("tk_ldtb", 0)
    if so_nv > 0:
        entry["nsld"] = round(total_done / float(so_nv), 2)
    else:
        entry["nsld"] = None


def _build_gnoc_group1_conditions(selected_date: str) -> Dict[str, Any]:
    """
    Điều kiện SQL cho Nhóm 1 GNOC:
    - Tồn tác vụ: gồm 4 bảng Nhóm 1 (Bảo dưỡng THC, ĐH Port Kém, Báo hỏng THC, Sự cố) + SOC mất tín hiệu + Hỗ trợ dịch vụ (HTDV)
    - wo gnoc: tất cả WO trong GNOC có trạng thái đóng (CLOSED_STATUSES) trong ngày n của nhân viên thuộc /codinh
    """
    n0 = datetime.strptime(selected_date, "%Y-%m-%d")
    n1 = n0 + timedelta(days=1)
    closed_time_col = func.coalesce(TaskCodinh.thoi_diem_ft_hoan_thanh, TaskCodinh.thoi_diem_cd_dong)
    c_in_day = and_(closed_time_col >= n0, closed_time_col < n1)

    c_thc = (TaskCodinh.loai_cong_viec == "ICMS_Bảo dưỡng THC")
    c_port_kem = (TaskCodinh.loai_cong_viec == "Chủ động xử lý port kém")
    c_bao_hong_thc = and_(
        TaskCodinh.loai_cong_viec == "Báo hỏng hạ tầng mạng lưới",
        TaskCodinh.noi_dung_cong_viec.ilike("%THC%"),
    )
    c_su_co = (TaskCodinh.is_su_co == 1)
    c_soc = (TaskCodinh.is_soc_mat_tin_hieu == 1)
    c_htdv = (TaskCodinh.is_ho_tro_dich_vu == 1)

    c_ton_thc = and_(c_thc, ~TaskCodinh.trang_thai.in_(CLOSED_STATUSES))
    c_ton_port_kem = and_(c_port_kem, ~TaskCodinh.trang_thai.in_(CLOSED_STATUSES))
    c_ton_bao_hong_thc = and_(c_bao_hong_thc, ~TaskCodinh.trang_thai.in_(CLOSED_STATUSES))
    c_ton_su_co = and_(c_su_co, TaskCodinh.trang_thai != "Đóng")
    c_ton_soc = and_(c_soc, TaskCodinh.trang_thai != "Đóng")
    c_ton_htdv = and_(c_htdv, TaskCodinh.trang_thai != "Đóng")

    c_ton_tac_vu = or_(c_ton_thc, c_ton_port_kem, c_ton_bao_hong_thc, c_ton_su_co, c_ton_soc, c_ton_htdv)
    c_wo_gnoc = and_(TaskCodinh.trang_thai.in_(CLOSED_STATUSES), c_in_day)

    return {
        "ton_thc": c_ton_thc,
        "ton_port_kem": c_ton_port_kem,
        "ton_bao_hong_thc": c_ton_bao_hong_thc,
        "ton_su_co": c_ton_su_co,
        "ton_soc": c_ton_soc,
        "ton_htdv": c_ton_htdv,
        "ton_tac_vu": c_ton_tac_vu,
        "wo_gnoc": c_wo_gnoc,
    }


def _build_qlctkt_group2_conditions(selected_date: str) -> Dict[str, Any]:
    """
    Điều kiện SQL cho Nhóm 2 QLCTKT:
    - Tồn TK Đường dây: cond_ton & is_duong_day_moi == True (khớp Tổng Hợp TK)
    - Tồn TK LĐTB: cond_ton & (is_duong_day_moi == False | None) (khớp Tổng Hợp TK)
    - Nghiệm thu TK Đường dây ngày n: cond_nt & is_duong_day_moi == True (khớp Nghiệm thu theo ngày cột ĐD)
    - Nghiệm thu TK LĐTB ngày n: cond_nt & (gpon == 'đường dây có sẵn' | is_duong_day_moi == False | None) (khớp cột lđ)
    """
    c_ton = get_qlctkt_ton_tk_condition()
    c_nt = get_qlctkt_nghiem_thu_condition(selected_date)
    gpon_lower = func.lower(func.trim(func.coalesce(TaskQlctkt.trang_thai_gpon, "")))

    return {
        "ton_tk_dd": and_(c_ton, TaskQlctkt.is_duong_day_moi == True),
        "ton_tk_ldtb": and_(c_ton, or_(TaskQlctkt.is_duong_day_moi == False, TaskQlctkt.is_duong_day_moi == None)),
        "tk_dd": and_(c_nt, TaskQlctkt.is_duong_day_moi == True),
        "tk_ldtb": and_(
            c_nt,
            or_(
                gpon_lower == "đường dây có sẵn",
                TaskQlctkt.is_duong_day_moi == False,
                TaskQlctkt.is_duong_day_moi == None,
            ),
        ),
    }


class NsldTongHopReport(BaseReport):
    key: str = "nsld_tong_hop"
    title: str = "Năng suất lao động"
    description: str = "Tổng hợp tồn tác vụ GNOC (4 bảng), tồn TK và năng suất lao động ngày theo NV/Đội/Cụm"
    model_class = TaskCodinh
    join_key_type: str = "username"
    time_param_type: str = "date"

    def get_available_dates(self, db: Session) -> List[str]:
        dates = set()
        if is_sqlite:
            expr_closed = func.strftime("%Y-%m-%d", func.coalesce(TaskCodinh.thoi_diem_ft_hoan_thanh, TaskCodinh.thoi_diem_cd_dong))
            expr_ql_kt = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_ket_thuc_thuc_te)
        else:
            expr_closed = func.date_format(func.coalesce(TaskCodinh.thoi_diem_ft_hoan_thanh, TaskCodinh.thoi_diem_cd_dong), "%Y-%m-%d")
            expr_ql_kt = func.date_format(TaskQlctkt.ngay_ket_thuc_thuc_te, "%Y-%m-%d")

        try:
            for r in db.query(distinct(expr_closed)).filter(
                func.coalesce(TaskCodinh.thoi_diem_ft_hoan_thanh, TaskCodinh.thoi_diem_cd_dong).isnot(None)
            ).all():
                if r[0]:
                    dates.add(r[0])
        except Exception:
            pass

        try:
            for r in db.query(distinct(expr_ql_kt)).filter(
                TaskQlctkt.ngay_ket_thuc_thuc_te.isnot(None),
                TaskQlctkt.is_cskh_2022 == False,
            ).all():
                if r[0]:
                    dates.add(r[0])
        except Exception:
            pass

        sorted_dates = sorted(list(dates), reverse=True)
        if not sorted_dates:
            vn_today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).strftime("%Y-%m-%d")
            sorted_dates = [vn_today]
        return sorted_dates

    def compute_stats(
        self,
        db: Session,
        target_date: Optional[str] = None,
        target_month: Optional[str] = None,
        now_override: Optional[datetime] = None,
        bypass_cache: bool = False,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        wo_ver = get_wo_version()
        qlctkt_ver = get_qlctkt_version()
        org_ver = get_org_version()

        tz_vn = ZoneInfo("Asia/Ho_Chi_Minh")
        now = now_override if now_override else datetime.now(tz_vn).replace(tzinfo=None)

        if not target_date and target_month and target_month != "all":
            if len(target_month.split("-")) == 3 or len(target_month.split("/")) == 3:
                target_date = target_month

        available_dates = self.get_available_dates(db)
        norm_date = normalize_target_date(target_date)

        if norm_date:
            selected_date = norm_date
        else:
            today_str = now.strftime("%Y-%m-%d")
            selected_date = today_str if today_str in available_dates else (available_dates[0] if available_dates else today_str)

        now_minute_bucket = (now.minute // 5) * 5
        time_bucket = f"{now.strftime('%Y%m%d%H')}{now_minute_bucket:02d}"
        cache_key = f"{self.key}_v2_{selected_date}_wv{wo_ver}_qv{qlctkt_ver}_ov{org_ver}_{time_bucket}"

        with _cache_lock:
            if not bypass_cache and cache_key in _stats_cache:
                return _stats_cache[cache_key]

        gnoc_has_any = db.query(TaskCodinh).limit(1).first() is not None
        qlctkt_has_any = db.query(TaskQlctkt).filter(TaskQlctkt.is_cskh_2022 == False).limit(1).first() is not None

        missing_sources = []
        if not gnoc_has_any:
            missing_sources.append("gnoc")
        if not qlctkt_has_any:
            missing_sources.append("qlctkt")

        gnoc_max_date = None
        if gnoc_has_any:
            closed_dt_expr = func.coalesce(TaskCodinh.thoi_diem_ft_hoan_thanh, TaskCodinh.thoi_diem_cd_dong)
            max_dt = db.query(func.max(closed_dt_expr)).scalar()
            if max_dt:
                gnoc_max_date = max_dt.strftime("%Y-%m-%d") if hasattr(max_dt, "strftime") else str(max_dt)[:10]

        # 1. GNOC Group 1 aggregation by username
        g_conds = _build_gnoc_group1_conditions(selected_date)
        emp_username_expr = func.lower(func.trim(func.coalesce(TaskCodinh.nhan_vien, "")))
        gnoc_rows = []
        if "gnoc" not in missing_sources:
            gnoc_rows = (
                db.query(
                    emp_username_expr.label("username_key"),
                    func.sum(case((g_conds["ton_tac_vu"], 1), else_=0)).label("ton_tac_vu"),
                    func.sum(case((g_conds["ton_thc"], 1), else_=0)).label("ton_thc"),
                    func.sum(case((g_conds["ton_port_kem"], 1), else_=0)).label("ton_port_kem"),
                    func.sum(case((g_conds["ton_su_co"], 1), else_=0)).label("ton_su_co"),
                    func.sum(case((g_conds["ton_bao_hong_thc"], 1), else_=0)).label("ton_bao_hong_thc"),
                    func.sum(case((g_conds["ton_soc"], 1), else_=0)).label("ton_soc"),
                    func.sum(case((g_conds["ton_htdv"], 1), else_=0)).label("ton_htdv"),
                    func.sum(case((g_conds["wo_gnoc"], 1), else_=0)).label("wo_gnoc"),
                )
                .filter(or_(g_conds["ton_tac_vu"], g_conds["wo_gnoc"]))
                .group_by(emp_username_expr)
                .all()
            )

        # 2. QLCTKT Group 2 aggregation by nv_key
        q_conds = _build_qlctkt_group2_conditions(selected_date)
        qlctkt_rows = []
        if "qlctkt" not in missing_sources:
            qlctkt_rows = (
                db.query(
                    TaskQlctkt.nv_key,
                    func.sum(case((q_conds["ton_tk_dd"], 1), else_=0)).label("ton_tk_dd"),
                    func.sum(case((q_conds["ton_tk_ldtb"], 1), else_=0)).label("ton_tk_ldtb"),
                    func.sum(case((q_conds["tk_dd"], 1), else_=0)).label("tk_dd"),
                    func.sum(case((q_conds["tk_ldtb"], 1), else_=0)).label("tk_ldtb"),
                )
                .filter(
                    TaskQlctkt.is_cskh_2022 == False,
                    or_(q_conds["ton_tk_dd"], q_conds["ton_tk_ldtb"], q_conds["tk_dd"], q_conds["tk_ldtb"]),
                )
                .group_by(TaskQlctkt.nv_key)
                .all()
            )

        # 3. Org Lookup & Hierarchy Structures
        org = get_org_lookup(db)
        org_users = org["users"]
        org_clusters = org["clusters"]
        org_teams = org["teams"]

        cluster_map: Dict[Any, Dict[str, Any]] = {}
        for c in org_clusters:
            cid = c["id"]
            cluster_map[cid] = _init_nsld_entry(c["ten_cum"], {
                "cluster_id": cid,
                "ma_cum": c["ma_cum"],
                "ten_cum": c["ten_cum"],
                "sort_order": c["sort_order"],
                "is_other": False,
                "so_nv": 0,
            })

        other_cluster = _init_nsld_entry("Chưa phân cụm", {
            "cluster_id": None,
            "ma_cum": "OTHER",
            "ten_cum": "Chưa phân cụm",
            "sort_order": 99999,
            "is_other": True,
            "so_nv": 0,
        })

        team_map: Dict[Any, Dict[str, Any]] = {}
        for t in org_teams:
            tid = t["id"]
            team_map[tid] = _init_nsld_entry(t["ten_doi"], {
                "team_id": tid,
                "cluster_id": t["cluster_id"],
                "ma_doi": t["ma_doi"],
                "ten_doi": t["ten_doi"],
                "ma_cum": t.get("ma_cum", ""),
                "ten_cum": t.get("ten_cum", ""),
                "sort_order": t["sort_order"],
                "is_other": False,
                "so_nv": 0,
            })

        other_team = _init_nsld_entry("Chưa phân đội", {
            "team_id": None,
            "cluster_id": None,
            "ma_doi": "OTHER",
            "ten_doi": "Chưa phân đội",
            "ma_cum": "OTHER",
            "ten_cum": "Chưa phân cụm",
            "sort_order": 99999,
            "is_other": True,
            "so_nv": 0,
        })

        emp_map: Dict[str, Dict[str, Any]] = {}
        ht_to_ukey: Dict[str, str] = {}
        total_org_nv = 0

        for u_key, u in org_users.items():
            cid = u.get("cluster_id")
            tid = u.get("team_id")
            emp_map[u_key] = _init_nsld_entry(u.get("ho_ten", u.get("username", u_key)), {
                "employee_id": u.get("employee_id"),
                "username": u.get("username", u_key),
                "full_name": u.get("ho_ten", u_key),
                "key_name": u.get("ho_ten", u.get("username", u_key)),
                "group_name": u.get("ten_doi", ""),
                "team_name": u.get("ten_doi", ""),
                "cluster_name": u.get("ten_cum", ""),
                "team_id": tid,
                "cluster_id": cid,
                "is_leader": u.get("is_leader", False),
                "is_other": False,
                "so_nv": 1,
            })
            total_org_nv += 1
            if tid in team_map:
                team_map[tid]["so_nv"] += 1
            if cid in cluster_map:
                cluster_map[cid]["so_nv"] += 1

            ht_norm = normalize_key(u.get("ho_ten"))
            if ht_norm:
                ht_to_ukey[ht_norm] = u_key

        summary = _init_nsld_entry("Tổng cộng", {"so_nv": total_org_nv})

        # 4. Merge GNOC rows
        for row in gnoc_rows:
            uname = (row.username_key or "").strip().lower()
            u_info = org_users.get(uname)
            is_codinh_user = bool(u_info and uname in emp_map)

            # wo_gnoc chỉ tính các WO đóng của user thuộc danh sách /codinh
            vals = {
                "ton_tac_vu": int(row.ton_tac_vu or 0),
                "ton_thc": int(row.ton_thc or 0),
                "ton_port_kem": int(row.ton_port_kem or 0),
                "ton_su_co": int(row.ton_su_co or 0),
                "ton_bao_hong_thc": int(row.ton_bao_hong_thc or 0),
                "ton_soc": int(row.ton_soc or 0),
                "ton_htdv": int(row.ton_htdv or 0),
                "wo_gnoc": int(row.wo_gnoc or 0) if is_codinh_user else 0,
            }
            if not any(vals.values()):
                continue

            _bump_nsld_entry(summary, vals)

            if is_codinh_user:
                _bump_nsld_entry(emp_map[uname], vals)
                tid = u_info.get("team_id")
                cid = u_info.get("cluster_id")
                if tid in team_map:
                    _bump_nsld_entry(team_map[tid], vals)
                if cid in cluster_map:
                    _bump_nsld_entry(cluster_map[cid], vals)
            else:
                disp = uname if uname else "Chưa phân công"
                other_key = f"other_gnoc_{disp}"
                if other_key not in emp_map:
                    emp_map[other_key] = _init_nsld_entry(disp, {
                        "username": disp,
                        "full_name": disp,
                        "key_name": disp,
                        "group_name": "Chưa phân đội",
                        "team_name": "Chưa phân đội",
                        "cluster_name": "Chưa phân cụm",
                        "team_id": None,
                        "cluster_id": None,
                        "is_leader": False,
                        "is_other": True,
                        "so_nv": 0,
                    })
                _bump_nsld_entry(emp_map[other_key], vals)
                _bump_nsld_entry(other_team, vals)
                _bump_nsld_entry(other_cluster, vals)

        # 5. Merge QLCTKT rows
        for row in qlctkt_rows:
            nv_k = normalize_key(row.nv_key)
            vals = {
                "ton_tk_dd": int(row.ton_tk_dd or 0),
                "ton_tk_ldtb": int(row.ton_tk_ldtb or 0),
                "tk_dd": int(row.tk_dd or 0),
                "tk_ldtb": int(row.tk_ldtb or 0),
            }
            if not any(vals.values()):
                continue

            _bump_nsld_entry(summary, vals)

            u_key = ht_to_ukey.get(nv_k)
            if u_key and u_key in emp_map:
                _bump_nsld_entry(emp_map[u_key], vals)
                u_info = org_users.get(u_key, {})
                tid = u_info.get("team_id")
                cid = u_info.get("cluster_id")
                if tid in team_map:
                    _bump_nsld_entry(team_map[tid], vals)
                if cid in cluster_map:
                    _bump_nsld_entry(cluster_map[cid], vals)
            else:
                disp = nv_k if nv_k else "Chưa phân công"
                other_key = f"other_ql_{disp}"
                if other_key not in emp_map:
                    emp_map[other_key] = _init_nsld_entry(disp, {
                        "username": disp,
                        "full_name": disp,
                        "key_name": disp,
                        "group_name": "Chưa phân đội",
                        "team_name": "Chưa phân đội",
                        "cluster_name": "Chưa phân cụm",
                        "team_id": None,
                        "cluster_id": None,
                        "is_leader": False,
                        "is_other": True,
                        "so_nv": 0,
                    })
                _bump_nsld_entry(emp_map[other_key], vals)
                _bump_nsld_entry(other_team, vals)
                _bump_nsld_entry(other_cluster, vals)

        # 6. Finalize sums & NSLĐ
        _finalize_nsld_entry(summary)

        by_employee = []
        for e in emp_map.values():
            _finalize_nsld_entry(e)
            by_employee.append(e)
        by_employee.sort(key=lambda x: (
            x.get("is_other", False),
            -(x.get("nsld") if x.get("nsld") is not None else -1),
            -x.get("tong_ton", 0),
            x.get("full_name", "").lower(),
        ))

        by_cluster = []
        for c in org_clusters:
            cid = c["id"]
            if cid in cluster_map:
                _finalize_nsld_entry(cluster_map[cid])
                by_cluster.append(cluster_map[cid])
        _finalize_nsld_entry(other_cluster)
        if other_cluster["tong_ton"] > 0 or other_cluster["wo_gnoc"] > 0 or other_cluster["tk_dd"] > 0 or other_cluster["tk_ldtb"] > 0:
            by_cluster.append(other_cluster)

        by_team = []
        for t in org_teams:
            tid = t["id"]
            if tid in team_map:
                _finalize_nsld_entry(team_map[tid])
                by_team.append(team_map[tid])
        _finalize_nsld_entry(other_team)
        if other_team["tong_ton"] > 0 or other_team["wo_gnoc"] > 0 or other_team["tk_dd"] > 0 or other_team["tk_ldtb"] > 0:
            by_team.append(other_team)

        # 7. Data Freshness
        gnoc_update = _get_setting(db, "codinh_last_import_wo_time_vn")
        if not gnoc_update:
            latest_gnoc = db.query(ImportLog).filter(ImportLog.domain == "codinh", ImportLog.is_active == 1).order_by(ImportLog.imported_at.desc()).first()
            if latest_gnoc and latest_gnoc.imported_at:
                gnoc_update = (latest_gnoc.imported_at + timedelta(hours=7)).strftime("%d/%m/%Y %H:%M")

        qlctkt_update = _get_setting(db, "qlctkt_last_update_vn")
        if not qlctkt_update:
            latest_ql = db.query(ImportLog).filter(ImportLog.domain == "qlctkt", ImportLog.is_active == 1).order_by(ImportLog.imported_at.desc()).first()
            if latest_ql and latest_ql.imported_at:
                qlctkt_update = (latest_ql.imported_at + timedelta(hours=7)).strftime("%d/%m/%Y %H:%M")

        freshness_parts = []
        if gnoc_update:
            freshness_parts.append(f"GNOC: {gnoc_update}")
        if qlctkt_update:
            freshness_parts.append(f"QLCTKT: {qlctkt_update}")
        last_update_vn = " | ".join(freshness_parts) if freshness_parts else (now.strftime("%d/%m/%Y %H:%M"))

        res = {
            "active_report": {
                "key": self.key,
                "title": self.title,
                "description": self.description,
                "has_cabinets": False,
                "is_port_kem": False,
                "time_param_type": "date",
            },
            "selected_date": selected_date,
            "gnoc_max_date": gnoc_max_date,
            "available_dates": available_dates,
            "missing_sources": missing_sources,
            "summary": summary,
            "by_cluster": by_cluster,
            "by_team": by_team,
            "by_employee": by_employee,
            "last_data_update_vn": last_update_vn,
        }

        with _cache_lock:
            _stats_cache[cache_key] = res

        return res

    def get_drilldown(
        self,
        db: Session,
        target_date: Optional[str] = None,
        metric: str = "ton_tac_vu",
        filter_type: Optional[str] = None,
        filter_id: Optional[Any] = None,
        target_name: Optional[str] = None,
        search: Optional[str] = None,
        sort_by: Optional[str] = None,
        sort_order: str = "asc",
        page: int = 1,
        page_size: int = 50,
        now_override: Optional[datetime] = None,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        tz_vn = ZoneInfo("Asia/Ho_Chi_Minh")
        now = now_override if now_override else datetime.now(tz_vn).replace(tzinfo=None)

        available_dates = self.get_available_dates(db)
        norm_date = normalize_target_date(target_date)
        if norm_date:
            selected_date = norm_date
        else:
            today_str = now.strftime("%Y-%m-%d")
            selected_date = today_str if today_str in available_dates else (available_dates[0] if available_dates else today_str)

        org = get_org_lookup(db)
        org_users = org["users"]
        users_by_ho_ten = org.get("users_by_ho_ten", {})

        m_low = (metric or "ton_tac_vu").strip().lower()
        ft_low = (filter_type or "").lower()

        # QLCTKT metrics
        ql_conds = _build_qlctkt_group2_conditions(selected_date)
        if m_low in ql_conds:
            q_ql = db.query(TaskQlctkt).filter(ql_conds[m_low])

            if ft_low in ("other_team", "other_cluster"):
                valid_ht_keys = list(users_by_ho_ten.keys())
                q_ql = q_ql.filter(or_(
                    TaskQlctkt.nv_key == None,
                    TaskQlctkt.nv_key == "",
                    ~TaskQlctkt.nv_key.in_(valid_ht_keys),
                ))
            elif ft_low == "employee" and target_name:
                t_norm = normalize_key(target_name)
                u_info = org_users.get(t_norm)
                if u_info and u_info.get("ho_ten"):
                    ht_norm = normalize_key(u_info["ho_ten"])
                    q_ql = q_ql.filter(or_(TaskQlctkt.nv_key == t_norm, TaskQlctkt.nv_key == ht_norm))
                else:
                    q_ql = q_ql.filter(TaskQlctkt.nv_key == t_norm)
            elif ft_low in ("team", "doi") and (filter_id or target_name):
                team_ht_keys = [
                    k for k, u in users_by_ho_ten.items()
                    if str(u.get("team_id")) == str(filter_id) or u.get("ten_doi") == target_name
                ]
                q_ql = q_ql.filter(TaskQlctkt.nv_key.in_(team_ht_keys))
            elif ft_low in ("cluster", "cum") and (filter_id or target_name):
                cluster_ht_keys = [
                    k for k, u in users_by_ho_ten.items()
                    if str(u.get("cluster_id")) == str(filter_id) or u.get("ten_cum") == target_name
                ]
                q_ql = q_ql.filter(TaskQlctkt.nv_key.in_(cluster_ht_keys))

            if search and search.strip():
                s = f"%{search.strip().lower()}%"
                q_ql = q_ql.filter(or_(
                    func.lower(TaskQlctkt.task_id).like(s),
                    func.lower(TaskQlctkt.nv_thuc_hien).like(s),
                    func.lower(TaskQlctkt.ten_khach_hang).like(s),
                    func.lower(TaskQlctkt.account).like(s),
                    func.lower(TaskQlctkt.tram).like(s),
                ))

            total_count = q_ql.count()
            limit = min(page_size, 50000)
            offset = max(0, page - 1) * limit
            tasks = q_ql.offset(offset).limit(limit).all()

            items = []
            for t in tasks:
                items.append({
                    "task_id": t.task_id,
                    "so_hop_dong": t.account,
                    "account": t.account,
                    "ten_khach_hang": t.ten_khach_hang,
                    "dich_vu": t.dich_vu,
                    "loai_yeu_cau": t.loai_yeu_cau,
                    "dia_chi_lap_dat": t.dia_chi_lap_dat,
                    "to_doi_raw": t.to_doi_raw,
                    "tram": t.tram,
                    "tien_do": t.tien_do,
                    "nv_thuc_hien": t.nv_thuc_hien,
                    "ngay_tao": t.ngay_tao.strftime("%d/%m/%Y %H:%M:%S") if t.ngay_tao else None,
                    "ngay_ket_thuc_thuc_te": t.ngay_ket_thuc_thuc_te.strftime("%d/%m/%Y %H:%M:%S") if t.ngay_ket_thuc_thuc_te else None,
                    "so_gio_ton": t.so_gio_ton,
                    "ghi_chu_dau_moi": t.ghi_chu_dau_moi,
                    "ly_do_tich_huy": t.ly_do_tich_huy,
                    "ngay_tich_huy": t.ngay_tich_huy,
                    "tich_hen": t.tich_hen,
                    "trang_thai_gpon": t.trang_thai_gpon,
                    "cmtasktypename": t.cmtasktypename,
                })

            return {
                "source": "qlctkt",
                "report": self.key,
                "metric": metric,
                "date": selected_date,
                "total": total_count,
                "page": page,
                "page_size": page_size,
                "items": items,
            }

        # GNOC metrics
        gnoc_conds = _build_gnoc_group1_conditions(selected_date)
        cond = gnoc_conds.get(m_low, gnoc_conds["ton_tac_vu"])
        q_gnoc = db.query(TaskCodinh).filter(cond)

        emp_username_expr = func.lower(func.trim(func.coalesce(TaskCodinh.nhan_vien, "")))
        if m_low == "wo_gnoc":
            q_gnoc = q_gnoc.filter(emp_username_expr.in_(list(org_users.keys())))
        if ft_low in ("other_team", "other_cluster"):
            valid_usernames = list(org_users.keys())
            q_gnoc = q_gnoc.filter(or_(
                TaskCodinh.nhan_vien == None,
                TaskCodinh.nhan_vien == "",
                ~emp_username_expr.in_(valid_usernames),
            ))
        elif ft_low == "employee" and target_name:
            t_norm = normalize_key(target_name)
            matched_u = [k for k, u in org_users.items() if k == t_norm or normalize_key(u.get("ho_ten")) == t_norm]
            if matched_u:
                q_gnoc = q_gnoc.filter(emp_username_expr.in_(matched_u))
            else:
                q_gnoc = q_gnoc.filter(emp_username_expr == t_norm)
        elif ft_low in ("team", "doi") and (filter_id or target_name):
            team_usernames = [
                k for k, u in org_users.items()
                if str(u.get("team_id")) == str(filter_id) or u.get("ten_doi") == target_name
            ]
            q_gnoc = q_gnoc.filter(emp_username_expr.in_(team_usernames))
        elif ft_low in ("cluster", "cum") and (filter_id or target_name):
            cluster_usernames = [
                k for k, u in org_users.items()
                if str(u.get("cluster_id")) == str(filter_id) or u.get("ten_cum") == target_name
            ]
            q_gnoc = q_gnoc.filter(emp_username_expr.in_(cluster_usernames))

        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            q_gnoc = q_gnoc.filter(or_(
                func.lower(TaskCodinh.ma_cong_viec).like(s),
                func.lower(TaskCodinh.loai_cong_viec).like(s),
                func.lower(TaskCodinh.noi_dung_cong_viec).like(s),
                func.lower(TaskCodinh.nhan_vien).like(s),
                func.lower(TaskCodinh.ma_tram).like(s),
                func.lower(TaskCodinh.trang_thai).like(s),
            ))

        total_count = q_gnoc.count()
        limit = min(page_size, 50000)
        offset = max(0, page - 1) * limit
        sort_asc = (sort_order or "asc").lower() == "asc"
        q_gnoc = q_gnoc.order_by(
            TaskCodinh.thoi_diem_bat_dau_thuc_hien.asc() if sort_asc else TaskCodinh.thoi_diem_bat_dau_thuc_hien.desc()
        )
        tasks = q_gnoc.offset(offset).limit(limit).all()

        items = []
        for t in tasks:
            account_val = _extract_account_from_content(t.noi_dung_cong_viec)
            ton_hours = None
            if t.thoi_diem_bat_dau_thuc_hien:
                ton_hours = round((now - t.thoi_diem_bat_dau_thuc_hien).total_seconds() / 3600.0, 1)
            items.append({
                "ma_cong_viec": t.ma_cong_viec,
                "account": account_val,
                "thoi_gian_ton_hours": ton_hours,
                "loai_cong_viec": t.loai_cong_viec,
                "noi_dung_cong_viec": t.noi_dung_cong_viec,
                "trang_thai": t.trang_thai,
                "nhan_vien": t.nhan_vien,
                "employee_assigned_name": t.nhan_vien,
                "employee_username": t.nhan_vien,
                "nhom": t.nhom,
                "group_name": t.nhom,
                "ma_tram": t.ma_tram,
                "station_code": t.ma_tram,
                "muc_do_uu_tien": t.muc_do_uu_tien,
                "thoi_diem_tao": t.thoi_diem_tao.strftime("%d/%m/%Y %H:%M:%S") if t.thoi_diem_tao else None,
                "thoi_diem_bat_dau_thuc_hien": t.thoi_diem_bat_dau_thuc_hien.strftime("%d/%m/%Y %H:%M:%S") if t.thoi_diem_bat_dau_thuc_hien else None,
                "thoi_diem_yeu_cau_ket_thuc": (t.thoi_diem_cd_dong or t.thoi_diem_ft_hoan_thanh).strftime("%d/%m/%Y %H:%M:%S") if (t.thoi_diem_cd_dong or t.thoi_diem_ft_hoan_thanh) else None,
                "thoi_gian_con_lai": t.thoi_gian_con_lai_num if t.thoi_gian_con_lai_num is not None else t.thoi_gian_con_lai,
                "thoi_diem_ft_hoan_thanh": t.thoi_diem_ft_hoan_thanh.strftime("%d/%m/%Y %H:%M:%S") if t.thoi_diem_ft_hoan_thanh else None,
                "thoi_diem_cd_dong": t.thoi_diem_cd_dong.strftime("%d/%m/%Y %H:%M:%S") if t.thoi_diem_cd_dong else None,
                "is_soc_mat_tin_hieu": getattr(t, "is_soc_mat_tin_hieu", 0),
                "is_ho_tro_dich_vu": getattr(t, "is_ho_tro_dich_vu", 0),
                "cabinets": [],
            })

        return {
            "source": "gnoc",
            "report": self.key,
            "metric": metric,
            "date": selected_date,
            "total": total_count,
            "page": page,
            "page_size": page_size,
            "items": items,
        }
