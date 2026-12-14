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
from typing import List, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Form, Request, Query
from starlette.requests import ClientDisconnect
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from sqlalchemy import desc, or_

from backend.database import get_db, SessionLocal
from backend.models import ImportLog
from backend.services.etl_service import run_import_job, clear_task_tables
from backend.schemas.import_schema import ImportLogResponse
from backend.config import UPLOAD_DIR

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/imports", tags=["Imports"])

# 1MB chunk size decided by server for high network resilience
UPLOAD_CHUNK_SIZE = 1 * 1024 * 1024

_executor: Optional[ProcessPoolExecutor] = None
_executor_lock = threading.Lock()
_parts_lock = threading.Lock()
_active_jobs: dict = {}
_jobs_lock = threading.Lock()


def kill_executor_workers(executor: Optional[ProcessPoolExecutor]):
    """Dừng và kill triệt để toàn bộ worker process con trong ProcessPoolExecutor để giải phóng CPU/RAM."""
    if not executor:
        return
    try:
        processes = getattr(executor, "_processes", {})
        if isinstance(processes, dict):
            for pid, process in list(processes.items()):
                try:
                    process.terminate()
                except Exception:
                    pass
                try:
                    process.kill()
                except Exception:
                    pass
    except Exception as e:
        logger.warning(f"Lỗi khi kill worker processes: {e}")
    try:
        executor.shutdown(wait=False, cancel_futures=True)
    except Exception:
        pass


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


def submit_import_job(
    import_id: int,
    file_path: str,
    filter_spm: bool = True,
    on_finished=None,
    on_failed=None,
):
    """Submit import job to ProcessPoolExecutor with recovery, active tracking, and status update callback."""
    global _executor
    for attempt in range(2):
        try:
            executor = get_executor()
            future = executor.submit(run_import_job, import_id, file_path, filter_spm)

            with _jobs_lock:
                _active_jobs[import_id] = {
                    "future": future,
                    "file_path": file_path,
                    "submitted_at": time.time(),
                }

            def on_done(fut):
                with _jobs_lock:
                    _active_jobs.pop(import_id, None)
                try:
                    fut.result()
                    # Trigger chained sync callback if main finished COMPLETED
                    if on_finished:
                        try:
                            db_chk = SessionLocal()
                            try:
                                main_log = db_chk.query(ImportLog).filter(ImportLog.id == import_id).first()
                                ok = (main_log is not None and main_log.status == "COMPLETED")
                                err_msg = main_log.error_message if main_log else "Lỗi nạp dữ liệu chính"
                            finally:
                                db_chk.close()
                            if ok:
                                on_finished()
                            elif on_failed:
                                on_failed(err_msg or "Tiến trình chính không hoàn tất.")
                        except Exception as cb_err:
                            logger.error(f"Lỗi khi chạy sync callback sau import #{import_id}: {cb_err}")
                except Exception as exc:
                    # Update ImportLog status to FAILED if process crashed or threw exception
                    try:
                        db = SessionLocal()
                        try:
                            log = db.query(ImportLog).filter(ImportLog.id == import_id).first()
                            if log and log.status in ("PENDING", "PROCESSING"):
                                log.status = "FAILED"
                                log.error_message = f"Lỗi tiến trình xử lý import: {str(exc)}"
                                db.commit()
                        finally:
                            db.close()
                    except Exception:
                        pass
                    if on_failed:
                        try:
                            on_failed(f"Tiến trình chính bị lỗi: {str(exc)}")
                        except Exception:
                            pass

            future.add_done_callback(on_done)
            return future
        except BrokenProcessPool:
            with _executor_lock:
                if _executor:
                    kill_executor_workers(_executor)
                _executor = None
            if attempt == 1:
                raise


