import os
import sys
import math
import json
import time
import logging
import threading
import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional, List
from uuid import uuid4
import shutil
import traceback

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form, Request, status
from fastapi.responses import StreamingResponse
from starlette.requests import ClientDisconnect
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from sqlalchemy import desc

from backend.database import get_db, SessionLocal
from backend.config import UPLOAD_DIR
from backend.models.import_log import ImportLog
from backend.schemas.import_schema import ImportLogResponse
from backend.schemas.report_category_schema import (
    ReportCategoryResponse,
    ReportCategoryCreate,
    ReportCategoryUpdate,
)
from backend.services.report_category_service import (
    get_report_categories,
    create_report_category,
    update_report_category,
    delete_report_category,
)
from backend.services.codinh_service import (
    run_codinh_import_job,
    import_codinh_wos_from_excel,
    process_codinh_wos_import,
    import_cabinets_from_excel,
    get_codinh_stats,
    get_codinh_meta_options,
    seed_default_codinh_if_needed,
    get_codinh_drilldown_tasks,
    get_codinh_import_logs,
    activate_codinh_import,
    delete_codinh_import,
    clear_codinh_stats_cache,
    list_reports,
    get_reports_summary_cards,
    get_org_tree,
    export_org_to_excel,
    seed_org_from_excel,
    get_unmatched_usernames,
    set_team_leader,
    bump_org_version,
    import_qlctkt_from_excel,
    get_unmatched_qlctkt_names,
    ensure_org_columns_and_backfill,
    normalize_key,
)
from backend.services.codinh.dieuhanh import get_dieuhanh_team_data
from backend.models.codinh_org import CodinhCluster, CodinhTeam, CodinhEmployee
from backend.models.task_qlctkt import TaskQlctkt
from pydantic import BaseModel


class ClusterCreateUpdate(BaseModel):
    ma_cum: str
    ten_cum: str
    sort_order: Optional[int] = 0
    is_active: Optional[bool] = True


class TeamCreateUpdate(BaseModel):
    cluster_id: int
    ma_doi: str
    ten_doi: str
    sort_order: Optional[int] = 0
    is_active: Optional[bool] = True


class EmployeeCreateUpdate(BaseModel):
    team_id: int
    username: str
    ho_ten: str
    la_doi_truong: Optional[bool] = False
    sort_order: Optional[int] = 0
    is_active: Optional[bool] = True


class SetLeaderRequest(BaseModel):
    employee_id: int


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/codinh", tags=["Cố Định Băng Rộng"])

# 1MB chunk size for high network resilience
UPLOAD_CHUNK_SIZE = 1 * 1024 * 1024

_executor: Optional[ProcessPoolExecutor] = None
_executor_lock = threading.Lock()
_codinh_parts_lock = threading.Lock()


def get_executor() -> ProcessPoolExecutor:
    """Lazy initialization of single-worker ProcessPoolExecutor with spawn context."""
    global _executor
    with _executor_lock:
        if _executor is None:
            ctx = multiprocessing.get_context("spawn")
            kwargs = {"max_workers": 1, "mp_context": ctx}
            if sys.version_info >= (3, 11):
                kwargs["max_tasks_per_child"] = 1
            _executor = ProcessPoolExecutor(**kwargs)
        return _executor


def submit_codinh_import_job(import_id: int, file_path: str, on_finished=None, on_failed=None):
    """Submit CĐBR import job to ProcessPoolExecutor with recovery and status update callback."""
    global _executor
    for attempt in range(2):
        try:
            executor = get_executor()
            future = executor.submit(run_codinh_import_job, import_id, file_path)

            def on_done(fut):
                try:
                    fut.result()
                    clear_codinh_stats_cache()
                    if on_finished:
                        try:
                            db_chk = SessionLocal()
                            try:
                                clog = db_chk.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
                                ok = (clog is not None and clog.status == "COMPLETED")
                                err_msg = clog.error_message if clog else "Lỗi nạp dữ liệu CĐBR"
                            finally:
                                db_chk.close()
                            if ok:
                                on_finished()
                            elif on_failed:
                                on_failed(err_msg or "Tiến trình CĐBR không hoàn tất.")
                        except Exception as cb_err:
                            logger.error(f"Lỗi khi chạy sync callback sau import CĐBR #{import_id}: {cb_err}")
                except Exception as exc:
                    try:
                        db = SessionLocal()
                        try:
                            log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
                            if log and log.status in ("PENDING", "PROCESSING"):
                                log.status = "FAILED"
                                log.error_message = f"Lỗi tiến trình xử lý import CĐBR: {str(exc)}"
                                db.commit()
                        finally:
                            db.close()
                    except Exception:
                        pass
                    if on_failed:
                        try:
                            on_failed(f"Tiến trình CĐBR bị lỗi: {str(exc)}")
                        except Exception:
                            pass

            future.add_done_callback(on_done)
            return future
        except BrokenProcessPool:
            with _executor_lock:
                if _executor:
                    try:
                        _executor.shutdown(wait=False, cancel_futures=True)
                    except Exception:
                        pass
                _executor = None
            if attempt == 1:
                raise


def _sanitize_and_validate_filename(original_name: str) -> tuple[str, str, str]:
    """
    Sanitize filename against path traversal, validate extension, and generate safe stored filename.
    Returns: (clean_original_name, safe_stored_filename, ext)
    """
    clean_name = original_name.replace("\\", "/").split("/")[-1].strip()
    if len(clean_name) > 200:
        clean_name = clean_name[:200]

    ext = Path(clean_name).suffix.lower()
    if ext not in (".xlsx", ".xls", ".csv"):
        raise HTTPException(
            status_code=400,
            detail="Định dạng file không hỗ trợ. Vui lòng tải lên file .xlsx, .xls hoặc .csv"
        )

    timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    safe_stored = f"codinh_{timestamp}_{uuid4().hex[:10]}{ext}"
    return clean_name, safe_stored, ext


