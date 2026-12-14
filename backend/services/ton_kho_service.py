import io
import os
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union
from uuid import uuid4

import openpyxl
import pandas as pd
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.config import BASE_DIR, UPLOAD_DIR
from backend.models.ton_kho import TonKhoDonVi, TonKhoImportLog, TonKhoNhanVien
from backend.services.codinh.normalize import normalize_key
from backend.services.codinh.org import get_org_lookup


TON_KHO_UPLOAD_DIR = UPLOAD_DIR / "tonkho"
TON_KHO_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _strip_accents(s: Any) -> str:
    if s is None:
        return ""
    val = unicodedata.normalize("NFD", str(s))
    val = "".join(c for c in val if unicodedata.category(c) != "Mn")
    val = val.replace("đ", "d").replace("Đ", "D")
    return re.sub(r"\s+", " ", val).strip().lower()


def _clean_str(val: Any) -> str:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return ""
    s = str(val).strip()
    if s.lower() in ("nan", "none", "null"):
        return ""
    return s


def _to_float(val: Any) -> float:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return 0.0
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "")
    if not s or s.lower() in ("nan", "none", "null", "-"):
        return 0.0
    try:
        return float(s)
    except Exception:
        return 0.0


def _fmt_qty(val: float) -> Union[int, float]:
    if val is None:
        return 0
    if abs(val - round(val)) < 1e-6:
        return int(round(val))
    return round(val, 2)


def _read_excel_raw(file_path: Union[str, Path]) -> pd.DataFrame:
    fp = str(file_path)
    for engine in ("calamine", "openpyxl", None):
        try:
            if engine:
                return pd.read_excel(fp, header=None, engine=engine)
            return pd.read_excel(fp, header=None)
        except Exception:
            continue
    raise ValueError("Không thể đọc file Excel Tồn Kho (hỗ trợ .xlsx, .xls)")


def _detect_header_and_report_time(df_raw: pd.DataFrame) -> Tuple[int, Optional[str]]:
    header_idx = None
    report_time_str = None

    scan_limit = min(25, len(df_raw))
    for r_idx in range(scan_limit):
        row_list = [str(x).strip() if pd.notna(x) else "" for x in df_raw.iloc[r_idx]]
        row_norm = [_strip_accents(x) for x in row_list]

        for idx, cell_norm in enumerate(row_norm):
            if "thoi gian lay bao cao" in cell_norm:
                for nxt in range(idx + 1, min(idx + 4, len(row_list))):
                    if row_list[nxt]:
                        report_time_str = row_list[nxt]
                        break

        has_ma_mh = any(c == "ma mat hang" or "ma mat hang" in c for c in row_norm)
        has_ten_mh = any(c == "ten mat hang" or "ten mat hang" in c for c in row_norm)
        if has_ma_mh and has_ten_mh:
            header_idx = r_idx
            break

    if header_idx is None:
        raise ValueError("Không tìm thấy dòng tiêu đề chứa 'Mã mặt hàng' và 'Tên mặt hàng' trong 25 dòng đầu.")

    return header_idx, report_time_str


def _find_col(columns: List[str], *exact_or_contains: str) -> Optional[str]:
    norm_cols = {c: _strip_accents(c) for c in columns}
    # 1. Exact match first
    for pat in exact_or_contains:
        p = _strip_accents(pat)
        for c, cn in norm_cols.items():
            if cn == p:
                return c
    # 2. Substring match
    for pat in exact_or_contains:
        p = _strip_accents(pat)
        for c, cn in norm_cols.items():
            if p in cn:
                return c
    return None


def _parse_nv_cell(nv_raw: str) -> Tuple[str, str, str]:
    """
    Tách chuỗi cột 'Nhân viên' dạng 'THIENNV16_CTCT_HTH - Nguyễn Viết Thiện'
    -> (nv_username, nv_name, nv_key)
    """
    s = _clean_str(nv_raw)
    if not s:
        return "", "", ""
    if " - " in s:
        parts = s.split(" - ", 1)
        u_part = parts[0].strip()
        name_part = parts[1].strip()
    elif "-" in s:
        parts = s.rsplit("-", 1)
        u_part = parts[0].strip()
        name_part = parts[1].strip()
    else:
        u_part = ""
        name_part = s
    return u_part, name_part, normalize_key(name_part)


def _is_valid_tt(tt_val: Any) -> bool:
    if tt_val is None or (isinstance(tt_val, float) and pd.isna(tt_val)):
        return False
    if isinstance(tt_val, (int, float)):
        return True
    s = str(tt_val).strip()
    return bool(re.match(r"^\d+(\.0+)?$", s))