def cancel_and_cleanup_job(
    import_id: int,
    db: Session,
    reason: str = "Tiến trình đã bị dừng/hủy theo yêu cầu.",
    delete_file: bool = False
) -> dict:
    """
    Dừng và hủy ngay lập tức tiến trình import (kill child process trong OS),
    xóa các file tạm (.progress, .parts, .meta), và cập nhật trạng thái ImportLog sang FAILED.
    """
    global _executor
    with _jobs_lock:
        job_info = _active_jobs.pop(import_id, None)

    killed_process = False
    cancelled_future = False

    if job_info:
        fut = job_info.get("future")
        if fut and not fut.done():
            cancelled_future = fut.cancel()
            if not cancelled_future:
                # Task đang chạy trong process con -> kill process con ngay lập tức!
                with _executor_lock:
                    if _executor is not None:
                        kill_executor_workers(_executor)
                        _executor = None
                        killed_process = True

    log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()

    if log:
        if log.status in ("PENDING", "PROCESSING", "UPLOADING"):
            # Nếu log đang là PROCESSING mà job_info không có (ví dụ sau restart), vẫn reset executor để đảm bảo
            if not killed_process and log.status == "PROCESSING":
                with _executor_lock:
                    if _executor is not None:
                        kill_executor_workers(_executor)
                        _executor = None
                        killed_process = True

            log.status = "FAILED"
            log.error_message = reason
            db.commit()

        # Xóa các file tạm (.progress, .progress.tmp, .parts, .meta)
        if log.stored_filename:
            fpath = UPLOAD_DIR / log.stored_filename
            temp_paths = [
                Path(f"{fpath}.progress"),
                Path(f"{fpath}.progress.tmp"),
                Path(f"{fpath}.parts"),
                UPLOAD_DIR / f"session_{import_id}.meta",
            ]
            if delete_file:
                temp_paths.append(fpath)

            for p in temp_paths:
                if p.exists():
                    try:
                        p.unlink()
                    except Exception as e:
                        logger.warning(f"Lỗi khi xóa file tạm {p}: {e}")

    return {
        "status": "ok",
        "import_id": import_id,
        "cancelled_future": cancelled_future,
        "killed_process": killed_process,
        "message": "Đã dừng tiến trình và dọn dẹp file tạm thành công"
    }


def recover_orphan_import_jobs(db: Optional[Session] = None):
    """
    Quét và tự động chuyển các ImportLog bị bỏ rơi (PENDING / PROCESSING) do server khởi động lại
    hoặc crash OOM sang FAILED, dọn sạch file tạm.
    """
    should_close = False
    if db is None:
        db = SessionLocal()
        should_close = True
    try:
        orphan_logs = db.query(ImportLog).filter(
            ImportLog.status.in_(["PENDING", "PROCESSING"])
        ).all()
        for log in orphan_logs:
            log.status = "FAILED"
            log.error_message = "Tiến trình bị gián đoạn do máy chủ khởi động lại hoặc thiếu bộ nhớ (OOM)."
            if log.stored_filename:
                fpath = UPLOAD_DIR / log.stored_filename
                for p in (
                    Path(f"{fpath}.progress"),
                    Path(f"{fpath}.progress.tmp"),
                    Path(f"{fpath}.parts"),
                    UPLOAD_DIR / f"session_{log.id}.meta"
                ):
                    if p.exists():
                        try:
                            p.unlink()
                        except Exception:
                            pass
        if orphan_logs:
            db.commit()
            logger.info(f"[Recovery] Đã dọn dẹp và khôi phục {len(orphan_logs)} tiến trình import bị gián đoạn.")
    except Exception as e:
        logger.error(f"[Recovery] Lỗi khi dọn dẹp orphan imports: {e}")
        try:
            db.rollback()
        except Exception:
            pass
    finally:
        if should_close:
            db.close()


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
    safe_stored_name = f"{timestamp}_{uuid4().hex[:10]}{ext}"
    return clean_name, safe_stored_name, ext