def _read_parts_file(parts_path: Path) -> set[int]:
    """Read recorded chunk indices from .parts file."""
    if not parts_path.exists():
        return set()
    try:
        content = parts_path.read_text(encoding="utf-8").strip()
        if not content:
            return set()
        return {int(line.strip()) for line in content.splitlines() if line.strip().isdigit()}
    except Exception:
        return set()


def _pwrite_block(file_path: Path, offset: int, data: bytes):
    """Write data to specific byte offset supporting both Linux (pwrite) and Windows (seek)."""
    if hasattr(os, "pwrite"):
        fd = os.open(str(file_path), os.O_WRONLY)
        try:
            total_written = 0
            while total_written < len(data):
                written = os.pwrite(fd, data[total_written:], offset + total_written)
                if written == 0:
                    break
                total_written += written
        finally:
            os.close(fd)
    else:
        with open(file_path, "r+b") as f:
            f.seek(offset)
            f.write(data)




@router.get("/categories", response_model=List[ReportCategoryResponse])
def list_codinh_categories(
    month: Optional[str] = Query(None),
    include_summary: bool = Query(True),
    db: Session = Depends(get_db)
):
    """Lấy danh sách tất cả các bảng báo cáo thuộc phân hệ Cố Định Băng Rộng (domain='codinh')."""
    seed_default_codinh_if_needed(db)
    return get_report_categories(db, target_month=month, include_summary=include_summary, domain="codinh")


