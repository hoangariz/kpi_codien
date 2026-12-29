import threading
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, case, and_, or_, distinct
from sqlalchemy.orm import Session

from backend.database import is_sqlite
from backend.models.task_qlctkt import TaskQlctkt
from backend.services.codinh.base import BaseReport
from backend.services.codinh.org import get_org_lookup, get_org_version
from backend.services.codinh.normalize import normalize_key
from backend.services.codinh.importer_qlctkt import get_qlctkt_version
from backend.services.codinh.importer import _get_setting
from backend.services.codinh.reports.ton_tk_theo_ngay import (
    normalize_target_date,
    get_30_days_list,
)

_stats_cache: Dict[str, Any] = {}
_cache_lock = threading.Lock()


def clear_nghiem_thu_theo_ngay_cache():
    global _stats_cache
    with _cache_lock:
        _stats_cache.clear()


class NghiemThuTheoNgayReport(BaseReport):
    key: str = "nghiem_thu_theo_ngay"
    title: str = "Nghiệm thu theo ngày"
    description: str = "Báo cáo tổng hợp nghiệm thu theo ngày (PTM, ĐD [VTCI / Ngoài VTCI], lđ) trong 30 ngày gần nhất"
    model_class = TaskQlctkt
    join_key_type: str = "full_name"
    time_param_type: str = "date"

    def get_available_dates(self, db: Session) -> List[str]:
        """Lấy danh sách các ngày có dữ liệu từ ngay_ket_thuc_thuc_te và ngay_tao."""
        dates = set()
        if is_sqlite:
            expr_kt = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_ket_thuc_thuc_te)
            expr_tao = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_tao)
        else:
            expr_kt = func.date_format(TaskQlctkt.ngay_ket_thuc_thuc_te, "%Y-%m-%d")
            expr_tao = func.date_format(TaskQlctkt.ngay_tao, "%Y-%m-%d")

        for r in db.query(distinct(expr_kt)).filter(TaskQlctkt.ngay_ket_thuc_thuc_te.isnot(None), TaskQlctkt.is_cskh_2022 == False).all():
            if r[0]:
                dates.add(r[0])
        for r in db.query(distinct(expr_tao)).filter(TaskQlctkt.ngay_tao.isnot(None), TaskQlctkt.is_cskh_2022 == False).all():
            if r[0]:
                dates.add(r[0])

        sorted_dates = sorted(list(dates), reverse=True)
        if not sorted_dates:
            vn_today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).strftime("%Y-%m-%d")
            sorted_dates = [vn_today]
        return sorted_dates

    @staticmethod
    def _build_conditions():
        """
        Định nghĩa phân loại trong tập Nghiệm thu:
        - cond_nt (PTM): Kết thúc / Cập nhật hồ sơ, loại trừ CSKH
        - cond_dd: Đường dây mới (is_duong_day_moi == True, gồm cả thay đổi địa chỉ nếu đường dây mới)
        - cond_vtci: Đường dây mới có gói cước = 'VCIHGD - VCIHGD'
        - cond_dd_other: Đường dây mới KHÔNG có gói cước = 'VCIHGD - VCIHGD'
        - cond_ld: Trạng thái GPON = 'đường dây có sẵn' (hoặc not is_duong_day_moi)
        Kiểm tra tổng: cond_vtci + cond_dd_other = cond_dd; cond_dd + cond_ld = cond_nt (PTM)
        """
        cond_nt = and_(
            func.trim(func.coalesce(TaskQlctkt.tien_do, "")).in_(
                ["Kết thúc", "kết thúc", "Cập nhật hồ sơ", "cập nhật hồ sơ"]
            ),
            TaskQlctkt.ngay_ket_thuc_thuc_te.isnot(None),
            TaskQlctkt.is_cskh_2022 == False,
        )
        gpon_lower = func.lower(func.trim(func.coalesce(TaskQlctkt.trang_thai_gpon, "")))
        is_vtc_expr = func.lower(func.trim(func.coalesce(TaskQlctkt.goi_cuoc, ""))) == "vcihgd - vcihgd"

        cond_dd = (TaskQlctkt.is_duong_day_moi == True)
        cond_vtci = and_(TaskQlctkt.is_duong_day_moi == True, is_vtc_expr)
        cond_dd_other = and_(TaskQlctkt.is_duong_day_moi == True, ~is_vtc_expr)
        cond_ld = or_(
            gpon_lower == "đường dây có sẵn",
            TaskQlctkt.is_duong_day_moi == False,
            TaskQlctkt.is_duong_day_moi == None,
        )
        return cond_nt, cond_dd, cond_vtci, cond_dd_other, cond_ld

    def compute_stats(
        self,
        db: Session,
        target_date: Optional[str] = None,
        target_month: Optional[str] = None,
        now_override: Optional[datetime] = None,
        bypass_cache: bool = False,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        qlctkt_ver = get_qlctkt_version()
        org_ver = get_org_version()

        tz_vn = ZoneInfo("Asia/Ho_Chi_Minh")
        if now_override:
            now = now_override
        else:
            now = datetime.now(tz_vn).replace(tzinfo=None)

        available_dates = self.get_available_dates(db)
        norm_date = normalize_target_date(target_date)

        if norm_date:
            selected_date = norm_date
        else:
            today_str = now.strftime("%Y-%m-%d")
            if today_str in available_dates:
                selected_date = today_str
            else:
                selected_date = available_dates[0] if available_dates else today_str

        # 5-minute round bucket for cache key
        now_minute_bucket = (now.minute // 5) * 5
        time_bucket = f"{now.strftime('%Y%m%d%H')}{now_minute_bucket:02d}"
        cache_key = f"{self.key}_v3_{selected_date}_qv{qlctkt_ver}_ov{org_ver}_{time_bucket}"

        with _cache_lock:
            if not bypass_cache and cache_key in _stats_cache:
                return _stats_cache[cache_key]

        past_30_days = get_30_days_list(selected_date)
        oldest_day = past_30_days[-1]  # D-29

        if is_sqlite:
            date_kt_expr = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_ket_thuc_thuc_te)
        else:
            date_kt_expr = func.date_format(TaskQlctkt.ngay_ket_thuc_thuc_te, "%Y-%m-%d")

        cond_nt, cond_dd, cond_vtci, cond_dd_other, cond_ld = self._build_conditions()
        cond_in_30d = and_(cond_nt, date_kt_expr >= oldest_day, date_kt_expr <= selected_date)

        # Tổng 30 ngày (PTM, ĐD tổng, VTCI, ĐD ngoài VTCI, lđ)
        query_cols = [
            TaskQlctkt.nv_key,
            func.sum(case((cond_in_30d, 1), else_=0)).label("tong_ptm"),
            func.sum(case((and_(cond_in_30d, cond_dd), 1), else_=0)).label("tong_dd"),
            func.sum(case((and_(cond_in_30d, cond_vtci), 1), else_=0)).label("tong_vtci"),
            func.sum(case((and_(cond_in_30d, cond_dd_other), 1), else_=0)).label("tong_dd_other"),
            func.sum(case((and_(cond_in_30d, cond_ld), 1), else_=0)).label("tong_ld"),
        ]

        # 30 ngày x 4 cột con = 120 cột: PTM, VTCI, dd_other, lđ
        for d_str in past_30_days:
            prefix = f"d_{d_str.replace('-', '_')}"
            c_day = and_(cond_nt, date_kt_expr == d_str)
            query_cols.append(func.sum(case((c_day, 1), else_=0)).label(f"{prefix}_ptm"))
            query_cols.append(func.sum(case((and_(c_day, cond_vtci), 1), else_=0)).label(f"{prefix}_vtci"))
            query_cols.append(func.sum(case((and_(c_day, cond_dd_other), 1), else_=0)).label(f"{prefix}_dd_other"))
            query_cols.append(func.sum(case((and_(c_day, cond_ld), 1), else_=0)).label(f"{prefix}_ld"))

        agg_rows = db.query(*query_cols).filter(cond_in_30d).group_by(TaskQlctkt.nv_key).all()

        # Tổ chức nhân sự CĐBR
        org = get_org_lookup(db)
        users_by_ho_ten = org.get("users_by_ho_ten", {})
        org_clusters = org["clusters"]
        org_teams = org["teams"]

        day_sub_keys = []
        for d_str in past_30_days:
            prefix = f"d_{d_str.replace('-', '_')}"
            day_sub_keys.extend([f"{prefix}_ptm", f"{prefix}_vtci", f"{prefix}_dd_other", f"{prefix}_ld"])

        def _init_entry(key_name: str, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
            e = {
                "key_name": key_name,
                "so_nv": 0,
                "tong_ptm": 0,
                "tong_dd": 0,
                "tong_vtci": 0,
                "tong_dd_other": 0,
                "tong_ld": 0,
            }
            for dk in day_sub_keys:
                e[dk] = 0
            if extra:
                e.update(extra)
            return e

        def _bump_entry(target: Dict[str, Any], source: Dict[str, Any]):
            for tk in ("tong_ptm", "tong_dd", "tong_vtci", "tong_dd_other", "tong_ld"):
                target[tk] += source.get(tk, 0)
            for dk in day_sub_keys:
                target[dk] += source.get(dk, 0)

        cluster_map: Dict[Any, Dict[str, Any]] = {}
        for c in org_clusters:
            cid = c["id"]
            cluster_map[cid] = _init_entry(c["ten_cum"], {
                "cluster_id": cid,
                "ma_cum": c["ma_cum"],
                "ten_cum": c["ten_cum"],
                "sort_order": c["sort_order"],
                "is_other": False,
                "so_nv": 0,
            })

        other_cluster = _init_entry("Chưa phân cụm", {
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
            cid = t.get("cluster_id")
            team_map[tid] = _init_entry(t["ten_doi"], {
                "team_id": tid,
                "cluster_id": cid,
                "ma_doi": t["ma_doi"],
                "ten_doi": t["ten_doi"],
                "ma_cum": t.get("ma_cum", ""),
                "ten_cum": t.get("ten_cum", ""),
                "sort_order": t["sort_order"],
                "is_other": False,
                "so_nv": 0,
            })

        other_team = _init_entry("Chưa phân đội", {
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
        for ht_key, u in users_by_ho_ten.items():
            cid = u.get("cluster_id")
            tid = u.get("team_id")
            emp_map[ht_key] = _init_entry(u.get("ho_ten", ht_key), {
                "employee_id": u.get("employee_id"),
                "username": u.get("username", ""),
                "full_name": u.get("ho_ten", ht_key),
                "key_name": u.get("ho_ten", ht_key),
                "group_name": u.get("ten_doi", ""),
                "team_name": u.get("ten_doi", ""),
                "cluster_name": u.get("ten_cum", ""),
                "team_id": tid,
                "ten_doi": u.get("ten_doi", ""),
                "cluster_id": cid,
                "ma_cum": u.get("ma_cum", ""),
                "ten_cum": u.get("ten_cum", ""),
                "is_other": False,
                "so_nv": 1,
            })
            if tid in team_map:
                team_map[tid]["so_nv"] += 1
            if cid in cluster_map:
                cluster_map[cid]["so_nv"] += 1

        summary = _init_entry("Tất cả", {
            "so_nv": len(users_by_ho_ten),
            "report_key": self.key,
            "selected_date": selected_date,
        })

        other_emp_counter = 0
        for r in agg_rows:
            nv_key = r[0]
            metrics = {
                "tong_ptm": int(r[1] or 0),
                "tong_dd": int(r[2] or 0),
                "tong_vtci": int(r[3] or 0),
                "tong_dd_other": int(r[4] or 0),
                "tong_ld": int(r[5] or 0),
            }
            for idx, dk in enumerate(day_sub_keys):
                metrics[dk] = int(r[6 + idx] or 0)

            _bump_entry(summary, metrics)

            if nv_key and nv_key in emp_map:
                emp_entry = emp_map[nv_key]
                _bump_entry(emp_entry, metrics)
                tid = emp_entry["team_id"]
                cid = emp_entry["cluster_id"]
                if tid in team_map:
                    _bump_entry(team_map[tid], metrics)
                if cid in cluster_map:
                    _bump_entry(cluster_map[cid], metrics)
            else:
                other_emp_counter += 1
                emp_key = nv_key or f"other_{other_emp_counter}"
                unmatched_emp_entry = _init_entry(nv_key or "Chưa phân đội", {
                    "employee_id": None,
                    "key_name": nv_key or "Chưa phân đội",
                    "full_name": nv_key or "Chưa phân đội",
                    "group_name": "Chưa phân đội",
                    "team_name": "Chưa phân đội",
                    "cluster_name": "Chưa phân cụm",
                    "team_id": None,
                    "ten_doi": "Chưa phân đội",
                    "cluster_id": None,
                    "ten_cum": "Chưa phân cụm",
                    "is_other": True,
                    "so_nv": 0,
                })
                _bump_entry(unmatched_emp_entry, metrics)
                emp_map[emp_key] = unmatched_emp_entry
                _bump_entry(other_team, metrics)
                _bump_entry(other_cluster, metrics)

        by_cluster = [c for c in cluster_map.values()]
        by_cluster.sort(key=lambda x: x["sort_order"])
        if other_cluster["tong_ptm"] > 0:
            by_cluster.append(other_cluster)

        by_team = [t for t in team_map.values()]
        by_team.sort(key=lambda x: (x.get("ma_cum") or "", x["sort_order"]))
        if other_team["tong_ptm"] > 0:
            by_team.append(other_team)

        by_employee = list(emp_map.values())
        by_employee.sort(key=lambda x: (x.get("ten_cum") or "", x.get("ten_doi") or "", x["full_name"]))

        updated_at = _get_setting(db, "qlctkt_last_update_vn", now.strftime("%d/%m/%Y %H:%M"))

        # Số liệu ngày hiện tại / ngày mốc (d0) cho thẻ tóm tắt
        d0_prefix = f"d_{selected_date.replace('-', '_')}"
        summary["today_ptm"] = int(summary.get(f"{d0_prefix}_ptm", 0) or 0)
        summary["today_vtci"] = int(summary.get(f"{d0_prefix}_vtci", 0) or 0)
        summary["today_dd_other"] = int(summary.get(f"{d0_prefix}_dd_other", 0) or 0)
        summary["today_dd"] = summary["today_vtci"] + summary["today_dd_other"]
        summary["today_ld"] = int(summary.get(f"{d0_prefix}_ld", 0) or 0)

        date_columns_meta = []
        for d_str in past_30_days:
            dt_obj = datetime.strptime(d_str, "%Y-%m-%d")
            prefix = f"d_{d_str.replace('-', '_')}"
            date_columns_meta.append({
                "key": prefix,
                "date": d_str,
                "label": dt_obj.strftime("%d/%m"),
                "full_date_vn": dt_obj.strftime("%d/%m/%Y"),
                "is_today": (d_str == now.strftime("%Y-%m-%d")),
                "day_of_week": dt_obj.weekday(),  # 5: T7, 6: CN
            })

        result = {
            "key": self.key,
            "title": self.title,
            "description": self.description,
            "selected_date": selected_date,
            "available_dates": available_dates,
            "past_30_days": past_30_days,
            "date_columns_meta": date_columns_meta,
            "summary": summary,
            "by_cluster": by_cluster,
            "by_team": by_team,
            "by_employee": by_employee,
            "last_data_update_vn": updated_at,
        }

        with _cache_lock:
            _stats_cache[cache_key] = result

        return result

    def get_drilldown(
        self,
        db: Session,
        target_month: Optional[str] = None,
        target_date: Optional[str] = None,
        metric: str = "tong_ptm",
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
        if now_override:
            now = now_override
        else:
            now = datetime.now(tz_vn).replace(tzinfo=None)

        norm_d = normalize_target_date(target_date or target_month)
        selected_date = norm_d or now.strftime("%Y-%m-%d")

        past_30_days = get_30_days_list(selected_date)
        oldest_day = past_30_days[-1]

        if is_sqlite:
            date_kt_expr = func.strftime("%Y-%m-%d", TaskQlctkt.ngay_ket_thuc_thuc_te)
        else:
            date_kt_expr = func.date_format(TaskQlctkt.ngay_ket_thuc_thuc_te, "%Y-%m-%d")

        cond_nt, cond_dd, cond_vtci, cond_dd_other, cond_ld = self._build_conditions()
        cond_in_30d = and_(cond_nt, date_kt_expr >= oldest_day, date_kt_expr <= selected_date)

        q = db.query(TaskQlctkt).filter(cond_nt)

        m_low = (metric or "tong_ptm").lower().strip()
        if m_low in ("tong_ptm", "tong_nt"):
            q = q.filter(cond_in_30d)
        elif m_low == "tong_dd":
            q = q.filter(cond_in_30d, cond_dd)
        elif m_low == "tong_vtci":
            q = q.filter(cond_in_30d, cond_vtci)
        elif m_low == "tong_dd_other":
            q = q.filter(cond_in_30d, cond_dd_other)
        elif m_low == "tong_ld":
            q = q.filter(cond_in_30d, cond_ld)
        elif m_low.startswith("d_"):
            # d_YYYY_MM_DD_sub (sub may be dd_other, ptm, vtci, dd, ld)
            parts = m_low.split("_")
            if len(parts) >= 5:
                day_target = f"{parts[1]}-{parts[2]}-{parts[3]}"
                sub = "_".join(parts[4:])
                q = q.filter(date_kt_expr == day_target)
                if sub == "vtci":
                    q = q.filter(cond_vtci)
                elif sub == "dd_other":
                    q = q.filter(cond_dd_other)
                elif sub == "dd":
                    q = q.filter(cond_dd)
                elif sub == "ld":
                    q = q.filter(cond_ld)
                # 'ptm' keeps all cond_nt on day_target
            else:
                day_target = m_low[2:].replace("_", "-")
                q = q.filter(date_kt_expr == day_target)
        else:
            q = q.filter(cond_in_30d)

        org = get_org_lookup(db)
        users_by_ho_ten = org.get("users_by_ho_ten", {})

        ft_low = (filter_type or "").lower()
        if ft_low in ("other_team", "other_cluster"):
            valid_ht_keys = list(users_by_ho_ten.keys())
            q = q.filter(or_(
                TaskQlctkt.nv_key == None,
                TaskQlctkt.nv_key == "",
                ~TaskQlctkt.nv_key.in_(valid_ht_keys)
            ))
        elif ft_low == "employee":
            emp_key = normalize_key(target_name) if target_name else None
            if not emp_key and filter_id:
                for k, u in users_by_ho_ten.items():
                    if str(u.get("employee_id")) == str(filter_id) or str(u.get("id")) == str(filter_id):
                        emp_key = k
                        break
            if emp_key:
                q = q.filter(or_(
                    TaskQlctkt.nv_key == emp_key,
                    func.lower(TaskQlctkt.nv_thuc_hien) == func.lower(target_name) if target_name else False
                ))
            elif target_name:
                q = q.filter(func.lower(TaskQlctkt.nv_thuc_hien) == func.lower(target_name.strip()))
        elif ft_low in ("team", "doi") and (filter_id or target_name):
            team_ht_keys = [k for k, u in users_by_ho_ten.items() if str(u.get("team_id")) == str(filter_id) or u.get("ten_doi") == target_name]
            q = q.filter(TaskQlctkt.nv_key.in_(team_ht_keys))
        elif ft_low in ("cluster", "cum") and (filter_id or target_name):
            cluster_ht_keys = [k for k, u in users_by_ho_ten.items() if str(u.get("cluster_id")) == str(filter_id) or u.get("ten_cum") == target_name]
            q = q.filter(TaskQlctkt.nv_key.in_(cluster_ht_keys))

        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            q = q.filter(or_(
                func.lower(TaskQlctkt.task_id).like(s),
                func.lower(TaskQlctkt.account).like(s),
                func.lower(TaskQlctkt.ten_khach_hang).like(s),
                func.lower(TaskQlctkt.nv_thuc_hien).like(s),
                func.lower(TaskQlctkt.tram).like(s),
                func.lower(TaskQlctkt.dich_vu).like(s),
                func.lower(TaskQlctkt.dia_chi_lap_dat).like(s),
            ))

        total_count = q.count()

        sb_low = (sort_by or "ngay_ket_thuc_thuc_te").lower()
        order_asc = (sort_order.lower() == "asc")

        col_map = {
            "task_id": TaskQlctkt.task_id,
            "ngay_tao": TaskQlctkt.ngay_tao,
            "ngay_ket_thuc_thuc_te": TaskQlctkt.ngay_ket_thuc_thuc_te,
            "tien_do": TaskQlctkt.tien_do,
            "nv_thuc_hien": TaskQlctkt.nv_thuc_hien,
            "tram": TaskQlctkt.tram,
            "so_gio_ton": TaskQlctkt.so_gio_ton,
            "account": TaskQlctkt.account,
            "ten_khach_hang": TaskQlctkt.ten_khach_hang,
        }
        order_col = col_map.get(sb_low, TaskQlctkt.ngay_ket_thuc_thuc_te)
        q = q.order_by(order_col.asc() if order_asc else order_col.desc())

        limit = min(page_size, 20000)
        offset = max(0, page - 1) * limit
        tasks = q.offset(offset).limit(limit).all()

        items = []
        for t in tasks:
            items.append({
                "task_id": t.task_id,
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
                "is_duong_day_moi": t.is_duong_day_moi,
            })

        return {
            "source": "qlctkt",
            "report": self.key,
            "metric": metric,
            "date": selected_date,
            "total": total_count,
            "total_items": total_count,
            "page": page,
            "page_size": page_size,
            "items": items,
        }
