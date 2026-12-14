"""
Tự động giới hạn số lượng file lưu trữ cho mỗi mục upload (mặc định tối đa 5 file).
Khi nạp file mới vượt quá giới hạn, các bản ghi cũ nhất (nằm cuối danh sách) cùng file vật lý sẽ tự động bị xóa.
"""
import logging
import os
import shutil
from datetime import datetime
from pathlib import Path
from typing import Optional
from uuid import uuid4

from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.config import UPLOAD_DIR
from backend.models.import_log import ImportLog
from backend.models.ton_kho import TonKhoImportLog

logger = logging.getLogger(__name__)

MAX_FILES_PER_SECTION = 5
TON_KHO_UPLOAD_DIR = UPLOAD_DIR / "ton_kho"


def clone_file_for_sync(src_path: Path, prefix: str = "sync") -> tuple[str, Path]:
    """
    Tạo một bản sao độc lập (ưu tiên hardlink để tiết kiệm dung lượng và xóa độc lập,
    fallback sang copy2 nếu khác filesystem) cho tiến trình đồng bộ chéo domain.
    """
    ext = src_path.suffix.lower() or ".xlsx"
    ts = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    dst_name = f"{ts}_{prefix}_{uuid4().hex[:8]}{ext}"
    dst_path = UPLOAD_DIR / dst_name
    try:
        os.link(src_path, dst_path)
    except Exception:
        shutil.copy2(src_path, dst_path)
    return dst_name, dst_path


def _unlink_if_exists(path: Path) -> None:
    if path.exists() and path.is_file():
        try:
            path.unlink()
        except Exception as exc:
            logger.warning(f"Không thể xóa file cũ {path}: {exc}")


def prune_import_logs(
    db: Session,
    domain: str,
    max_files: int = MAX_FILES_PER_SECTION,
    commit: bool = True,
) -> int:
    """
    Giữ lại tối đa `max_files` bản ghi ImportLog mới nhất cho một `domain` ('main' | 'codinh' | 'qlctkt').
    Luôn bảo vệ bản ghi đang kích hoạt (is_active == 1) và các job đang chạy (UPLOADING/PENDING/PROCESSING).
    """
    if max_files < 1:
        return 0

    query = db.query(ImportLog)
    if domain == "main":
        query = query.filter(or_(ImportLog.domain == "main", ImportLog.domain.is_(None)))
    else:
        query = query.filter(ImportLog.domain == domain)

    logs = query.all()
    if len(logs) <= max_files:
        return 0

    # Ưu tiên giữ: file đang dùng (is_active=1) -> COMPLETED -> thời điểm nạp mới nhất -> id lớn nhất
    logs_sorted = sorted(
        logs,
        key=lambda log: (
            1 if log.is_active == 1 else 0,
            1 if log.status == "COMPLETED" else 0,
            log.imported_at.timestamp() if log.imported_at else 0.0,
            log.id or 0,
        ),
        reverse=True,
    )

    kept = []
    candidates_to_delete = []
    for idx, log in enumerate(logs_sorted):
        if idx < max_files or log.is_active == 1 or log.status in ("UPLOADING", "PENDING", "PROCESSING"):
            kept.append(log)
        else:
            candidates_to_delete.append(log)

    if not candidates_to_delete:
        return 0

    # Không xóa file vật lý nếu vẫn còn bản ghi khác tham chiếu tới cùng stored_filename
    delete_ids = {l.id for l in candidates_to_delete}
    still_referenced = {
        row[0]
        for row in db.query(ImportLog.stored_filename)
        .filter(ImportLog.stored_filename.isnot(None), ~ImportLog.id.in_(delete_ids))
        .all()
        if row[0]
    }

    deleted_count = 0
    for old_log in candidates_to_delete:
        _unlink_if_exists(UPLOAD_DIR / f"session_{old_log.id}.meta")
        _unlink_if_exists(UPLOAD_DIR / f"session_codinh_{old_log.id}.meta")

        if old_log.stored_filename and old_log.stored_filename not in still_referenced:
            fpath = UPLOAD_DIR / old_log.stored_filename
            for p in (
                fpath,
                Path(f"{fpath}.parts"),
                Path(f"{fpath}.progress"),
                Path(f"{fpath}.progress.tmp"),
            ):
                _unlink_if_exists(p)

        db.delete(old_log)
        deleted_count += 1

    if deleted_count > 0:
        if commit:
            db.commit()
        else:
            db.flush()

    return deleted_count


def prune_ton_kho_logs(
    db: Session,
    file_type: str,
    max_files: int = MAX_FILES_PER_SECTION,
    commit: bool = True,
) -> int:
    """
    Giữ lại tối đa `max_files` bản ghi TonKhoImportLog mới nhất cho từng `file_type` ('don_vi' | 'nhan_vien').
    """
    if max_files < 1:
        return 0

    logs = db.query(TonKhoImportLog).filter(TonKhoImportLog.file_type == file_type).all()
    if len(logs) <= max_files:
        return 0

    logs_sorted = sorted(
        logs,
        key=lambda log: (
            1 if log.is_active == 1 else 0,
            1 if log.status == "COMPLETED" else 0,
            log.imported_at.timestamp() if log.imported_at else 0.0,
            log.id or 0,
        ),
        reverse=True,
    )

    kept = []
    candidates_to_delete = []
    for idx, log in enumerate(logs_sorted):
        if idx < max_files or log.is_active == 1:
            kept.append(log)
        else:
            candidates_to_delete.append(log)

    if not candidates_to_delete:
        return 0

    delete_ids = {l.id for l in candidates_to_delete}
    still_referenced = {
        row[0]
        for row in db.query(TonKhoImportLog.stored_filename)
        .filter(TonKhoImportLog.stored_filename.isnot(None), ~TonKhoImportLog.id.in_(delete_ids))
        .all()
        if row[0]
    }

    deleted_count = 0
    for old_log in candidates_to_delete:
        if old_log.stored_filename and old_log.stored_filename not in still_referenced:
            _unlink_if_exists(TON_KHO_UPLOAD_DIR / old_log.stored_filename)
        db.delete(old_log)
        deleted_count += 1

    if deleted_count > 0:
        if commit:
            db.commit()
        else:
            db.flush()

    return deleted_count


def prune_all_upload_histories(db: Session, max_files: int = MAX_FILES_PER_SECTION) -> dict:
    """Dọn dẹp toàn bộ các mục upload để mỗi mục giữ tối đa `max_files` file."""
    return {
        "main": prune_import_logs(db, "main", max_files=max_files, commit=True),
        "codinh": prune_import_logs(db, "codinh", max_files=max_files, commit=True),
        "qlctkt": prune_import_logs(db, "qlctkt", max_files=max_files, commit=True),
        "ton_kho_don_vi": prune_ton_kho_logs(db, "don_vi", max_files=max_files, commit=True),
        "ton_kho_nhan_vien": prune_ton_kho_logs(db, "nhan_vien", max_files=max_files, commit=True),
    }