@router.post("/categories", response_model=ReportCategoryResponse, status_code=status.HTTP_201_CREATED)
def create_codinh_category(payload: ReportCategoryCreate, db: Session = Depends(get_db)):
    """Tạo bảng báo cáo mới cho Cố Định Băng Rộng (theo đầu việc hoặc theo hệ thống)."""
    try:
        # Enforce domain = 'codinh'
        payload.domain = "codinh"
        cat = create_report_category(db, payload)
        clear_codinh_stats_cache()
        return cat
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/categories/{cat_id}", response_model=ReportCategoryResponse)
def edit_codinh_category(cat_id: int, payload: ReportCategoryUpdate, db: Session = Depends(get_db)):
    """Cập nhật thông tin bảng báo cáo Cố Định Băng Rộng."""
    try:
        payload.domain = "codinh"
        cat = update_report_category(db, cat_id, payload)
        if not cat:
            raise HTTPException(status_code=404, detail="Không tìm thấy bảng báo cáo")
        clear_codinh_stats_cache()
        return cat
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/categories/{cat_id}")
def remove_codinh_category(cat_id: int, db: Session = Depends(get_db)):
    """Xóa bảng báo cáo Cố Định Băng Rộng."""
    try:
        ok = delete_report_category(db, cat_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Không tìm thấy hoặc không thể xóa")
        clear_codinh_stats_cache()
        return {"status": "success", "message": "Đã xóa bảng báo cáo thành công"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


def cleanup_stale_codinh_upload_sessions(db: Optional[Session] = None):
    """
    Xóa các phiên UPLOADING CĐBR quá 24 giờ (file data, .parts, .meta)
    và đánh dấu ImportLog tương ứng là FAILED với thông báo 'Phiên upload bị bỏ dở'.
    """
    now = datetime.utcnow()
    cutoff = now - timedelta(hours=24)
    should_close_db = False
    if db is None:
        db = SessionLocal()
        should_close_db = True

    try:
        for meta_file in UPLOAD_DIR.glob("session_codinh_*.meta"):
            try:
                mtime = datetime.utcfromtimestamp(meta_file.stat().st_mtime)
                meta_data = {}
                try:
                    meta_data = json.loads(meta_file.read_text(encoding="utf-8"))
                except Exception:
                    pass

                created_at_str = meta_data.get("created_at")
                created_at = None
                if created_at_str:
                    try:
                        created_at = datetime.fromisoformat(created_at_str)
                    except Exception:
                        pass
                session_time = created_at or mtime

                if session_time < cutoff:
                    import_id = meta_data.get("import_id")
                    stored_filename = meta_data.get("stored_filename")

                    if stored_filename:
                        data_file = UPLOAD_DIR / stored_filename
                        parts_file = UPLOAD_DIR / f"{stored_filename}.parts"
                        if data_file.exists():
                            try:
                                data_file.unlink()
                            except Exception:
                                pass
                        if parts_file.exists():
                            try:
                                parts_file.unlink()
                            except Exception:
                                pass

                    try:
                        meta_file.unlink()
                    except Exception:
                        pass

                    if import_id:
                        log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
                        if log and log.status == "UPLOADING":
                            log.status = "FAILED"
                            log.error_message = "Phiên upload bị bỏ dở (quá 24 giờ)"
                            db.commit()
            except Exception as e:
                logger.warning(f"Lỗi dọn dẹp meta file CĐBR {meta_file}: {e}")

        stale_logs = db.query(ImportLog).filter(
            ImportLog.status == "UPLOADING",
            ImportLog.domain == "codinh",
            ImportLog.imported_at < cutoff
        ).all()
        for slog in stale_logs:
            slog.status = "FAILED"
            slog.error_message = "Phiên upload bị bỏ dở (quá 24 giờ)"
            if slog.stored_filename:
                fpath = UPLOAD_DIR / slog.stored_filename
                ppath = UPLOAD_DIR / f"{slog.stored_filename}.parts"
                mpath = UPLOAD_DIR / f"session_codinh_{slog.id}.meta"
                for p in (fpath, ppath, mpath):
                    if p.exists():
                        try:
                            p.unlink()
                        except Exception:
                            pass
        if stale_logs:
            db.commit()
    except Exception as e:
        logger.error(f"Lỗi dọn dẹp stale upload CĐBR: {e}")
        try:
            db.rollback()
        except Exception:
            pass
    finally:
        if should_close_db:
            db.close()


@router.post("/wos/chunked/init")
def init_codinh_chunked_upload(
    file_name: str = Form(...),
    file_size: int = Form(...),
    db: Session = Depends(get_db)
):
    """
    Khởi tạo phiên chunked upload cho file WO CĐBR với chunk 1MB.
    Tạo sẵn file trống, file .parts và file .meta cho phiên.
    Chạy trong threadpool (sync def).
    """
    if file_size <= 0:
        raise HTTPException(status_code=400, detail="Kích thước file không hợp lệ (file_size phải > 0)")

    # Lazy cleanup stale sessions
    try:
        cleanup_stale_codinh_upload_sessions(db)
    except Exception:
        pass

    clean_name, safe_filename, ext = _sanitize_and_validate_filename(file_name)
    file_path = UPLOAD_DIR / safe_filename
    parts_path = UPLOAD_DIR / f"{safe_filename}.parts"

    import_log = ImportLog(
        file_name=clean_name,
        stored_filename=safe_filename,
        file_size_bytes=file_size,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="UPLOADING",
        progress_percent=0,
        domain="codinh"
    )
    db.add(import_log)
    db.commit()
    db.refresh(import_log)

    with open(file_path, "wb") as f:
        f.truncate(file_size)
    parts_path.write_text("", encoding="utf-8")

    total_chunks = math.ceil(file_size / UPLOAD_CHUNK_SIZE)

    # Ghi file meta cho session CĐBR
    meta_path = UPLOAD_DIR / f"session_codinh_{import_log.id}.meta"
    meta_data = {
        "import_id": import_log.id,
        "stored_filename": safe_filename,
        "file_size": file_size,
        "chunk_size": UPLOAD_CHUNK_SIZE,
        "total_chunks": total_chunks,
        "status": "UPLOADING",
        "created_at": datetime.utcnow().isoformat()
    }
    with open(meta_path, "w", encoding="utf-8") as mf:
        json.dump(meta_data, mf)

    return {
        "import_id": import_log.id,
        "stored_filename": safe_filename,
        "status": "UPLOADING",
        "chunk_size": UPLOAD_CHUNK_SIZE,
        "total_chunks": total_chunks,
    }


@router.put("/wos/chunked/{import_id}/{chunk_index}")
async def upload_codinh_chunk(
    import_id: int,
    chunk_index: int,
    request: Request
):
    """
    Tải lên từng chunk binary cho file CĐBR (raw octet-stream).
    Tuyệt đối KHÔNG dùng Depends(get_db) và không chạm DB.
    Đọc meta từ session_codinh_{import_id}.meta.
    Ghi dữ liệu tại offset, thread-safe append vào .parts, bắt ClientDisconnect.
    """
    t_start = time.perf_counter()

    meta_path = UPLOAD_DIR / f"session_codinh_{import_id}.meta"
    if not meta_path.exists():
        raise HTTPException(status_code=404, detail="Upload session CĐBR không tồn tại hoặc đã kết thúc")

    try:
        meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="Không thể đọc metadata của phiên upload CĐBR")

    if meta_data.get("status") != "UPLOADING":
        raise HTTPException(status_code=400, detail="Upload session CĐBR đã kết thúc hoặc không ở trạng thái UPLOADING")

    file_size = meta_data.get("file_size", 0)
    chunk_size = meta_data.get("chunk_size", UPLOAD_CHUNK_SIZE)
    stored_filename = meta_data.get("stored_filename")
    if not stored_filename:
        raise HTTPException(status_code=500, detail="Metadata không chứa tên file lưu trữ")

    total_chunks = meta_data.get("total_chunks") or math.ceil(file_size / chunk_size)
    if chunk_index < 0 or chunk_index >= total_chunks:
        raise HTTPException(status_code=400, detail=f"Chỉ số chunk {chunk_index} vượt quá giới hạn file ({total_chunks})")

    offset = chunk_index * chunk_size
    expected_bytes = min(chunk_size, file_size - offset)
    file_path = UPLOAD_DIR / stored_filename
    parts_path = UPLOAD_DIR / f"{stored_filename}.parts"

    # Stream raw body blocks
    data_blocks = []
    total_received = 0
    try:
        async for chunk in request.stream():
            data_blocks.append(chunk)
            total_received += len(chunk)
            if total_received > expected_bytes:
                duration_ms = (time.perf_counter() - t_start) * 1000
                logger.warning(
                    f"[CodinhChunkedUpload] Oversized chunk: import_id={import_id} chunk={chunk_index} "
                    f"received={total_received} expected={expected_bytes} time={duration_ms:.1f}ms"
                )
                raise HTTPException(
                    status_code=400,
                    detail=f"Kích thước chunk {chunk_index} ({total_received} bytes) vượt quá mong đợi ({expected_bytes} bytes)"
                )
    except ClientDisconnect:
        duration_ms = (time.perf_counter() - t_start) * 1000
        logger.warning(
            f"[CodinhChunkedUpload] Client disconnected: import_id={import_id} chunk={chunk_index} "
            f"received={total_received}/{expected_bytes} bytes after {duration_ms:.1f}ms"
        )
        raise HTTPException(status_code=499, detail="Client disconnected during CĐBR chunk upload")

    if total_received != expected_bytes:
        duration_ms = (time.perf_counter() - t_start) * 1000
        logger.warning(
            f"[CodinhChunkedUpload] Size mismatch: import_id={import_id} chunk={chunk_index} "
            f"received={total_received}/{expected_bytes} bytes time={duration_ms:.1f}ms"
        )
        raise HTTPException(
            status_code=400,
            detail=f"Kích thước chunk {chunk_index} không khớp: nhận {total_received} bytes, mong đợi {expected_bytes} bytes"
        )

    # Ghi khối byte dùng pwrite / seek qua threadpool
    all_bytes = b"".join(data_blocks)
    await run_in_threadpool(_pwrite_block, file_path, offset, all_bytes)

    # Ghi nhận chunk vào .parts dưới khóa luồng thread-safe
    def _record_part():
        with _codinh_parts_lock:
            with open(parts_path, "a", encoding="utf-8") as f:
                f.write(f"{chunk_index}\n")

    await run_in_threadpool(_record_part)
    duration_ms = (time.perf_counter() - t_start) * 1000
    logger.info(
        f"[CodinhChunkedUpload] OK import_id={import_id} chunk={chunk_index}/{total_chunks} "
        f"bytes={total_received} time={duration_ms:.1f}ms"
    )

    return {
        "import_id": import_id,
        "chunk_index": chunk_index,
        "status": "ok",
        "bytes_received": total_received,
        "duration_ms": round(duration_ms, 1)
    }


@router.get("/wos/chunked/{import_id}/status")
def get_codinh_chunked_upload_status(
    import_id: int
):
    """
    Kiểm tra trạng thái phiên chunked upload CĐBR và danh sách chunk_index đã nhận.
    Đọc từ .meta và .parts, KHÔNG chạm DB nặng.
    Dùng cho client kiểm tra resume.
    """
    meta_path = UPLOAD_DIR / f"session_codinh_{import_id}.meta"
    if not meta_path.exists():
        db = SessionLocal()
        try:
            log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
            if log:
                return {
                    "import_id": import_id,
                    "received": [],
                    "received_count": 0,
                    "total_chunks": 0,
                    "chunk_size": UPLOAD_CHUNK_SIZE,
                    "status": log.status
                }
        finally:
            db.close()
        raise HTTPException(status_code=404, detail="Upload session CĐBR không tồn tại hoặc đã bị xóa")

    try:
        meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="Không thể đọc metadata của phiên upload CĐBR")

    stored_filename = meta_data.get("stored_filename", "")
    parts_path = UPLOAD_DIR / f"{stored_filename}.parts"

    received = []
    if parts_path.exists():
        try:
            with open(parts_path, "r", encoding="utf-8") as pf:
                received = sorted(list({int(line.strip()) for line in pf if line.strip().isdigit()}))
        except Exception:
            pass

    total_chunks = meta_data.get("total_chunks", 0)
    chunk_size = meta_data.get("chunk_size", UPLOAD_CHUNK_SIZE)
    status = meta_data.get("status", "UPLOADING")

    return {
        "import_id": import_id,
        "received": received,
        "received_count": len(received),
        "total_chunks": total_chunks,
        "chunk_size": chunk_size,
        "file_size": meta_data.get("file_size", 0),
        "status": status
    }