def _read_progress_override(log: ImportLog, file_path: Path):
    """If progress file exists, read progress_percent and inserted_count without dirtying DB session."""
    prog_file = Path(f"{file_path}.progress")
    if prog_file.exists():
        try:
            with open(prog_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            pct = data.get("progress_percent")
            ins = data.get("inserted_count")
            if pct is not None:
                log.progress_percent = max(log.progress_percent or 0, int(pct))
            if ins is not None:
                log.inserted_count = max(log.inserted_count or 0, int(ins))
        except Exception:
            pass


def _schedule_codinh_sync(db: Session, source_log: ImportLog, source_file_path: Path):
    """Tạo bản ghi ImportLog bên domain='codinh' dùng chung file đã upload và trả về (synced_id, on_finished, on_failed)."""
    from backend.services.import_retention import clone_file_for_sync
    codinh_stored, codinh_path = clone_file_for_sync(source_file_path, prefix="codinh")
    codinh_log = ImportLog(
        file_name=source_log.file_name,
        stored_filename=codinh_stored,
        file_size_bytes=source_log.file_size_bytes,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="PENDING",
        progress_percent=0,
        filter_spm=0,
        domain="codinh",
    )
    db.add(codinh_log)
    db.commit()
    db.refresh(codinh_log)
    codinh_id = codinh_log.id
    codinh_path_str = str(codinh_path)

    def _on_finished():
        from backend.api.router_codinh import submit_codinh_import_job
        db_s = SessionLocal()
        try:
            clog = db_s.query(ImportLog).filter(ImportLog.id == codinh_id).first()
            if clog and clog.status == "PENDING":
                submit_codinh_import_job(codinh_id, codinh_path_str)
        finally:
            db_s.close()

    def _on_failed(reason: str):
        db_f = SessionLocal()
        try:
            clog = db_f.query(ImportLog).filter(ImportLog.id == codinh_id).first()
            if clog and clog.status in ("PENDING", "PROCESSING"):
                clog.status = "FAILED"
                clog.error_message = f"Không thể đồng bộ sang CĐBR: {reason}"
                db_f.commit()
        finally:
            db_f.close()

    return codinh_id, _on_finished, _on_failed


@router.post("", response_model=ImportLogResponse)
async def upload_excel_file(
    file: UploadFile = File(...),
    filter_spm: Optional[int] = Form(0),
    sync_both: Optional[int] = Form(1),
    db: Session = Depends(get_db)
):
    """
    Upload Excel file (.xlsx, .xls) or CSV via single request.
    Asynchronously parsed in background ProcessPoolExecutor.
    filter_spm: 0 = keep all rows, 1 = filter out SPM/SPM_VTNET rows
    sync_both: 1 = đồng bộ nạp sang cả CĐBR (/admincodinh)
    """
    clean_name, safe_name, ext = _sanitize_and_validate_filename(file.filename or "upload.xlsx")
    file_path = UPLOAD_DIR / safe_name

    CHUNK_SIZE = 1024 * 1024  # 1MB
    with open(file_path, "wb") as buffer:
        while True:
            chunk = await file.read(CHUNK_SIZE)
            if not chunk:
                break
            await run_in_threadpool(buffer.write, chunk)

    file_size = os.path.getsize(file_path) if file_path.exists() else 0

    import_log = ImportLog(
        file_name=clean_name,
        stored_filename=safe_name,
        file_size_bytes=file_size,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="PENDING",
        progress_percent=0,
        filter_spm=1 if filter_spm else 0,
        domain="main"
    )
    db.add(import_log)
    db.commit()
    db.refresh(import_log)

    on_fin, on_fail, synced_id = None, None, None
    if sync_both:
        synced_id, on_fin, on_fail = _schedule_codinh_sync(db, import_log, file_path)

    submit_import_job(import_log.id, str(file_path), bool(filter_spm), on_finished=on_fin, on_failed=on_fail)
    if synced_id:
        import_log.synced_import_id = synced_id
    return import_log


# ---- Chunked upload endpoints for bypassing Cloudflare limits & handling unstable networks ----

def cleanup_stale_upload_sessions(db: Optional[Session] = None):
    """
    Xóa các phiên UPLOADING quá 24 giờ (file data, .parts, .meta)
    và đánh dấu ImportLog tương ứng là FAILED với thông báo 'Phiên upload bị bỏ dở'.
    """
    now = datetime.utcnow()
    cutoff = now - timedelta(hours=24)
    should_close_db = False
    if db is None:
        db = SessionLocal()
        should_close_db = True

    try:
        # 1. Duyệt qua các file session_*.meta trong UPLOAD_DIR
        for meta_file in UPLOAD_DIR.glob("session_*.meta"):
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
                        parts_file = Path(f"{data_file}.parts")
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
                        log = db.query(ImportLog).filter(ImportLog.id == import_id).first()
                        if log and log.status == "UPLOADING":
                            log.status = "FAILED"
                            log.error_message = "Phiên upload bị bỏ dở (quá 24 giờ)"
                            db.commit()
            except Exception as e:
                logger.warning(f"Lỗi khi dọn dẹp meta file {meta_file}: {e}")

        # 2. Quét thêm trong DB các ImportLog status=UPLOADING quá 24h
        stale_logs = db.query(ImportLog).filter(
            ImportLog.status == "UPLOADING",
            ImportLog.imported_at < cutoff
        ).all()
        for slog in stale_logs:
            slog.status = "FAILED"
            slog.error_message = "Phiên upload bị bỏ dở (quá 24 giờ)"
            if slog.stored_filename:
                fpath = UPLOAD_DIR / slog.stored_filename
                ppath = Path(f"{fpath}.parts")
                mpath = UPLOAD_DIR / f"session_{slog.id}.meta"
                for p in (fpath, ppath, mpath):
                    if p.exists():
                        try:
                            p.unlink()
                        except Exception:
                            pass
        if stale_logs:
            db.commit()
    except Exception as e:
        logger.error(f"Lỗi khi dọn dẹp stale upload sessions: {e}")
        try:
            db.rollback()
        except Exception:
            pass
    finally:
        if should_close_db:
            db.close()


@router.post("/chunked/init")
def init_chunked_upload(
    file_name: str = Form(...),
    file_size: int = Form(...),
    filter_spm: Optional[int] = Form(0),
    db: Session = Depends(get_db)
):
    """
    Initialize a chunked upload session with server-determined chunk size (1MB).
    Preallocates the file and creates an empty .parts tracker file and .meta file.
    Runs in threadpool (sync def) to not block event loop.
    """
    if file_size <= 0:
        raise HTTPException(
            status_code=400,
            detail="Kích thước file không hợp lệ (phải lớn hơn 0 byte)"
        )

    # Lazy cleanup stale sessions older than 24h
    try:
        cleanup_stale_upload_sessions(db)
    except Exception:
        pass

    clean_name, safe_name, ext = _sanitize_and_validate_filename(file_name)
    file_path = UPLOAD_DIR / safe_name
    parts_path = Path(f"{file_path}.parts")

    # Preallocate file
    with open(file_path, "wb") as f:
        f.truncate(file_size)
    with open(parts_path, "w", encoding="utf-8") as f:
        pass

    total_chunks = math.ceil(file_size / UPLOAD_CHUNK_SIZE)

    import_log = ImportLog(
        file_name=clean_name,
        stored_filename=safe_name,
        file_size_bytes=file_size,
        is_active=0,
        imported_at=datetime.utcnow(),
        status="UPLOADING",
        progress_percent=0,
        filter_spm=1 if filter_spm else 0,
        domain="main"
    )
    db.add(import_log)
    db.commit()
    db.refresh(import_log)

    # Write session .meta file for no-db chunk writes
    meta_path = UPLOAD_DIR / f"session_{import_log.id}.meta"
    meta_data = {
        "import_id": import_log.id,
        "stored_filename": safe_name,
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
        "stored_filename": safe_name,
        "chunk_size": UPLOAD_CHUNK_SIZE,
        "total_chunks": total_chunks,
        "status": "UPLOADING"
    }


@router.put("/chunked/{import_id}/{chunk_index}")
async def upload_chunk(
    import_id: int,
    chunk_index: int,
    request: Request
):
    """
    Upload a single raw binary chunk (application/octet-stream).
    Tuyệt đối KHÔNG dùng Depends(get_db) và không chạm DB.
    Đọc meta từ session_{import_id}.meta.
    Ghi trực tiếp tại offset bằng os.pwrite trong threadpool.
    Bắt starlette ClientDisconnect và log thời gian ms.
    """
    t_start = time.perf_counter()

    meta_path = UPLOAD_DIR / f"session_{import_id}.meta"
    if not meta_path.exists():
        raise HTTPException(status_code=404, detail="Upload session không tồn tại hoặc đã kết thúc")

    try:
        meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="Không thể đọc metadata của phiên upload")

    if meta_data.get("status") != "UPLOADING":
        raise HTTPException(status_code=400, detail="Upload session đã kết thúc hoặc đang xử lý")

    file_size = meta_data.get("file_size", 0)
    chunk_size = meta_data.get("chunk_size", UPLOAD_CHUNK_SIZE)
    stored_filename = meta_data.get("stored_filename")
    if not stored_filename:
        raise HTTPException(status_code=500, detail="Metadata không chứa tên file lưu trữ")

    total_chunks = meta_data.get("total_chunks") or math.ceil(file_size / chunk_size)
    if chunk_index < 0 or chunk_index >= total_chunks:
        raise HTTPException(
            status_code=400,
            detail=f"chunk_index {chunk_index} không hợp lệ (tổng số: {total_chunks})"
        )

    offset = chunk_index * chunk_size
    expected = min(chunk_size, file_size - offset)

    file_path = UPLOAD_DIR / stored_filename
    parts_path = Path(f"{file_path}.parts")

    # Stream raw body in blocks and catch ClientDisconnect
    data_blocks = []
    total_received = 0
    try:
        async for chunk in request.stream():
            data_blocks.append(chunk)
            total_received += len(chunk)
            if total_received > expected:
                duration_ms = (time.perf_counter() - t_start) * 1000
                logger.warning(
                    f"[ChunkedUpload] Oversized chunk: import_id={import_id} chunk={chunk_index} "
                    f"received={total_received} expected={expected} time={duration_ms:.1f}ms"
                )
                raise HTTPException(
                    status_code=400,
                    detail=f"Dung lượng chunk {chunk_index} ({total_received} bytes) vượt quá mong đợi ({expected} bytes)"
                )
    except ClientDisconnect:
        duration_ms = (time.perf_counter() - t_start) * 1000
        logger.warning(
            f"[ChunkedUpload] Client disconnected: import_id={import_id} chunk={chunk_index} "
            f"received={total_received}/{expected} bytes after {duration_ms:.1f}ms"
        )
        raise HTTPException(status_code=499, detail="Client disconnected during chunk upload")

    if total_received != expected:
        duration_ms = (time.perf_counter() - t_start) * 1000
        logger.warning(
            f"[ChunkedUpload] Size mismatch: import_id={import_id} chunk={chunk_index} "
            f"received={total_received}/{expected} bytes time={duration_ms:.1f}ms"
        )
        raise HTTPException(
            status_code=400,
            detail=f"Dung lượng chunk {chunk_index} ({total_received} bytes) không khớp với mong đợi ({expected} bytes)"
        )

    def write_and_record():
        if hasattr(os, "pwrite"):
            fd = os.open(str(file_path), os.O_WRONLY)
            try:
                curr = offset
                for block in data_blocks:
                    written = 0
                    while written < len(block):
                        n = os.pwrite(fd, block[written:], curr + written)
                        if n == 0:
                            raise IOError("os.pwrite returned 0 bytes")
                        written += n
                    curr += len(block)
            finally:
                os.close(fd)
        else:
            with open(file_path, "r+b") as f:
                f.seek(offset)
                for block in data_blocks:
                    f.write(block)

        with _parts_lock:
            with open(parts_path, "a", encoding="utf-8") as pf:
                pf.write(f"{chunk_index}\n")

    await run_in_threadpool(write_and_record)
    duration_ms = (time.perf_counter() - t_start) * 1000
    logger.info(
        f"[ChunkedUpload] OK import_id={import_id} chunk={chunk_index}/{total_chunks} "
        f"bytes={total_received} time={duration_ms:.1f}ms"
    )

    return {
        "status": "ok",
        "import_id": import_id,
        "chunk_index": chunk_index,
        "bytes_received": total_received,
        "duration_ms": round(duration_ms, 1)
    }