def _resolve_employee_org(
    nv_name: str,
    nv_username: str,
    nv_key: str,
    org_lookup: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    users_by_ht = org_lookup.get("users_by_ho_ten", {})
    users_by_uname = org_lookup.get("users", {})

    if nv_key and nv_key in users_by_ht:
        return users_by_ht[nv_key]

    u_low = (nv_username or "").strip().lower()
    if u_low:
        if u_low in users_by_uname:
            return users_by_uname[u_low]
        # Sometimes username in inventory has suffix like D00124389 vs d00124389
        prefix = u_low.split("_")[0].strip()
        if prefix and prefix in users_by_uname:
            return users_by_uname[prefix]

    return None


def save_uploaded_file_bytes(raw_bytes: bytes, original_filename: str, file_type: str) -> Tuple[str, int]:
    ext = Path(original_filename).suffix or ".xlsx"
    stored_name = f"{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}_{file_type}_{uuid4().hex[:8]}{ext}"
    dest = TON_KHO_UPLOAD_DIR / stored_name
    dest.write_bytes(raw_bytes)
    return stored_name, len(raw_bytes)


def import_ton_kho_don_vi(
    db: Session,
    file_path: Union[str, Path],
    original_filename: str,
    stored_filename: Optional[str] = None,
    file_size_bytes: int = 0,
    reuse_log_id: Optional[int] = None,
) -> Dict[str, Any]:
    df_raw = _read_excel_raw(file_path)
    header_idx, report_time_str = _detect_header_and_report_time(df_raw)

    headers = [re.sub(r"\s+", " ", str(c).strip()) if pd.notna(c) else f"COL_{i}" for i, c in enumerate(df_raw.iloc[header_idx])]
    df = df_raw.iloc[header_idx + 1:].copy()
    df.columns = headers

    col_tt = _find_col(headers, "tt", "stt")
    col_loai = _find_col(headers, "loại hàng", "loai hang")
    col_ma_mh = _find_col(headers, "mã mặt hàng", "ma mat hang")
    col_ten_mh = _find_col(headers, "tên mặt hàng", "ten mat hang")
    col_ma_ht = _find_col(headers, "mã mặt hàng hoạch toán", "ma mat hang hoach toan")
    col_ten_ht = _find_col(headers, "tên mặt hàng hoạch toán", "ten mat hang hoach toan")
    col_dvt = _find_col(headers, "đơn vị tính", "don vi tinh")
    col_tt_hang = _find_col(headers, "trạng thái", "trang thai")
    col_ton_dv = _find_col(headers, "số lượng tồn tại đơn vị", "ton tai don vi")
    col_ton_nv_dv = _find_col(headers, "số lượng tồn kho nv của đơn vị", "ton kho nv cua don vi")
    col_tong_ton = _find_col(headers, "tổng tồn", "tong ton")

    if not col_ma_mh or not col_tong_ton:
        raise ValueError("File Tồn Kho Đơn Vị thiếu cột bắt buộc ('Mã mặt hàng' hoặc 'Tổng tồn').")

    rows_to_insert: List[Dict[str, Any]] = []
    total_qty = 0.0

    for _, r in df.iterrows():
        if col_tt and not _is_valid_tt(r[col_tt]):
            continue
        ma_mh = _clean_str(r[col_ma_mh]) if col_ma_mh else ""
        if not ma_mh:
            continue

        qty_dv = _to_float(r[col_ton_dv]) if col_ton_dv else 0.0
        qty_nv_dv = _to_float(r[col_ton_nv_dv]) if col_ton_nv_dv else 0.0
        qty_tong = _to_float(r[col_tong_ton]) if col_tong_ton else (qty_dv + qty_nv_dv)
        total_qty += qty_tong

        rows_to_insert.append({
            "loai_hang": _clean_str(r[col_loai]) if col_loai else "",
            "ma_mat_hang": ma_mh,
            "ten_mat_hang": _clean_str(r[col_ten_mh]) if col_ten_mh else "",
            "ma_mat_hang_hoach_toan": _clean_str(r[col_ma_ht]) if col_ma_ht else "",
            "ten_mat_hang_hoach_toan": _clean_str(r[col_ten_ht]) if col_ten_ht else "",
            "don_vi_tinh": _clean_str(r[col_dvt]) if col_dvt else "",
            "trang_thai": (_clean_str(r[col_tt_hang]) if col_tt_hang else "") or "Khác",
            "so_luong_ton_don_vi": qty_dv,
            "so_luong_ton_nv_don_vi": qty_nv_dv,
            "tong_ton": qty_tong,
        })

    if not rows_to_insert:
        raise ValueError("Không đọc được dòng dữ liệu hợp lệ nào trong file Tồn Kho Đơn Vị.")

    # Deactivate old active logs for don_vi
    db.query(TonKhoImportLog).filter(TonKhoImportLog.file_type == "don_vi", TonKhoImportLog.is_active == 1).update({"is_active": 0})

    if reuse_log_id:
        log = db.query(TonKhoImportLog).filter(TonKhoImportLog.id == reuse_log_id).first()
        if log:
            log.is_active = 1
            log.row_count = len(rows_to_insert)
            log.total_qty = total_qty
            log.report_time_str = report_time_str
            log.imported_at = datetime.utcnow()
        else:
            reuse_log_id = None

    if not reuse_log_id:
        log = TonKhoImportLog(
            file_type="don_vi",
            file_name=original_filename,
            stored_filename=stored_filename,
            file_size_bytes=file_size_bytes,
            report_time_str=report_time_str,
            row_count=len(rows_to_insert),
            total_qty=total_qty,
            is_active=1,
            status="COMPLETED",
            imported_at=datetime.utcnow(),
        )
        db.add(log)
    db.flush()

    for item in rows_to_insert:
        item["import_id"] = log.id

    db.query(TonKhoDonVi).delete()
    db.bulk_insert_mappings(TonKhoDonVi, rows_to_insert)
    db.commit()

    try:
        from backend.services.import_retention import prune_ton_kho_logs
        prune_ton_kho_logs(db, "don_vi", max_files=5, commit=True)
    except Exception:
        pass

    return {
        "import_id": log.id,
        "file_type": "don_vi",
        "file_name": log.file_name,
        "report_time_str": report_time_str,
        "row_count": len(rows_to_insert),
        "total_qty": _fmt_qty(total_qty),
    }


def import_ton_kho_nhan_vien(
    db: Session,
    file_path: Union[str, Path],
    original_filename: str,
    stored_filename: Optional[str] = None,
    file_size_bytes: int = 0,
    reuse_log_id: Optional[int] = None,
) -> Dict[str, Any]:
    df_raw = _read_excel_raw(file_path)
    header_idx, report_time_str = _detect_header_and_report_time(df_raw)

    headers = [re.sub(r"\s+", " ", str(c).strip()) if pd.notna(c) else f"COL_{i}" for i, c in enumerate(df_raw.iloc[header_idx])]
    df = df_raw.iloc[header_idx + 1:].copy()
    df.columns = headers

    col_tt = _find_col(headers, "tt", "stt")
    col_nv = _find_col(headers, "nhân viên", "nhan vien")
    col_loai = _find_col(headers, "loại hàng", "loai hang")
    col_ma_mh = _find_col(headers, "mã mặt hàng", "ma mat hang")
    col_ten_mh = _find_col(headers, "tên mặt hàng", "ten mat hang")
    col_ma_ht = _find_col(headers, "mã mặt hàng hoạch toán", "ma mat hang hoach toan")
    col_ten_ht = _find_col(headers, "tên mặt hàng hoạch toán", "ten mat hang hoach toan")
    col_dvt = _find_col(headers, "đơn vị tính", "don vi tinh")
    col_tt_hang = _find_col(headers, "trạng thái", "trang thai")
    col_sl_thuc_te = _find_col(headers, "số lượng thực tế", "so luong thuc te")

    if not col_nv or not col_ma_mh or not col_sl_thuc_te:
        raise ValueError("File Tồn Kho Nhân Viên thiếu cột bắt buộc ('Nhân viên', 'Mã mặt hàng', hoặc 'Số lượng thực tế').")

    org_lookup = get_org_lookup(db)
    seen_nv: Dict[str, bool] = {}
    rows_to_insert: List[Dict[str, Any]] = []
    total_qty = 0.0

    for _, r in df.iterrows():
        if col_tt and not _is_valid_tt(r[col_tt]):
            continue
        ma_mh = _clean_str(r[col_ma_mh]) if col_ma_mh else ""
        if not ma_mh:
            continue

        nv_raw = _clean_str(r[col_nv])
        u_part, name_part, nv_key = _parse_nv_cell(nv_raw)
        qty = _to_float(r[col_sl_thuc_te])
        total_qty += qty

        if nv_raw and nv_raw not in seen_nv:
            seen_nv[nv_raw] = _resolve_employee_org(name_part, u_part, nv_key, org_lookup) is not None

        rows_to_insert.append({
            "nv_raw": nv_raw,
            "nv_username": u_part,
            "nv_name": name_part,
            "nv_key": nv_key,
            "loai_hang": _clean_str(r[col_loai]) if col_loai else "",
            "ma_mat_hang": ma_mh,
            "ten_mat_hang": _clean_str(r[col_ten_mh]) if col_ten_mh else "",
            "ma_mat_hang_hoach_toan": _clean_str(r[col_ma_ht]) if col_ma_ht else "",
            "ten_mat_hang_hoach_toan": _clean_str(r[col_ten_ht]) if col_ten_ht else "",
            "don_vi_tinh": _clean_str(r[col_dvt]) if col_dvt else "",
            "trang_thai": (_clean_str(r[col_tt_hang]) if col_tt_hang else "") or "Khác",
            "so_luong_thuc_te": qty,
        })

    if not rows_to_insert:
        raise ValueError("Không đọc được dòng dữ liệu hợp lệ nào trong file Tồn Kho Nhân Viên.")

    matched_nv = sum(1 for ok in seen_nv.values() if ok)
    unmatched_nv = len(seen_nv) - matched_nv

    db.query(TonKhoImportLog).filter(TonKhoImportLog.file_type == "nhan_vien", TonKhoImportLog.is_active == 1).update({"is_active": 0})

    if reuse_log_id:
        log = db.query(TonKhoImportLog).filter(TonKhoImportLog.id == reuse_log_id).first()
        if log:
            log.is_active = 1
            log.row_count = len(rows_to_insert)
            log.total_qty = total_qty
            log.report_time_str = report_time_str
            log.matched_nv_count = matched_nv
            log.unmatched_nv_count = unmatched_nv
            log.imported_at = datetime.utcnow()
        else:
            reuse_log_id = None

    if not reuse_log_id:
        log = TonKhoImportLog(
            file_type="nhan_vien",
            file_name=original_filename,
            stored_filename=stored_filename,
            file_size_bytes=file_size_bytes,
            report_time_str=report_time_str,
            row_count=len(rows_to_insert),
            total_qty=total_qty,
            matched_nv_count=matched_nv,
            unmatched_nv_count=unmatched_nv,
            is_active=1,
            status="COMPLETED",
            imported_at=datetime.utcnow(),
        )
        db.add(log)
    db.flush()

    for item in rows_to_insert:
        item["import_id"] = log.id

    db.query(TonKhoNhanVien).delete()
    db.bulk_insert_mappings(TonKhoNhanVien, rows_to_insert)
    db.commit()

    try:
        from backend.services.import_retention import prune_ton_kho_logs
        prune_ton_kho_logs(db, "nhan_vien", max_files=5, commit=True)
    except Exception:
        pass

    return {
        "import_id": log.id,
        "file_type": "nhan_vien",
        "file_name": log.file_name,
        "report_time_str": report_time_str,
        "row_count": len(rows_to_insert),
        "total_qty": _fmt_qty(total_qty),
        "matched_nv_count": matched_nv,
        "unmatched_nv_count": unmatched_nv,
    }


def reload_demo_ton_kho(db: Session) -> Dict[str, Any]:
    res = {}
    dv_path = BASE_DIR / "Demo_Ton_Kho_Don_Vi.xlsx"
    nv_path = BASE_DIR / "Demo_Ton_Kho_Nhan_Vien.xlsx"
    if dv_path.exists():
        stored, size = save_uploaded_file_bytes(dv_path.read_bytes(), dv_path.name, "don_vi")
        res["don_vi"] = import_ton_kho_don_vi(db, dv_path, dv_path.name, stored, size)
    if nv_path.exists():
        stored, size = save_uploaded_file_bytes(nv_path.read_bytes(), nv_path.name, "nhan_vien")
        res["nhan_vien"] = import_ton_kho_nhan_vien(db, nv_path, nv_path.name, stored, size)
    if not res:
        raise FileNotFoundError("Không tìm thấy file mẫu Demo_Ton_Kho_Don_Vi.xlsx / Demo_Ton_Kho_Nhan_Vien.xlsx.")
    return res


def seed_ton_kho_if_empty(db: Session) -> None:
    has_dv = db.query(TonKhoDonVi.id).first() is not None
    has_nv = db.query(TonKhoNhanVien.id).first() is not None
    if has_dv or has_nv:
        return
    try:
        dv_path = BASE_DIR / "Demo_Ton_Kho_Don_Vi.xlsx"
        nv_path = BASE_DIR / "Demo_Ton_Kho_Nhan_Vien.xlsx"
        if dv_path.exists():
            stored, size = save_uploaded_file_bytes(dv_path.read_bytes(), dv_path.name, "don_vi")
            import_ton_kho_don_vi(db, dv_path, dv_path.name, stored, size)
        if nv_path.exists():
            stored, size = save_uploaded_file_bytes(nv_path.read_bytes(), nv_path.name, "nhan_vien")
            import_ton_kho_nhan_vien(db, nv_path, nv_path.name, stored, size)
    except Exception:
        db.rollback()


def _format_log_vn(log: Optional[TonKhoImportLog]) -> Optional[Dict[str, Any]]:
    if not log:
        return None
    vn_dt = (log.imported_at + timedelta(hours=7)) if log.imported_at else None
    return {
        "id": log.id,
        "file_type": log.file_type,
        "file_name": log.file_name,
        "stored_filename": log.stored_filename,
        "file_size_bytes": log.file_size_bytes,
        "report_time_str": log.report_time_str,
        "row_count": log.row_count,
        "total_qty": _fmt_qty(log.total_qty),
        "matched_nv_count": log.matched_nv_count,
        "unmatched_nv_count": log.unmatched_nv_count,
        "is_active": log.is_active,
        "status": log.status,
        "imported_at_vn": vn_dt.strftime("%d/%m/%Y %H:%M") if vn_dt else None,
        "has_stored_file": bool(log.stored_filename and (TON_KHO_UPLOAD_DIR / log.stored_filename).exists()),
    }


def get_ton_kho_logs_and_warnings(db: Session) -> Dict[str, Any]:
    logs = db.query(TonKhoImportLog).order_by(desc(TonKhoImportLog.imported_at), desc(TonKhoImportLog.id)).limit(50).all()
    active_dv = next((l for l in logs if l.file_type == "don_vi" and l.is_active == 1), None)
    active_nv = next((l for l in logs if l.file_type == "nhan_vien" and l.is_active == 1), None)

    org_lookup = get_org_lookup(db)
    nv_distinct = db.query(
        TonKhoNhanVien.nv_raw,
        TonKhoNhanVien.nv_username,
        TonKhoNhanVien.nv_name,
        TonKhoNhanVien.nv_key,
    ).distinct().all()

    unmatched_list = []
    matched_count = 0
    for nv_raw, nv_uname, nv_name, nv_key in nv_distinct:
        if _resolve_employee_org(nv_name or "", nv_uname or "", nv_key or "", org_lookup):
            matched_count += 1
        else:
            unmatched_list.append(nv_raw or nv_name or "")

    return {
        "active_don_vi": _format_log_vn(active_dv),
        "active_nhan_vien": _format_log_vn(active_nv),
        "logs": [_format_log_vn(l) for l in logs],
        "matched_nv_count": matched_count,
        "unmatched_nv_count": len(unmatched_list),
        "unmatched_nv_names": sorted(unmatched_list),
    }


def activate_ton_kho_log(db: Session, log_id: int) -> Dict[str, Any]:
    log = db.query(TonKhoImportLog).filter(TonKhoImportLog.id == log_id).first()
    if not log:
        raise ValueError("Không tìm thấy bản ghi lịch sử file Tồn Kho.")
    if not log.stored_filename:
        raise ValueError("Bản ghi này không lưu file gốc trên máy chủ.")
    fpath = TON_KHO_UPLOAD_DIR / log.stored_filename
    if not fpath.exists():
        raise FileNotFoundError(f"File '{log.stored_filename}' không còn tồn tại trên máy chủ.")

    if log.file_type == "don_vi":
        return import_ton_kho_don_vi(db, fpath, log.file_name, log.stored_filename, log.file_size_bytes, reuse_log_id=log.id)
    return import_ton_kho_nhan_vien(db, fpath, log.file_name, log.stored_filename, log.file_size_bytes, reuse_log_id=log.id)


def delete_ton_kho_log(db: Session, log_id: int) -> Dict[str, Any]:
    log = db.query(TonKhoImportLog).filter(TonKhoImportLog.id == log_id).first()
    if not log:
        raise ValueError("Không tìm thấy bản ghi file cần xóa.")

    was_active = (log.is_active == 1)
    ftype = log.file_type
    if log.stored_filename:
        fpath = TON_KHO_UPLOAD_DIR / log.stored_filename
        if fpath.exists():
            try:
                fpath.unlink()
            except Exception:
                pass

    if was_active:
        if ftype == "don_vi":
            db.query(TonKhoDonVi).delete()
        else:
            db.query(TonKhoNhanVien).delete()

    db.delete(log)
    db.commit()
    return {"deleted_id": log_id, "file_type": ftype, "was_active": was_active}


def _status_sort_key(status_name: str) -> Tuple[int, str]:
    s = (status_name or "").strip().lower()
    if s == "hàng mới":
        return (0, s)
    if s == "hàng thu hồi":
        return (1, s)
    if "thu hồi" in s:
        return (2, s)
    if "doa" in s:
        return (3, s)
    return (4, s)


def get_ton_kho_meta(db: Session) -> Dict[str, Any]:
    logs_info = get_ton_kho_logs_and_warnings(db)
    org_lookup = get_org_lookup(db)

    statuses = set()
    loai_hangs = set()

    for r in db.query(TonKhoDonVi.trang_thai, TonKhoDonVi.loai_hang).distinct().all():
        if r[0]:
            statuses.add(r[0])
        if r[1]:
            loai_hangs.add(r[1])
    for r in db.query(TonKhoNhanVien.trang_thai, TonKhoNhanVien.loai_hang).distinct().all():
        if r[0]:
            statuses.add(r[0])
        if r[1]:
            loai_hangs.add(r[1])

    clusters_map: Dict[int, Dict[str, Any]] = {}
    for c in org_lookup.get("clusters", []):
        clusters_map[c["id"]] = {
            "id": c["id"],
            "ma_cum": c["ma_cum"],
            "ten_cum": c["ten_cum"],
            "teams": [],
        }
    for t in org_lookup.get("teams", []):
        cid = t.get("cluster_id")
        if cid in clusters_map:
            clusters_map[cid]["teams"].append({
                "id": t["id"],
                "ma_doi": t["ma_doi"],
                "ten_doi": t["ten_doi"],
            })

    return {
        "active_don_vi": logs_info["active_don_vi"],
        "active_nhan_vien": logs_info["active_nhan_vien"],
        "matched_nv_count": logs_info["matched_nv_count"],
        "unmatched_nv_count": logs_info["unmatched_nv_count"],
        "statuses": sorted(statuses, key=_status_sort_key),
        "loai_hangs": sorted(loai_hangs),
        "clusters": list(clusters_map.values()),
    }


def get_ton_kho_items(
    db: Session,
    status: Optional[str] = "Hàng mới",
    loai_hang: Optional[str] = None,
    cluster_id: Optional[Union[int, str]] = None,
    team_id: Optional[Union[int, str]] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Trả về danh sách mặt hàng gộp chung theo Mã mặt hàng.
    - status: mặc định 'Hàng mới'; truyền 'ALL' hoặc '' để lấy tất cả trạng thái.
    - Hỗ trợ lọc theo Cụm / Đội (nếu chọn Cụm/Đội thì chỉ giữ mặt hàng có NV thuộc Cụm/Đội đó còn tồn và trả về qty_filtered).
    """
    org_lookup = get_org_lookup(db)

    status_filter = (status or "").strip()
    filter_all_statuses = (status_filter == "" or status_filter.upper() == "ALL")

    cid_filter = None
    is_other_cluster = False
    if cluster_id is not None and str(cluster_id).strip() != "":
        if str(cluster_id) == "other":
            is_other_cluster = True
        elif str(cluster_id).isdigit():
            cid_filter = int(cluster_id)

    tid_filter = None
    is_other_team = False
    if team_id is not None and str(team_id).strip() != "":
        if str(team_id) == "other":
            is_other_team = True
        elif str(team_id).isdigit():
            tid_filter = int(team_id)

    has_org_filter = (cid_filter is not None or is_other_cluster or tid_filter is not None or is_other_team)

    # 1. Load Don Vi rows
    dv_rows = db.query(TonKhoDonVi).all()
    nv_rows = db.query(TonKhoNhanVien).all()

    # Map ma_mat_hang -> item aggregate
    items_map: Dict[str, Dict[str, Any]] = {}

    def _ensure_item(ma_mh: str, loai: str, ten: str, ma_ht: str, ten_ht: str, dvt: str) -> Dict[str, Any]:
        if ma_mh not in items_map:
            items_map[ma_mh] = {
                "ma_mat_hang": ma_mh,
                "loai_hang": loai or "",
                "ten_mat_hang": ten or "",
                "ma_mat_hang_hoach_toan": ma_ht or "",
                "ten_mat_hang_hoach_toan": ten_ht or "",
                "don_vi_tinh": dvt or "",
                "by_status": {},  # trang_thai -> { qty_kho_dv, qty_nv_dv, qty_tong_ton, qty_nv_thuc_te, qty_org_filtered }
                "all_statuses": set(),
            }
        else:
            cur = items_map[ma_mh]
            if not cur["ten_mat_hang"] and ten:
                cur["ten_mat_hang"] = ten
            if not cur["ma_mat_hang_hoach_toan"] and ma_ht:
                cur["ma_mat_hang_hoach_toan"] = ma_ht
            if not cur["ten_mat_hang_hoach_toan"] and ten_ht:
                cur["ten_mat_hang_hoach_toan"] = ten_ht
            if not cur["don_vi_tinh"] and dvt:
                cur["don_vi_tinh"] = dvt
            if not cur["loai_hang"] and loai:
                cur["loai_hang"] = loai
        return items_map[ma_mh]

    def _ensure_status_bucket(item_obj: Dict[str, Any], tt: str) -> Dict[str, Any]:
        item_obj["all_statuses"].add(tt)
        if tt not in item_obj["by_status"]:
            item_obj["by_status"][tt] = {
                "trang_thai": tt,
                "qty_kho_dv": 0.0,
                "qty_nv_dv": 0.0,
                "qty_tong_ton": 0.0,
                "qty_nv_thuc_te": 0.0,
                "qty_org_filtered": 0.0,
                "in_dv_file": False,
                "nv_count": 0,
                "_nv_names": set(),
            }
        return item_obj["by_status"][tt]

    for r in dv_rows:
        item = _ensure_item(r.ma_mat_hang, r.loai_hang, r.ten_mat_hang, r.ma_mat_hang_hoach_toan, r.ten_mat_hang_hoach_toan, r.don_vi_tinh)
        b = _ensure_status_bucket(item, r.trang_thai)
        b["qty_kho_dv"] += r.so_luong_ton_don_vi or 0.0
        b["qty_nv_dv"] += r.so_luong_ton_nv_don_vi or 0.0
        b["qty_tong_ton"] += r.tong_ton or 0.0
        b["in_dv_file"] = True

    for r in nv_rows:
        item = _ensure_item(r.ma_mat_hang, r.loai_hang, r.ten_mat_hang, r.ma_mat_hang_hoach_toan, r.ten_mat_hang_hoach_toan, r.don_vi_tinh)
        b = _ensure_status_bucket(item, r.trang_thai)
        qty = r.so_luong_thuc_te or 0.0
        b["qty_nv_thuc_te"] += qty
        if qty > 0:
            b["_nv_names"].add(r.nv_raw or r.nv_name or "")

        if has_org_filter:
            u_info = _resolve_employee_org(r.nv_name or "", r.nv_username or "", r.nv_key or "", org_lookup)
            match_org = True
            if is_other_cluster:
                match_org = (u_info is None or u_info.get("cluster_id") is None)
            elif cid_filter is not None:
                match_org = (u_info is not None and u_info.get("cluster_id") == cid_filter)

            if match_org:
                if is_other_team:
                    match_org = (u_info is None or u_info.get("team_id") is None)
                elif tid_filter is not None:
                    match_org = (u_info is not None and u_info.get("team_id") == tid_filter)

            if match_org:
                b["qty_org_filtered"] += qty

    # Build final list filtered by loai_hang, status, org, search
    tokens = []
    if search and search.strip():
        tokens = [t for t in _strip_accents(search).split(" ") if t]

    results = []
    for ma_mh, item in items_map.items():
        if loai_hang and loai_hang.strip().upper() != "ALL" and loai_hang.strip() != "":
            if item["loai_hang"] != loai_hang.strip():
                continue

        if tokens:
            searchable = _strip_accents(
                f"{item['ten_mat_hang']} {item['ma_mat_hang']} {item['ma_mat_hang_hoach_toan']} {item['ten_mat_hang_hoach_toan']}"
            )
            if not all(tok in searchable for tok in tokens):
                continue

        # Select status buckets matching filter
        matched_buckets = []
        for tt, b in item["by_status"].items():
            if not filter_all_statuses and tt.lower() != status_filter.lower():
                continue
            matched_buckets.append(b)

        if not matched_buckets:
            continue

        sum_kho_dv = sum(b["qty_kho_dv"] for b in matched_buckets)
        # If item status row only exists in NV file (not in DV file), use NV sum for tong_ton & nv_dv
        sum_nv_dv = sum(b["qty_nv_dv"] if b["in_dv_file"] else b["qty_nv_thuc_te"] for b in matched_buckets)
        sum_tong_ton = sum(b["qty_tong_ton"] if b["in_dv_file"] else b["qty_nv_thuc_te"] for b in matched_buckets)
        sum_org_filtered = sum(b["qty_org_filtered"] for b in matched_buckets)

        nv_holder_set = set()
        for b in matched_buckets:
            nv_holder_set.update(b["_nv_names"])

        if has_org_filter and sum_org_filtered <= 0:
            continue

        status_breakdown = []
        for b in sorted(item["by_status"].values(), key=lambda x: _status_sort_key(x["trang_thai"])):
            nv_q = b["qty_nv_dv"] if b["in_dv_file"] else b["qty_nv_thuc_te"]
            tot_q = b["qty_tong_ton"] if b["in_dv_file"] else b["qty_nv_thuc_te"]
            status_breakdown.append({
                "trang_thai": b["trang_thai"],
                "qty_kho_dv": _fmt_qty(b["qty_kho_dv"]),
                "qty_nv_dv": _fmt_qty(nv_q),
                "qty_tong_ton": _fmt_qty(tot_q),
                "qty_org_filtered": _fmt_qty(b["qty_org_filtered"]) if has_org_filter else None,
            })

        results.append({
            "ma_mat_hang": item["ma_mat_hang"],
            "loai_hang": item["loai_hang"],
            "ten_mat_hang": item["ten_mat_hang"],
            "ma_mat_hang_hoach_toan": item["ma_mat_hang_hoach_toan"],
            "ten_mat_hang_hoach_toan": item["ten_mat_hang_hoach_toan"],
            "don_vi_tinh": item["don_vi_tinh"],
            "qty_kho_dv": _fmt_qty(sum_kho_dv),
            "qty_nv_dv": _fmt_qty(sum_nv_dv),
            "qty_tong_ton": _fmt_qty(sum_tong_ton),
            "qty_org_filtered": _fmt_qty(sum_org_filtered) if has_org_filter else None,
            "nv_holder_count": len(nv_holder_set),
            "matched_statuses": [s["trang_thai"] for s in status_breakdown],
            "all_statuses": sorted(item["all_statuses"], key=_status_sort_key),
            "status_breakdown": status_breakdown,
        })

    # Sort by total stock descending (or org filtered qty descending) then name
    results.sort(
        key=lambda x: (
            -(x["qty_org_filtered"] if has_org_filter and x["qty_org_filtered"] is not None else x["qty_tong_ton"]),
            x["ten_mat_hang"].lower(),
        )
    )

    return {
        "total_items": len(results),
        "status_filter": "ALL" if filter_all_statuses else status_filter,
        "has_org_filter": has_org_filter,
        "items": results,
    }


def get_ton_kho_item_detail(db: Session, ma_mat_hang: str) -> Dict[str, Any]:
    """
    Chi tiết đầy đủ 1 mã mặt hàng:
    - Tách theo từng Trạng thái (Hàng mới, Hàng thu hồi, ...) + bản tổng hợp 'Tất cả trạng thái'
    - Trong mỗi trạng thái:
      + Số liệu Đơn vị (Kho ĐV, NV của ĐV, Tổng tồn)
      + Phân bổ theo từng Cụm -> Đội
      + Danh sách từng Nhân viên đang giữ hàng (kèm Cụm, Đội, Số lượng thực tế)
    """
    code = (ma_mat_hang or "").strip()
    if not code:
        raise ValueError("Thiếu Mã mặt hàng.")

    dv_rows = db.query(TonKhoDonVi).filter(TonKhoDonVi.ma_mat_hang == code).all()
    nv_rows = db.query(TonKhoNhanVien).filter(TonKhoNhanVien.ma_mat_hang == code).all()

    if not dv_rows and not nv_rows:
        raise ValueError(f"Không tìm thấy dữ liệu tồn kho cho mã mặt hàng '{code}'.")

    org_lookup = get_org_lookup(db)
    item_meta = {
        "ma_mat_hang": code,
        "loai_hang": "",
        "ten_mat_hang": "",
        "ma_mat_hang_hoach_toan": "",
        "ten_mat_hang_hoach_toan": "",
        "don_vi_tinh": "",
    }
    for src in list(dv_rows) + list(nv_rows):
        if not item_meta["loai_hang"] and src.loai_hang:
            item_meta["loai_hang"] = src.loai_hang
        if not item_meta["ten_mat_hang"] and src.ten_mat_hang:
            item_meta["ten_mat_hang"] = src.ten_mat_hang
        if not item_meta["ma_mat_hang_hoach_toan"] and src.ma_mat_hang_hoach_toan:
            item_meta["ma_mat_hang_hoach_toan"] = src.ma_mat_hang_hoach_toan
        if not item_meta["ten_mat_hang_hoach_toan"] and src.ten_mat_hang_hoach_toan:
            item_meta["ten_mat_hang_hoach_toan"] = src.ten_mat_hang_hoach_toan
        if not item_meta["don_vi_tinh"] and src.don_vi_tinh:
            item_meta["don_vi_tinh"] = src.don_vi_tinh

    statuses = sorted(
        set([r.trang_thai for r in dv_rows] + [r.trang_thai for r in nv_rows]),
        key=_status_sort_key,
    )

    def _build_status_section(tt_name: str, sub_dv: List[TonKhoDonVi], sub_nv: List[TonKhoNhanVien]) -> Dict[str, Any]:
        in_dv_file = len(sub_dv) > 0
        qty_kho_dv = sum(r.so_luong_ton_don_vi or 0.0 for r in sub_dv)
        qty_nv_dv = sum(r.so_luong_ton_nv_don_vi or 0.0 for r in sub_dv)
        qty_tong_ton = sum(r.tong_ton or 0.0 for r in sub_dv)

        cluster_agg: Dict[str, Dict[str, Any]] = {}
        emp_list: List[Dict[str, Any]] = []
        nv_total = 0.0

        for r in sub_nv:
            qty = r.so_luong_thuc_te or 0.0
            nv_total += qty
            u_info = _resolve_employee_org(r.nv_name or "", r.nv_username or "", r.nv_key or "", org_lookup)

            if u_info:
                cid = u_info.get("cluster_id")
                c_key = f"c_{cid}"
                ten_cum = u_info.get("ten_cum") or "Chưa phân cụm"
                ma_cum = u_info.get("ma_cum") or ""
                tid = u_info.get("team_id")
                t_key = f"t_{tid}"
                ten_doi = u_info.get("ten_doi") or "Chưa phân đội"
                ma_doi = u_info.get("ma_doi") or ""
                ho_ten = u_info.get("ho_ten") or r.nv_name
                is_leader = bool(u_info.get("is_leader"))
                matched = True
            else:
                cid = None
                c_key = "c_other"
                ten_cum = "Ngoài danh sách CĐBR"
                ma_cum = "OTHER"
                tid = None
                t_key = "t_other"
                ten_doi = "Ngoài danh sách"
                ma_doi = "OTHER"
                ho_ten = r.nv_name or r.nv_raw
                is_leader = False
                matched = False

            if c_key not in cluster_agg:
                cluster_agg[c_key] = {
                    "cluster_id": cid if cid is not None else "other",
                    "ten_cum": ten_cum,
                    "ma_cum": ma_cum,
                    "is_other": not matched,
                    "total_qty": 0.0,
                    "nv_count": 0,
                    "_teams": {},
                }
            c_obj = cluster_agg[c_key]
            c_obj["total_qty"] += qty
            c_obj["nv_count"] += 1

            if t_key not in c_obj["_teams"]:
                c_obj["_teams"][t_key] = {
                    "team_id": tid if tid is not None else "other",
                    "ten_doi": ten_doi,
                    "ma_doi": ma_doi,
                    "total_qty": 0.0,
                    "nv_count": 0,
                }
            t_obj = c_obj["_teams"][t_key]
            t_obj["total_qty"] += qty
            t_obj["nv_count"] += 1

            emp_list.append({
                "id": r.id,
                "nv_raw": r.nv_raw,
                "nv_username": r.nv_username,
                "nv_name": ho_ten,
                "trang_thai": r.trang_thai,
                "so_luong_thuc_te": _fmt_qty(qty),
                "cluster_id": cid if cid is not None else "other",
                "ten_cum": ten_cum,
                "ma_cum": ma_cum,
                "team_id": tid if tid is not None else "other",
                "ten_doi": ten_doi,
                "ma_doi": ma_doi,
                "is_leader": is_leader,
                "matched": matched,
            })

        by_cluster = []
        for c_obj in cluster_agg.values():
            teams_list = sorted(
                [
                    {
                        **t,
                        "total_qty": _fmt_qty(t["total_qty"]),
                    }
                    for t in c_obj["_teams"].values()
                ],
                key=lambda x: (-x["total_qty"], x["ten_doi"]),
            )
            by_cluster.append({
                "cluster_id": c_obj["cluster_id"],
                "ten_cum": c_obj["ten_cum"],
                "ma_cum": c_obj["ma_cum"],
                "is_other": c_obj["is_other"],
                "total_qty": _fmt_qty(c_obj["total_qty"]),
                "nv_count": c_obj["nv_count"],
                "teams": teams_list,
            })
        by_cluster.sort(key=lambda x: (x["is_other"], -x["total_qty"], x["ten_cum"]))

        emp_list.sort(key=lambda x: (-x["so_luong_thuc_te"], x["ten_cum"], x["ten_doi"], x["nv_name"]))

        if not in_dv_file:
            qty_nv_dv = nv_total
            qty_tong_ton = nv_total

        return {
            "trang_thai": tt_name,
            "don_vi_summary": {
                "qty_kho_dv": _fmt_qty(qty_kho_dv),
                "qty_nv_dv": _fmt_qty(qty_nv_dv),
                "qty_tong_ton": _fmt_qty(qty_tong_ton),
                "nv_file_total": _fmt_qty(nv_total),
                "in_dv_file": in_dv_file,
            },
            "by_cluster": by_cluster,
            "employees": emp_list,
        }

    by_status = [
        _build_status_section(
            tt,
            [r for r in dv_rows if r.trang_thai == tt],
            [r for r in nv_rows if r.trang_thai == tt],
        )
        for tt in statuses
    ]

    all_combined = _build_status_section("Tất cả", dv_rows, nv_rows)

    return {
        "item": item_meta,
        "statuses": statuses,
        "all_combined": all_combined,
        "by_status": by_status,
    }


def export_ton_kho_detail_xlsx(db: Session, ma_mat_hang: str, trang_thai: Optional[str] = None) -> bytes:
    detail = get_ton_kho_item_detail(db, ma_mat_hang)
    item = detail["item"]

    if trang_thai and trang_thai.upper() != "ALL":
        sec = next((s for s in detail["by_status"] if s["trang_thai"].lower() == trang_thai.strip().lower()), None)
        if not sec:
            sec = detail["all_combined"]
    else:
        sec = detail["all_combined"]

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "ChiTietTonKho"

    ws.append(["Mã mặt hàng", item["ma_mat_hang"], "Tên mặt hàng", item["ten_mat_hang"]])
    ws.append(["Mã hoạch toán", item["ma_mat_hang_hoach_toan"], "Tên hoạch toán", item["ten_mat_hang_hoach_toan"]])
    ws.append(["Loại hàng", item["loai_hang"], "ĐVT", item["don_vi_tinh"], "Trạng thái lọc", sec["trang_thai"]])
    dv = sec["don_vi_summary"]
    ws.append(["Kho Đơn vị", dv["qty_kho_dv"], "NV Đơn vị", dv["qty_nv_dv"], "Tổng tồn ĐV", dv["qty_tong_ton"]])
    ws.append([])
    ws.append(["STT", "Cụm", "Đội", "Họ và tên", "Tài khoản / Chuỗi gốc", "Trạng thái", "Số lượng thực tế", "Đơn vị tính"])

    for idx, emp in enumerate(sec["employees"], 1):
        ws.append([
            idx,
            emp["ten_cum"],
            emp["ten_doi"],
            emp["nv_name"],
            emp["nv_raw"],
            emp["trang_thai"],
            emp["so_luong_thuc_te"],
            item["don_vi_tinh"],
        ])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf.getvalue()