def _schedule_main_sync(db: Session, source_log: ImportLog, source_file_path: Path, filter_spm: bool = False):
    """Tạo bản ghi ImportLog bên domain='main' dùng chung file đã upload và trả về (synced_id, on_finished, on_failed)."""
    from backend.services.import_retention import clone_file_for_sync
    main_stored, main_path = clone_file_for_sync(source_file_path, prefix="main")
    main_log = ImportLog(
        file_name=source_log.file_name,
        stored_filename=main_stored,
        file_size_bytes=source_log.file_size_bytes,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="PENDING",
        progress_percent=0,
        filter_spm=1 if filter_spm else 0,
        domain="main",
    )
    db.add(main_log)
    db.commit()
    db.refresh(main_log)
    main_id = main_log.id
    main_path_str = str(main_path)

    def _on_finished():
        from backend.api.router_imports import submit_import_job
        db_s = SessionLocal()
        try:
            mlog = db_s.query(ImportLog).filter(ImportLog.id == main_id).first()
            if mlog and mlog.status == "PENDING":
                submit_import_job(main_id, main_path_str, bool(filter_spm))
        finally:
            db_s.close()

    def _on_failed(reason: str):
        db_f = SessionLocal()
        try:
            mlog = db_f.query(ImportLog).filter(ImportLog.id == main_id).first()
            if mlog and mlog.status in ("PENDING", "PROCESSING"):
                mlog.status = "FAILED"
                mlog.error_message = f"Không thể đồng bộ sang Tổng Quan (/admin): {reason}"
                db_f.commit()
        finally:
            db_f.close()

    return main_id, _on_finished, _on_failed


@router.post("/wos/chunked/{import_id}/finalize", response_model=ImportLogResponse)
def finalize_codinh_chunked_upload(
    import_id: int,
    sync_both: bool = Query(True, description="Đồng bộ nạp sang cả Tổng Quan (/admin)"),
    filter_spm: bool = Query(False, description="Lọc bỏ SPM/SPM_VTNET khi đồng bộ sang /admin"),
    db: Session = Depends(get_db)
):
    """
    Hoàn tất tải các chunk: kiểm tra tính toàn vẹn, chuyển trạng thái sang PENDING và nạp ngầm qua ProcessPoolExecutor.
    Chạy trong threadpool (sync def). Xóa .parts và .meta sau khi hoàn tất.
    """
    import_log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Upload session CĐBR không tồn tại")

    if import_log.status != "UPLOADING":
        raise HTTPException(status_code=400, detail="Upload session CĐBR không ở trạng thái UPLOADING hoặc đã finalize")

    file_path = UPLOAD_DIR / import_log.stored_filename
    parts_path = UPLOAD_DIR / f"{import_log.stored_filename}.parts"
    meta_path = UPLOAD_DIR / f"session_codinh_{import_id}.meta"

    if not file_path.exists():
        raise HTTPException(status_code=400, detail="File vật lý không tồn tại trên máy chủ")

    file_size = import_log.file_size_bytes or 0
    total_chunks = math.ceil(file_size / UPLOAD_CHUNK_SIZE)

    parts_uploaded = _read_parts_file(parts_path)
    missing = [i for i in range(total_chunks) if i not in parts_uploaded]

    if missing:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Thiếu {len(missing)} phần tải lên",
                "missing_chunks": missing
            }
        )

    actual_size = file_path.stat().st_size
    if actual_size != file_size:
        raise HTTPException(
            status_code=400,
            detail=f"Kích thước file thực tế ({actual_size} bytes) không khớp với khai báo ({file_size} bytes)"
        )

    # Clean up parts and meta file
    try:
        if parts_path.exists():
            parts_path.unlink()
    except Exception:
        pass
    try:
        if meta_path.exists():
            meta_path.unlink()
    except Exception:
        pass

    import_log.status = "PENDING"
    import_log.progress_percent = 0
    db.commit()
    db.refresh(import_log)

    on_fin, on_fail, synced_id = None, None, None
    if sync_both:
        synced_id, on_fin, on_fail = _schedule_main_sync(db, import_log, file_path, bool(filter_spm))

    submit_codinh_import_job(import_log.id, str(file_path), on_finished=on_fin, on_failed=on_fail)
    if synced_id:
        import_log.synced_import_id = synced_id
    return import_log