@router.get("/chunked/{import_id}/status")
def get_chunked_upload_status(
    import_id: int
):
    """
    Kiểm tra trạng thái phiên chunked upload và danh sách chunk_index đã nhận.
    Đọc từ .meta và .parts, KHÔNG chạm DB nặng.
    Dùng cho client kiểm tra resume.
    """
    meta_path = UPLOAD_DIR / f"session_{import_id}.meta"
    if not meta_path.exists():
        # Fallback kiểm tra DB nếu phiên đã kết thúc/chuyển trạng thái
        db = SessionLocal()
        try:
            log = db.query(ImportLog).filter(ImportLog.id == import_id).first()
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
        raise HTTPException(status_code=404, detail="Upload session không tồn tại hoặc đã bị xóa")

    try:
        meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=500, detail="Không thể đọc metadata của phiên upload")

    stored_filename = meta_data.get("stored_filename", "")
    file_path = UPLOAD_DIR / stored_filename
    parts_path = Path(f"{file_path}.parts")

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


@router.post("/chunked/{import_id}/finalize", response_model=ImportLogResponse)
def finalize_chunked_upload(
    import_id: int,
    sync_both: bool = Query(True, description="Đồng bộ nạp sang cả CĐBR (/admincodinh)"),
    db: Session = Depends(get_db)
):
    """
    Finalize chunked upload session: verifies all chunks exist, checks file size, and submits ETL job.
    Runs in threadpool (sync def). Xóa .parts và .meta sau khi hoàn tất.
    """
    import_log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Upload session không tồn tại")

    if import_log.status != "UPLOADING":
        raise HTTPException(status_code=400, detail="Upload session không ở trạng thái UPLOADING hoặc đã được hoàn tất")

    file_path = UPLOAD_DIR / import_log.stored_filename
    parts_path = Path(f"{file_path}.parts")
    meta_path = UPLOAD_DIR / f"session_{import_id}.meta"

    if not file_path.exists():
        raise HTTPException(status_code=400, detail="File lưu trữ không tồn tại trên máy chủ")

    file_size = import_log.file_size_bytes or 0
    total_chunks = math.ceil(file_size / UPLOAD_CHUNK_SIZE)

    uploaded_indexes = set()
    if parts_path.exists():
        with open(parts_path, "r", encoding="utf-8") as pf:
            for line in pf:
                s = line.strip()
                if s.isdigit():
                    uploaded_indexes.add(int(s))

    missing_chunks = [i for i in range(total_chunks) if i not in uploaded_indexes]
    if missing_chunks:
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Thiếu {len(missing_chunks)} phần tải lên của file",
                "missing_chunks": missing_chunks
            }
        )

    actual_size = os.path.getsize(file_path)
    if actual_size != file_size:
        raise HTTPException(
            status_code=400,
            detail=f"Kích thước file thực tế ({actual_size} bytes) không khớp với khai báo ({file_size} bytes)"
        )

    import_log.status = "PENDING"
    import_log.progress_percent = 0
    db.commit()
    db.refresh(import_log)

    # Clean up .parts and .meta file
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

    on_fin, on_fail, synced_id = None, None, None
    if sync_both:
        synced_id, on_fin, on_fail = _schedule_codinh_sync(db, import_log, file_path)

    submit_import_job(import_log.id, str(file_path), bool(import_log.filter_spm), on_finished=on_fin, on_failed=on_fail)
    if synced_id:
        import_log.synced_import_id = synced_id
    return import_log