@router.post("/wos/upload", response_model=ImportLogResponse)
async def upload_codinh_wos_file(
    file: UploadFile = File(...),
    sync_both: int = Form(1),
    filter_spm: int = Form(0),
    db: Session = Depends(get_db)
):
    """
    Tải lên file gốc công việc (WO) riêng biệt cho Cố Định Băng Rộng (CĐBR).
    Chạy ETL ngầm qua ProcessPoolExecutor với theo dõi tiến độ.
    """
    clean_name, safe_name, ext = _sanitize_and_validate_filename(file.filename or "upload.xlsx")
    temp_path = UPLOAD_DIR / safe_name

    block_size = 1024 * 1024
    with open(temp_path, "wb") as buffer:
        while True:
            chunk = await file.read(block_size)
            if not chunk:
                break
            await run_in_threadpool(buffer.write, chunk)

    file_size = temp_path.stat().st_size if temp_path.exists() else 0

    import_log = ImportLog(
        file_name=clean_name,
        stored_filename=safe_name,
        file_size_bytes=file_size,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="PENDING",
        progress_percent=0,
        domain="codinh"
    )
    db.add(import_log)
    db.commit()
    db.refresh(import_log)

    on_fin, on_fail, synced_id = None, None, None
    if sync_both:
        synced_id, on_fin, on_fail = _schedule_main_sync(db, import_log, temp_path, bool(filter_spm))

    submit_codinh_import_job(import_log.id, str(temp_path), on_finished=on_fin, on_failed=on_fail)
    if synced_id:
        import_log.synced_import_id = synced_id
    return import_log


@router.get("/import-logs", response_model=List[ImportLogResponse])
def list_codinh_import_logs(limit: int = 50, db: Session = Depends(get_db)):
    """Lấy danh sách lịch sử nạp file Excel của riêng CĐBR."""
    logs = get_codinh_import_logs(db, limit)
    for log in logs:
        if log.status == "PROCESSING":
            prog_file = UPLOAD_DIR / f"{log.stored_filename}.progress"
            if prog_file.exists():
                try:
                    data = json.loads(prog_file.read_text(encoding="utf-8"))
                    db.expunge(log)
                    log.progress_percent = max(log.progress_percent or 0, data.get("progress_percent", 0))
                    if "inserted_count" in data:
                        log.inserted_count = data["inserted_count"]
                except Exception:
                    pass
    return logs


@router.get("/import-logs/{import_id}", response_model=ImportLogResponse)
def get_codinh_import_status(import_id: int, db: Session = Depends(get_db)):
    """Kiểm tra tiến độ live của file CĐBR đang nạp."""
    log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
    if not log:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch sử import CĐBR")
    if log.status == "PROCESSING":
        prog_file = UPLOAD_DIR / f"{log.stored_filename}.progress"
        if prog_file.exists():
            try:
                data = json.loads(prog_file.read_text(encoding="utf-8"))
                db.expunge(log)
                log.progress_percent = max(log.progress_percent or 0, data.get("progress_percent", 0))
                if "inserted_count" in data:
                    log.inserted_count = data["inserted_count"]
            except Exception:
                pass
    return log


@router.post("/import-logs/{import_id}/activate", response_model=ImportLogResponse)
def activate_codinh_file(
    import_id: int,
    db: Session = Depends(get_db)
):
    """Kích hoạt nạp lại file cũ của CĐBR và chạy background ETL qua ProcessPoolExecutor."""
    log = db.query(ImportLog).filter(ImportLog.id == import_id, ImportLog.domain == "codinh").first()
    if not log:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch sử import CĐBR")
    file_path = UPLOAD_DIR / log.stored_filename
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail=f"File vật lý {log.stored_filename} không còn tồn tại trên máy chủ")

    log.status = "PROCESSING"
    log.progress_percent = 5
    db.commit()
    db.refresh(log)

    submit_codinh_import_job(log.id, str(file_path))
    return log