@router.get("", response_model=List[ImportLogResponse])
def list_import_logs(limit: int = 50, db: Session = Depends(get_db)):
    """Get history list of past imports for main system (domain='main')."""
    logs = db.query(ImportLog).filter(
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).order_by(desc(ImportLog.imported_at)).limit(limit).all()

    for log in logs:
        if log.status == "PROCESSING" and log.stored_filename:
            db.expunge(log)
            _read_progress_override(log, UPLOAD_DIR / log.stored_filename)

    return logs


@router.get("/{import_id}", response_model=ImportLogResponse)
def get_import_status(import_id: int, db: Session = Depends(get_db)):
    """Check status and live progress of an import."""
    import_log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch sử import")

    if import_log.status == "PROCESSING" and import_log.stored_filename:
        db.expunge(import_log)
        _read_progress_override(import_log, UPLOAD_DIR / import_log.stored_filename)

    return import_log


@router.post("/{import_id}/activate")
def activate_import_file(
    import_id: int,
    db: Session = Depends(get_db)
):
    """
    Re-activate an older uploaded file: clears current Task DB and reloads from this file.
    """
    import_log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Không tìm thấy file này")

    if not import_log.stored_filename:
        raise HTTPException(status_code=400, detail="Không tìm thấy đường dẫn lưu trữ của file này")

    file_path = UPLOAD_DIR / import_log.stored_filename
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail=f"File vật lý {import_log.stored_filename} không còn tồn tại trên máy chủ")

    import_log.status = "PROCESSING"
    import_log.progress_percent = 5
    db.commit()

    submit_import_job(import_log.id, str(file_path), bool(import_log.filter_spm))
    return {
        "status": "processing",
        "message": f"Đang nạp lại dữ liệu từ file {import_log.file_name}...",
        "import_id": import_id
    }