@router.delete("/import-logs/{import_id}")
def delete_codinh_file(import_id: int, db: Session = Depends(get_db)):
    """Xóa file và log của CĐBR."""
    try:
        delete_codinh_import(db, import_id)
        return {"status": "success", "message": "Đã xóa file thành công"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/reports")
def get_reports(
    month: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    """
    Lấy danh sách các bảng báo cáo CĐBR cố định và thẻ tóm tắt KPI.
    """
    return get_reports_summary_cards(db, target_month=month)


@router.post("/cabinets/upload")
async def upload_cabinets_file(
    file: UploadFile = File(...),
    report: Optional[str] = Form("thc"),
    category_id: Optional[int] = Form(None),
    db: Session = Depends(get_db)
):
    """
    Tải lên file Excel chi tiết Tủ cáp / THC theo mã WO (ví dụ: demo_tu_theo_ma_wo_demo.xlsx).
    Hệ thống tự động nhận diện dòng tiêu đề và liên kết với mã WO.
    """
    valid_exts = (".xlsx", ".xls", ".csv")
    if not any(file.filename.lower().endswith(ext) for ext in valid_exts):
        raise HTTPException(
            status_code=400,
            detail="Định dạng file không hỗ trợ. Vui lòng tải lên file .xlsx, .xls hoặc .csv"
        )

    temp_path = None
    try:
        safe_name = f"cabinet_{int(datetime.utcnow().timestamp())}_{file.filename}"
        temp_path = UPLOAD_DIR / safe_name
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        report_key = report or "thc"
        result = import_cabinets_from_excel(
            db=db,
            file_path=temp_path,
            filename=file.filename,
            report_key=report_key,
            category_id=category_id
        )
        return {
            "status": "success",
            "message": f"Nạp thành công {result['total_cabinets']} tủ cáp của {result['unique_wos']} WO!",
            **result
        }
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=400, detail=f"Lỗi xử lý file tủ cáp: {str(e)}")
    finally:
        if temp_path and temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@router.get("/stats")
def get_stats(
    report: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None),
    month: Optional[str] = Query(None),
    date: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    """
    Lấy số liệu thống kê chi tiết cho bảng báo cáo Cố Định Băng Rộng (3 cấp: Cụm, Đội, Nhân viên).
    """
    try:
        return get_codinh_stats(db, report=report, category_id=category_id, target_month=month, target_date=date)
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Lỗi tính toán số liệu CĐBR: {str(e)}")


@router.get("/meta/options")
def get_meta_options(db: Session = Depends(get_db)):
    """Lấy danh sách các loại công việc và hệ thống có sẵn trong DB để hỗ trợ tạo báo cáo mới."""
    return get_codinh_meta_options(db)


@router.get("/tk-charts")
def get_codinh_tk_charts(
    start_date: Optional[str] = Query(None, description="Ngày bắt đầu (YYYY-MM-DD), mặc định đầu tháng"),
    end_date: Optional[str] = Query(None, description="Ngày kết thúc (YYYY-MM-DD), mặc định hôm nay"),
    cluster_id: Optional[int] = Query(None, description="Lọc theo Cụm"),
    team_id: Optional[int] = Query(None, description="Lọc theo Đội"),
    db: Session = Depends(get_db),
):
    """Dữ liệu biểu đồ Nghiệm thu theo ngày & Tồn TK theo ngày theo Cụm/Đội."""
    from backend.services.codinh.reports.tk_charts import get_tk_charts_data
    try:
        return get_tk_charts_data(
            db=db,
            start_date=start_date,
            end_date=end_date,
            cluster_id=cluster_id,
            team_id=team_id,
        )
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Lỗi lấy dữ liệu biểu đồ TK & Nghiệm thu: {str(e)}")


@router.get("/drilldown")
def get_drilldown_tasks(
    report: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None),
    month: Optional[str] = Query(None),
    date: Optional[str] = Query(None),
    metric: str = Query("total"),
    sub_metric: Optional[str] = Query(None),
    filter_type: Optional[str] = Query(None),
    filter_id: Optional[str] = Query(None),
    target_name: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    sort_by: Optional[str] = Query(None),
    sort_order: str = Query("asc"),
    page: int = Query(1),
    page_size: int = Query(20000),
    db: Session = Depends(get_db)
):
    """
    Lấy danh sách công việc chi tiết khi nhấp vào ô số liệu trong bảng CĐBR (kèm danh sách tủ THC con).
    """
    try:
        return get_codinh_drilldown_tasks(
            db=db,
            report=report,
            category_id=category_id,
            target_month=month,
            target_date=date,
            metric=metric,
            filter_type=filter_type,
            filter_id=filter_id,
            target_name=target_name,
            search=search,
            sort_by=sort_by,
            sort_order=sort_order,
            page=page,
            page_size=page_size,
            sub_metric=sub_metric,
        )
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Lỗi lấy danh sách chi tiết: {str(e)}")


# ==========================================
# CĐBR ORGANIZATION DIRECTORY ENDPOINTS
# ==========================================

@router.get("/org")
def get_org(db: Session = Depends(get_db)):
    """Lấy cây danh mục 3 cấp Cụm -> Đội -> Nhân viên của CĐBR."""
    return get_org_tree(db)


@router.post("/org/import")
async def import_org(
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db)
):
    """Nạp danh mục nhân sự CĐBR từ Excel (hoặc nạp lại từ file gốc nếu không gửi kèm file)."""
    temp_path = None
    try:
        if file:
            safe_name = f"org_{int(datetime.utcnow().timestamp())}_{file.filename}"
            temp_path = UPLOAD_DIR / safe_name
            with open(temp_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)
            result = seed_org_from_excel(db, excel_path=temp_path, force=True)
        else:
            result = seed_org_from_excel(db, force=True)

        if result.get("status") == "error":
            raise HTTPException(status_code=400, detail=result.get("message"))
        return result
    finally:
        if temp_path and temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@router.get("/org/export")
def export_org(db: Session = Depends(get_db)):
    """
    Xuất danh sách nhân sự CĐBR hiện tại ra file Excel (.xlsx) chuẩn 7 cột
    để người dùng tải về chỉnh sửa và có thể import lại trực tiếp.
    """
    buf = export_org_to_excel(db)
    filename = "danhsachnhanvien_codinh.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Access-Control-Expose-Headers": "Content-Disposition",
        },
    )


@router.get("/org/unmatched")
def get_unmatched(db: Session = Depends(get_db)):
    """
    Lấy danh sách username có WO trong DB nhưng chưa có trong danh mục.
    Chỉ dùng để tham khảo, sắp theo số WO giảm dần.
    """
    return get_unmatched_usernames(db)


@router.post("/org/teams/{team_id}/set-leader")
def set_leader(
    team_id: int,
    req: SetLeaderRequest,
    db: Session = Depends(get_db)
):
    """Chỉ định 1 nhân viên làm Đội trưởng cho Đội (mỗi đội chỉ có 1 đội trưởng)."""
    success = set_team_leader(db, team_id, req.employee_id)
    if not success:
        raise HTTPException(status_code=404, detail="Không tìm thấy đội hoặc nhân viên")
    return {"status": "success", "message": "Đã cập nhật đội trưởng thành công"}