@router.post("/{import_id}/cancel")
def cancel_import_endpoint(
    import_id: int,
    delete_file: bool = False,
    db: Session = Depends(get_db)
):
    """
    Dừng và hủy ngay lập tức tiến trình nạp file (kill child process, giải phóng CPU/RAM, xóa file tạm).
    delete_file=True: xóa luôn cả file upload vật lý.
    """
    import_log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản ghi import này")

    result = cancel_and_cleanup_job(
        import_id=import_id,
        db=db,
        reason="Đã dừng tiến trình nạp theo yêu cầu của người dùng.",
        delete_file=delete_file
    )
    return result


@router.delete("/{import_id}")
def delete_import_file(import_id: int, db: Session = Depends(get_db)):
    """
    Xóa vĩnh viễn file và bản ghi ImportLog để giải phóng dung lượng đĩa.
    Nếu file đang trong quá trình nạp hoặc chờ nạp (PENDING/PROCESSING), lập tức kill tiến trình trước!
    """
    import_log = db.query(ImportLog).filter(
        ImportLog.id == import_id,
        or_(ImportLog.domain == "main", ImportLog.domain.is_(None))
    ).first()
    if not import_log:
        raise HTTPException(status_code=404, detail="Không tìm thấy file cần xoá")

    file_name = import_log.file_name
    is_active = import_log.is_active

    # 1. Nếu đang nạp hoặc chờ nạp, dừng và kill tiến trình trước!
    if import_log.status in ("PENDING", "PROCESSING", "UPLOADING"):
        cancel_and_cleanup_job(
            import_id=import_id,
            db=db,
            reason="Tiến trình bị dừng do người dùng đã xóa file.",
            delete_file=True
        )

    # 2. Xóa file vật lý khỏi đĩa nếu còn tồn tại
    if import_log.stored_filename:
        file_path = UPLOAD_DIR / import_log.stored_filename
        for p in (
            file_path,
            Path(f"{file_path}.parts"),
            Path(f"{file_path}.progress"),
            Path(f"{file_path}.progress.tmp"),
            UPLOAD_DIR / f"session_{import_id}.meta",
        ):
            if p.exists() and p.is_file():
                try:
                    p.unlink()
                except Exception as e:
                    logger.warning(f"Lỗi khi xóa file {p}: {e}")

    # 3. If the active file was deleted, clean DB tasks as well
    if is_active == 1:
        clear_task_tables(db)

    # 4. Delete record from ImportLog
    db.delete(import_log)
    db.commit()

    return {
        "status": "ok",
        "message": f"Đã xoá vĩnh viễn file {file_name} và giải phóng bộ nhớ thành công",
        "deleted_id": import_id
    }