@router.post("/org/clusters")
def create_cluster(data: ClusterCreateUpdate, db: Session = Depends(get_db)):
    existing = db.query(CodinhCluster).filter(CodinhCluster.ma_cum == data.ma_cum.strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Mã cụm đã tồn tại")
    c = CodinhCluster(
        ma_cum=data.ma_cum.strip(),
        ten_cum=data.ten_cum.strip(),
        sort_order=data.sort_order or 0,
        is_active=data.is_active if data.is_active is not None else True
    )
    db.add(c)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success", "id": c.id}


@router.put("/org/clusters/{cluster_id}")
def update_cluster(cluster_id: int, data: ClusterCreateUpdate, db: Session = Depends(get_db)):
    c = db.query(CodinhCluster).filter(CodinhCluster.id == cluster_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy cụm")
    c.ma_cum = data.ma_cum.strip()
    c.ten_cum = data.ten_cum.strip()
    c.sort_order = data.sort_order or 0
    c.is_active = data.is_active if data.is_active is not None else True
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


@router.delete("/org/clusters/{cluster_id}")
def delete_cluster(cluster_id: int, db: Session = Depends(get_db)):
    c = db.query(CodinhCluster).filter(CodinhCluster.id == cluster_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy cụm")
    db.delete(c)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


@router.post("/org/teams")
def create_team(data: TeamCreateUpdate, db: Session = Depends(get_db)):
    cluster = db.query(CodinhCluster).filter(CodinhCluster.id == data.cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=404, detail="Không tìm thấy cụm trực thuộc")
    t = CodinhTeam(
        cluster_id=data.cluster_id,
        ma_doi=data.ma_doi.strip(),
        ten_doi=data.ten_doi.strip(),
        sort_order=data.sort_order or 0,
        is_active=data.is_active if data.is_active is not None else True
    )
    db.add(t)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success", "id": t.id}


@router.put("/org/teams/{team_id}")
def update_team(team_id: int, data: TeamCreateUpdate, db: Session = Depends(get_db)):
    t = db.query(CodinhTeam).filter(CodinhTeam.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Không tìm thấy đội")
    t.cluster_id = data.cluster_id
    t.ma_doi = data.ma_doi.strip()
    t.ten_doi = data.ten_doi.strip()
    t.sort_order = data.sort_order or 0
    t.is_active = data.is_active if data.is_active is not None else True
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


@router.delete("/org/teams/{team_id}")
def delete_team(team_id: int, db: Session = Depends(get_db)):
    t = db.query(CodinhTeam).filter(CodinhTeam.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Không tìm thấy đội")
    db.delete(t)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


@router.post("/org/employees")
def create_employee(data: EmployeeCreateUpdate, db: Session = Depends(get_db)):
    team = db.query(CodinhTeam).filter(CodinhTeam.id == data.team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Không tìm thấy đội trực thuộc")
    u_key = data.username.strip().lower()
    existing = db.query(CodinhEmployee).filter(CodinhEmployee.username_key == u_key).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username đã tồn tại trong danh mục")

    ht_key = normalize_key(data.ho_ten)
    dup_ht = db.query(CodinhEmployee).filter(
        CodinhEmployee.ho_ten_key == ht_key,
        CodinhEmployee.is_active == True
    ).first()
    if dup_ht:
        raise HTTPException(
            status_code=400,
            detail=f"Họ và tên đã trùng với nhân viên '{dup_ht.ho_ten}' (Username: {dup_ht.username}) đang hoạt động trong danh mục"
        )

    emp = CodinhEmployee(
        team_id=data.team_id,
        username=data.username.strip(),
        username_key=u_key,
        ho_ten=data.ho_ten.strip(),
        ho_ten_key=ht_key,
        la_doi_truong=bool(data.la_doi_truong),
        sort_order=data.sort_order or 0,
        is_active=data.is_active if data.is_active is not None else True
    )
    db.add(emp)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success", "id": emp.id}


@router.put("/org/employees/{employee_id}")
def update_employee(employee_id: int, data: EmployeeCreateUpdate, db: Session = Depends(get_db)):
    emp = db.query(CodinhEmployee).filter(CodinhEmployee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhân viên")
    u_key = data.username.strip().lower()
    if u_key != emp.username_key:
        dup = db.query(CodinhEmployee).filter(CodinhEmployee.username_key == u_key, CodinhEmployee.id != employee_id).first()
        if dup:
            raise HTTPException(status_code=400, detail="Username đã tồn tại")

    ht_key = normalize_key(data.ho_ten)
    is_active = data.is_active if data.is_active is not None else emp.is_active
    if is_active:
        dup_ht = db.query(CodinhEmployee).filter(
            CodinhEmployee.ho_ten_key == ht_key,
            CodinhEmployee.id != employee_id,
            CodinhEmployee.is_active == True
        ).first()
        if dup_ht:
            raise HTTPException(
                status_code=400,
                detail=f"Họ và tên đã trùng với nhân viên '{dup_ht.ho_ten}' (Username: {dup_ht.username}) đang hoạt động trong danh mục"
            )

    emp.team_id = data.team_id
    emp.username = data.username.strip()
    emp.username_key = u_key
    emp.ho_ten = data.ho_ten.strip()
    emp.ho_ten_key = ht_key
    emp.la_doi_truong = bool(data.la_doi_truong)
    emp.sort_order = data.sort_order or 0
    emp.is_active = is_active
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


@router.delete("/org/employees/{employee_id}")
def delete_employee(employee_id: int, db: Session = Depends(get_db)):
    emp = db.query(CodinhEmployee).filter(CodinhEmployee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhân viên")
    db.delete(emp)
    db.commit()
    bump_org_version()
    clear_codinh_stats_cache()
    return {"status": "success"}


# =========================================================================
# QLCTKT Endpoints (Upload, History, Activate, Delete, Warnings, Golden test)
# =========================================================================

@router.post("/qlctkt/upload")
async def upload_qlctkt_file(
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    """Nạp file Excel QLCTKT hằng ngày (thay thế toàn bộ dữ liệu qlctkt_tasks)."""
    clean_name, safe_name, ext = _sanitize_and_validate_filename(file.filename or "upload_qlctkt.xlsx")
    temp_path = UPLOAD_DIR / safe_name

    try:
        content = await file.read()
        file_size = len(content)
        with open(temp_path, "wb") as f:
            f.write(content)

        log = ImportLog(
            file_name=clean_name,
            stored_filename=safe_name,
            file_size_bytes=file_size,
            is_active=0,
            status="PENDING",
            progress_percent=0,
            domain="qlctkt",
        )
        db.add(log)
        db.commit()

        # Run import in threadpool
        res = await run_in_threadpool(
            import_qlctkt_from_excel,
            db=db,
            file_path=temp_path,
            filename=clean_name,
            import_id=log.id
        )

        clear_codinh_stats_cache()
        return res
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Lỗi nạp file QLCTKT: {str(e)}")


@router.get("/qlctkt/history")
def get_qlctkt_import_history(
    limit: int = Query(20),
    db: Session = Depends(get_db)
):
    """Lấy lịch sử các lần nạp file QLCTKT."""
    logs = db.query(ImportLog).filter(
        ImportLog.domain == "qlctkt"
    ).order_by(ImportLog.imported_at.desc()).limit(limit).all()

    return [
        {
            "id": log.id,
            "file_name": log.file_name,
            "stored_filename": log.stored_filename,
            "file_size_bytes": log.file_size_bytes,
            "is_active": bool(log.is_active),
            "status": log.status,
            "total_rows": log.total_rows,
            "inserted_count": log.inserted_count,
            "imported_at": (log.imported_at + timedelta(hours=7)).strftime("%d/%m/%Y %H:%M:%S") if log.imported_at else None,
            "error_message": log.error_message,
        }
        for log in logs
    ]


@router.post("/qlctkt/activate/{log_id}")
async def activate_qlctkt_import(log_id: int, db: Session = Depends(get_db)):
    """Kích hoạt lại một bản import QLCTKT đã lưu."""
    log = db.query(ImportLog).filter(ImportLog.id == log_id, ImportLog.domain == "qlctkt").first()
    if not log:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản ghi import QLCTKT")

    file_path = UPLOAD_DIR / log.stored_filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"File vật lý không còn tồn tại trên server: {log.stored_filename}")

    res = await run_in_threadpool(
        import_qlctkt_from_excel,
        db=db,
        file_path=file_path,
        filename=log.file_name,
        import_id=log.id
    )

    clear_codinh_stats_cache()
    return res


@router.delete("/qlctkt/history/{log_id}")
def delete_qlctkt_history(log_id: int, db: Session = Depends(get_db)):
    """Xóa một bản ghi lịch sử nạp QLCTKT."""
    log = db.query(ImportLog).filter(ImportLog.id == log_id, ImportLog.domain == "qlctkt").first()
    if not log:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản ghi import")

    if log.is_active:
        raise HTTPException(status_code=400, detail="Không thể xóa bản ghi import đang được kích hoạt")

    if log.stored_filename:
        p = UPLOAD_DIR / log.stored_filename
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass

    db.delete(log)
    db.commit()
    return {"status": "success", "message": "Đã xóa bản ghi import"}


@router.get("/qlctkt/unmatched-names")
def get_qlctkt_unmatched_names(db: Session = Depends(get_db)):
    """Lấy danh sách các nhân viên trong file QLCTKT chưa có trong danh mục."""
    return get_unmatched_qlctkt_names(db)


@router.get("/org/warnings")
def get_org_warnings(db: Session = Depends(get_db)):
    """Lấy danh sách cảnh báo danh mục: trùng họ tên, unmatched names..."""
    from backend.services.codinh.org import get_org_lookup
    org = get_org_lookup(db)
    dup_names = org.get("duplicate_ho_ten_keys", [])
    unmatched_qlctkt = get_unmatched_qlctkt_names(db)
    return {
        "duplicate_ho_ten_keys": dup_names,
        "duplicate_count": len(dup_names),
        "unmatched_qlctkt_names": unmatched_qlctkt,
        "unmatched_qlctkt_count": len(unmatched_qlctkt),
    }


@router.get("/qlctkt/test_golden")
def test_golden(
    date: str = Query("2026-10-11"),
    now_str: str = Query("2026-10-12 14:22:00"),
    db: Session = Depends(get_db)
):
    """Endpoint đối chiếu số liệu golden với file demo_QLCTKT.xlsx."""
    sample_path = Path("demo_QLCTKT.xlsx")
    if not sample_path.exists():
        sample_path = Path("E:/CodeVCC2/KpiCoDien/demo_QLCTKT.xlsx")

    # Run import
    import_res = import_qlctkt_from_excel(db, sample_path, "demo_QLCTKT.xlsx")

    # Run compute_stats
    from backend.services.codinh.reports.qlctkt_trien_khai import QlctktTrienKhaiReport
    rep = QlctktTrienKhaiReport()
    now_dt = datetime.strptime(now_str, "%Y-%m-%d %H:%M:%S")
    stats = rep.compute_stats(db, target_date=date, now_override=now_dt, bypass_cache=True)

    return {
        "import_result": import_res,
        "golden_test": {
            "date": date,
            "now": now_str,
            "summary": stats["summary"],
            "by_cluster": [
                {
                    "ten_cum": c.get("ten_cum"),
                    "tong_ton": c.get("tong_ton"),
                    "nghiem_thu_n": c.get("nghiem_thu_n"),
                    "qua_han": c.get("qua_han"),
                    "huy": c.get("huy"),
                }
                for c in stats["by_cluster"]
            ],
        }
    }


@router.get("/dieuhanh-doi")
def api_get_dieuhanh_doi(
    team_id: Optional[int] = Query(None, description="ID của Đội"),
    date: Optional[str] = Query(None, description="Ngày phân tích YYYY-MM-DD"),
    month: Optional[str] = Query(None, description="Tháng phân tích YYYY-MM"),
    db: Session = Depends(get_db),
):
    """
    Dữ liệu trang Điều Hành CĐBR cho Đội trưởng:
    Tổng hợp việc tồn & tiến độ hoàn thành theo từng nhân viên trong Đội.
    """
    try:
        return get_dieuhanh_team_data(db, team_id=team_id, target_date=date, target_month=month)
    except Exception as e:
        logging.getLogger(__name__).error(f"Error in api_get_dieuhanh_doi: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

