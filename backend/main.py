import os
import sys

# Ensure UTF-8 output on Windows console/logs
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, RedirectResponse

from backend.config import APP_TITLE, APP_VERSION
from backend.database import engine, Base
# Import all models to ensure metadata registration
import backend.models

# Create database tables automatically (including report_categories)
Base.metadata.create_all(bind=engine)

MIGRATION_VERSION = "2026_12_25_v1"


def auto_migrate_db():
    from sqlalchemy import text
    with engine.connect() as conn:
        try:
            cur_ver = conn.execute(
                text("SELECT value FROM system_settings WHERE key = 'auto_migrate_version'")
            ).scalar()
            if cur_ver == MIGRATION_VERSION:
                return
        except Exception:
            pass

        for col_def in [
            "ALTER TABLE import_logs ADD COLUMN stored_filename VARCHAR(255)",
            "ALTER TABLE import_logs ADD COLUMN file_size_bytes INTEGER DEFAULT 0",
            "ALTER TABLE import_logs ADD COLUMN is_active INTEGER DEFAULT 0",
            "ALTER TABLE tracking_boards ADD COLUMN loai_cong_viec VARCHAR(255)",
            "ALTER TABLE import_logs ADD COLUMN filter_spm INTEGER DEFAULT 1",
            "ALTER TABLE report_categories ADD COLUMN domain VARCHAR(50) DEFAULT 'codien'",
            "ALTER TABLE report_categories ADD COLUMN other_sub_category_name VARCHAR(255) DEFAULT 'Còn lại / Khác'",
            "ALTER TABLE import_logs ADD COLUMN domain VARCHAR(50) DEFAULT 'main'",
            "ALTER TABLE codinh_tasks ADD COLUMN thoi_diem_bat_dau_thuc_hien DATETIME",
            "ALTER TABLE cabinets ADD COLUMN report_key VARCHAR(50) DEFAULT 'thc'",
            "ALTER TABLE codinh_employees ADD COLUMN ho_ten_key VARCHAR(255)",
            "ALTER TABLE qlctkt_tasks ADD COLUMN cmtasktypename VARCHAR(255)",
            "ALTER TABLE qlctkt_tasks ADD COLUMN is_cskh_2022 INTEGER DEFAULT 0",
            "ALTER TABLE qlctkt_tasks ADD COLUMN ly_do_tich_huy TEXT",
            "ALTER TABLE codinh_tasks ADD COLUMN muc_do_uu_tien VARCHAR(100)",
            "ALTER TABLE codinh_tasks ADD COLUMN is_su_co INTEGER DEFAULT 0",
            "ALTER TABLE codinh_tasks ADD COLUMN is_hot INTEGER DEFAULT 0",
            "ALTER TABLE codinh_tasks ADD COLUMN is_tam_dung INTEGER DEFAULT 0",
            "ALTER TABLE codinh_tasks ADD COLUMN is_open INTEGER DEFAULT 1",
            "ALTER TABLE codinh_tasks ADD COLUMN closed_time DATETIME",
            "ALTER TABLE codinh_tasks ADD COLUMN thoi_gian_con_lai_num FLOAT",
            "ALTER TABLE qlctkt_tasks ADD COLUMN ngay_tich_huy VARCHAR(100)",
            "ALTER TABLE report_sub_categories ADD COLUMN is_standalone_table INTEGER DEFAULT 0",
            "ALTER TABLE fixed_wo_reports ADD COLUMN report_type VARCHAR(50) DEFAULT 'standard'",
            "ALTER TABLE fixed_wo_items ADD COLUMN tag VARCHAR(100)",
            "CREATE INDEX IF NOT EXISTS ix_fixed_wo_items_tag ON fixed_wo_items (tag)",
            "CREATE INDEX IF NOT EXISTS idx_fixed_wo_item_tag ON fixed_wo_items (report_id, tag)",
            "ALTER TABLE device_recalls ADD COLUMN sl_thiet_bi_da_thu INTEGER DEFAULT 0",
            "ALTER TABLE device_recalls ADD COLUMN dien_thoai_lh VARCHAR(50)",
            "ALTER TABLE device_recalls ADD COLUMN user_thanh_ly VARCHAR(50)",
            "ALTER TABLE device_recalls ADD COLUMN tinh VARCHAR(50)",
            "ALTER TABLE quick_links ADD COLUMN created_by VARCHAR(100)",
            "ALTER TABLE report_sub_categories ADD COLUMN icon VARCHAR(100)",
            "ALTER TABLE report_sub_categories ADD COLUMN dashboard_view VARCHAR(50)",
            "ALTER TABLE report_sub_categories ADD COLUMN is_priority BOOLEAN",
            "ALTER TABLE fixed_wo_reports ADD COLUMN icon VARCHAR(100)",
            "ALTER TABLE qlctkt_tasks ADD COLUMN tong_hen1 FLOAT",
            "ALTER TABLE qlctkt_tasks ADD COLUMN ngay_tao_chuan DATETIME",
            "ALTER TABLE qlctkt_tasks ADD COLUMN last_delay_note TEXT",
            "ALTER TABLE qlctkt_tasks ADD COLUMN last_delay_reason TEXT",
            "ALTER TABLE qlctkt_tasks ADD COLUMN is_huy_delay INTEGER DEFAULT 0",
            "ALTER TABLE qlctkt_tasks ADD COLUMN is_cskh_excel INTEGER DEFAULT 0",
            "ALTER TABLE qlctkt_tasks ADD COLUMN goi_cuoc VARCHAR(255)",
            "ALTER TABLE qlctkt_tasks ADD COLUMN muc_do_uu_tien VARCHAR(50)",
            "ALTER TABLE qlctkt_tasks ADD COLUMN thoi_gian_phan_hoi_tich_hen DATETIME",
        ]:
            try:
                conn.execute(text(col_def))
                conn.commit()
            except Exception:
                pass

        try:
            conn.execute(text("""
                UPDATE qlctkt_tasks SET is_cskh_2022 = 1 
                WHERE is_cskh_2022 = 0 AND (
                    lower(coalesce(cmtasktypename, '')) LIKE '%cskh%2022%'
                    OR lower(coalesce(cmtasktypename, '')) LIKE '%cskh%tammi%'
                    OR lower(coalesce(loai_yeu_cau, '')) LIKE '%cskh%2022%'
                    OR lower(coalesce(loai_yeu_cau, '')) LIKE '%cskh%tammi%'
                )
            """))
            conn.execute(text("""
                UPDATE qlctkt_tasks SET is_cskh_excel = 1
                WHERE is_cskh_excel = 0 AND (
                    is_cskh_2022 = 1
                    OR lower(trim(coalesce(cmtasktypename, ''))) IN (
                        'cskh_2022', 'cskh_mesh_2026', 'cskh_tanggia_2026',
                        'cskh_ont_aon_2026', 'cskh_cto_2026', 'ng_mesheco13_01', 'cskh_tammi'
                    )
                )
            """))
            conn.commit()
        except Exception:
            pass

        try:
            from backend.database import SessionLocal
            from backend.models.task_qlctkt import TaskQlctkt
            from backend.services.codinh.importer_qlctkt import normalize_ngay_tao_chuan
            db_mig = SessionLocal()
            try:
                rows_missing = db_mig.query(TaskQlctkt).filter(
                    TaskQlctkt.ngay_tao_chuan.is_(None),
                    TaskQlctkt.ngay_tao.isnot(None)
                ).all()
                if rows_missing:
                    for t in rows_missing:
                        t.ngay_tao_chuan = normalize_ngay_tao_chuan(t.ngay_tao)
                    db_mig.commit()
            finally:
                db_mig.close()
        except Exception:
            pass

        try:
            hth_exists = conn.execute(text("SELECT id FROM fixed_wo_reports WHERE name = 'All-Wo-HTH' OR report_type = 'all_wo_hth'")).fetchone()
            if not hth_exists:
                conn.execute(text("""
                    INSERT INTO fixed_wo_reports (name, description, dashboard_view, sort_order, is_priority, is_all_wo, report_type, created_at, updated_at)
                    VALUES ('All-Wo-HTH', 'Báo cáo cố định All-Wo-HTH hiển thị tại Tổng quan', 'overview', 0, 1, 1, 'all_wo_hth', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """))
                conn.commit()
        except Exception:
            pass




        try:
            conn.execute(text("UPDATE import_logs SET domain = 'main' WHERE domain IS NULL"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("UPDATE report_categories SET domain = 'codien' WHERE domain IS NULL"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("UPDATE report_categories SET other_sub_category_name = 'Còn lại / Khác' WHERE other_sub_category_name IS NULL OR other_sub_category_name = ''"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("UPDATE import_logs SET stored_filename = file_name WHERE stored_filename IS NULL"))
            conn.execute(text("UPDATE import_logs SET is_active = 1 WHERE id = (SELECT id FROM import_logs WHERE status = 'COMPLETED' AND (domain = 'main' OR domain IS NULL) ORDER BY imported_at DESC LIMIT 1) AND NOT EXISTS (SELECT 1 FROM import_logs WHERE is_active = 1 AND (domain = 'main' OR domain IS NULL))"))
            conn.execute(text("UPDATE import_logs SET is_active = 1 WHERE id = (SELECT id FROM import_logs WHERE status = 'COMPLETED' AND domain = 'codinh' ORDER BY imported_at DESC LIMIT 1) AND NOT EXISTS (SELECT 1 FROM import_logs WHERE is_active = 1 AND domain = 'codinh')"))
            conn.commit()
        except Exception:
            pass

        # Migration: Ensure task_notes and tracking_board_tasks have no blocking FK to tasks in SQLite
        try:
            from backend.database import is_sqlite
            if is_sqlite:
                fks = conn.execute(text("PRAGMA foreign_key_list('task_notes')")).fetchall()
                if any(fk[2] == 'tasks' for fk in fks):
                    conn.execute(text("""
                        CREATE TABLE IF NOT EXISTS task_notes_migrated (
                            id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                            ma_cong_viec VARCHAR(100) NOT NULL,
                            note_content TEXT NOT NULL,
                            created_by VARCHAR(100) NOT NULL,
                            created_at DATETIME NOT NULL
                        )
                    """))
                    conn.execute(text("""
                        INSERT INTO task_notes_migrated (id, ma_cong_viec, note_content, created_by, created_at)
                        SELECT id, ma_cong_viec, note_content, created_by, created_at FROM task_notes
                    """))
                    conn.execute(text("DROP TABLE task_notes"))
                    conn.execute(text("ALTER TABLE task_notes_migrated RENAME TO task_notes"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS idx_notes_task_created ON task_notes (ma_cong_viec, created_at)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_task_notes_ma_cong_viec ON task_notes (ma_cong_viec)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_task_notes_created_at ON task_notes (created_at)"))
                    conn.commit()

                tb_fks = conn.execute(text("PRAGMA foreign_key_list('tracking_board_tasks')")).fetchall()
                if any(fk[2] == 'tasks' for fk in tb_fks):
                    conn.execute(text("""
                        CREATE TABLE IF NOT EXISTS tracking_board_tasks_migrated (
                            id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                            board_id INTEGER NOT NULL,
                            ma_cong_viec VARCHAR(100) NOT NULL,
                            added_at DATETIME NOT NULL,
                            note TEXT,
                            CONSTRAINT uq_board_task UNIQUE (board_id, ma_cong_viec),
                            FOREIGN KEY(board_id) REFERENCES tracking_boards (id) ON DELETE CASCADE
                        )
                    """))
                    conn.execute(text("""
                        INSERT INTO tracking_board_tasks_migrated (id, board_id, ma_cong_viec, added_at, note)
                        SELECT id, board_id, ma_cong_viec, added_at, note FROM tracking_board_tasks
                    """))
                    conn.execute(text("DROP TABLE tracking_board_tasks"))
                    conn.execute(text("ALTER TABLE tracking_board_tasks_migrated RENAME TO tracking_board_tasks"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS idx_tracking_board_task ON tracking_board_tasks (board_id, ma_cong_viec)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_tracking_board_tasks_board_id ON tracking_board_tasks (board_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_tracking_board_tasks_ma_cong_viec ON tracking_board_tasks (ma_cong_viec)"))
                    conn.commit()
        except Exception as ex:
            print(f"FK migration notice: {ex}")

        # Migration: add exclude_closed_prior_months to report_categories if not present
        try:
            conn.execute(text("ALTER TABLE report_categories ADD COLUMN exclude_closed_prior_months BOOLEAN DEFAULT 1"))
            conn.commit()
        except Exception:
            pass

        # Migration: add is_standalone_table to report_sub_categories if not present
        try:
            conn.execute(text("ALTER TABLE report_sub_categories ADD COLUMN is_standalone_table INTEGER DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        # Migration: add dashboard_view to report_categories if not present
        try:
            conn.execute(text("ALTER TABLE report_categories ADD COLUMN dashboard_view VARCHAR(50) DEFAULT 'codien'"))
            conn.commit()
        except Exception:
            pass

        # Migration: add dashboard_view to fixed_wo_reports if not present
        try:
            conn.execute(text("ALTER TABLE fixed_wo_reports ADD COLUMN dashboard_view VARCHAR(50) DEFAULT 'nhatram'"))
            conn.commit()
        except Exception:
            pass

        # Migration: add sort_order, is_priority, is_all_wo to fixed_wo_reports
        try:
            conn.execute(text("ALTER TABLE fixed_wo_reports ADD COLUMN sort_order INTEGER DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("ALTER TABLE fixed_wo_reports ADD COLUMN is_priority BOOLEAN DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("ALTER TABLE fixed_wo_reports ADD COLUMN is_all_wo BOOLEAN DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        # Migration: add is_priority, is_all_wo to report_categories
        try:
            conn.execute(text("ALTER TABLE report_categories ADD COLUMN is_priority BOOLEAN DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("ALTER TABLE report_categories ADD COLUMN is_all_wo BOOLEAN DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        # Bỏ chức năng is_all_wo và chuyển toàn bộ báo cáo về Cơ Điện hoặc Nhà Trạm (không nằm trên Tổng Quan)
        try:
            conn.execute(text("UPDATE fixed_wo_reports SET is_all_wo = 0 WHERE is_all_wo = 1"))
            conn.execute(text("UPDATE report_categories SET is_all_wo = 0 WHERE is_all_wo = 1"))
            conn.execute(text("UPDATE fixed_wo_reports SET dashboard_view = 'nhatram' WHERE dashboard_view IN ('overview', 'all')"))
            conn.execute(text("UPDATE report_categories SET dashboard_view = 'codien' WHERE dashboard_view IN ('overview', 'all')"))
            # Cho phép người dùng toàn quyền xoá mọi danh mục, không khoá is_default
            conn.execute(text("UPDATE report_categories SET is_default = 0 WHERE is_default = 1"))
            conn.commit()
        except Exception:
            pass

        # Seed default sub-categories for maintenance category if empty
        try:
            cats = conn.execute(text("SELECT id, name, loai_cong_viec FROM report_categories")).fetchall()
            for cat_row in cats:
                cid = cat_row[0]
                cname = str(cat_row[1] or "")
                cloct = str(cat_row[2] or "")
                if "bảo dưỡng" in cname.lower() or "bảo dưỡng" in cloct.lower() or "icms" in cname.lower() or "icms" in cloct.lower():
                    sub_cnt = conn.execute(text(f"SELECT COUNT(*) FROM report_sub_categories WHERE category_id = {cid}")).scalar()
                    if not sub_cnt or sub_cnt == 0:
                        conn.execute(text(f"""
                            INSERT INTO report_sub_categories (category_id, name, keyword, description, sort_order)
                            VALUES 
                                ({cid}, 'Bảo dưỡng điều hòa', 'CONDITIONER', 'Bảo dưỡng hệ thống điều hòa', 1),
                                ({cid}, 'Bảo dưỡng máy phát điện', 'GENERATOR', 'Bảo dưỡng tổ máy phát điện', 2),
                                ({cid}, 'Thông gió lọc bụi', 'VENTILATION', 'Thông gió và hệ thống lọc bụi ICMS', 3)
                        """))
                        conn.commit()
        except Exception as ex:
            print(f"Sub-category migration notice: {ex}")

        # Migration: Ensure indexes for CĐBR performance
        cdbr_indexes = [
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_loai_cong_viec ON codinh_tasks (loai_cong_viec)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_he_thong ON codinh_tasks (he_thong)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_trang_thai ON codinh_tasks (trang_thai)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_nhan_vien ON codinh_tasks (nhan_vien)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_nhom ON codinh_tasks (nhom)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_bat_dau ON codinh_tasks (thoi_diem_bat_dau_thuc_hien)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_tao ON codinh_tasks (thoi_diem_tao)",
            "CREATE INDEX IF NOT EXISTS ix_cabinets_ma_wo ON cabinets (ma_wo)",
            "CREATE INDEX IF NOT EXISTS ix_cabinets_category_id ON cabinets (category_id)",
            "CREATE INDEX IF NOT EXISTS ix_cabinets_report_key ON cabinets (report_key)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_su_co ON codinh_tasks (is_su_co)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_hot ON codinh_tasks (is_hot)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_tam_dung ON codinh_tasks (is_tam_dung)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_open ON codinh_tasks (is_open)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_closed_time ON codinh_tasks (closed_time)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_soc_mat_tin_hieu ON codinh_tasks (is_soc_mat_tin_hieu)",
            "CREATE INDEX IF NOT EXISTS ix_codinh_tasks_is_ho_tro_dich_vu ON codinh_tasks (is_ho_tro_dich_vu)",
        ]
        for idx_sql in cdbr_indexes:
            try:
                conn.execute(text(idx_sql))
                conn.commit()
            except Exception:
                pass

        try:
            conn.execute(text("ALTER TABLE codinh_tasks ADD COLUMN is_soc_mat_tin_hieu INTEGER DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("ALTER TABLE codinh_tasks ADD COLUMN is_ho_tro_dich_vu INTEGER DEFAULT 0"))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("UPDATE codinh_tasks SET is_open = CASE WHEN trang_thai = 'Đóng' THEN 0 ELSE 1 END WHERE is_open IS NULL"))
            conn.execute(text("UPDATE codinh_tasks SET is_tam_dung = CASE WHEN LOWER(TRIM(trang_thai)) = 'tạm dừng' THEN 1 ELSE 0 END WHERE is_tam_dung IS NULL"))
            conn.execute(text("UPDATE codinh_tasks SET closed_time = COALESCE(thoi_diem_ft_hoan_thanh, thoi_diem_cd_dong) WHERE closed_time IS NULL"))
            conn.execute(text("UPDATE codinh_tasks SET thoi_gian_con_lai_num = thoi_gian_con_lai WHERE thoi_gian_con_lai_num IS NULL"))
            conn.execute(text("""
                UPDATE codinh_tasks 
                SET is_soc_mat_tin_hieu = CASE 
                    WHEN LOWER(noi_dung_cong_viec) LIKE '%hiện tượng: mất dịch vụ%' 
                      OR LOWER(noi_dung_cong_viec) LIKE '%hiện tượng:mất dịch vụ%' 
                      OR LOWER(noi_dung_cong_viec) LIKE '%hiện tượng : mất dịch vụ%' 
                    THEN 1 ELSE 0 END
                WHERE is_soc_mat_tin_hieu IS NULL OR is_soc_mat_tin_hieu = 0
            """))
            conn.execute(text("""
                UPDATE codinh_tasks 
                SET is_ho_tro_dich_vu = CASE 
                    WHEN LOWER(noi_dung_cong_viec) LIKE '%báo hỏng dv cố định%' 
                     AND LOWER(noi_dung_cong_viec) LIKE '%hỗ trợ dịch vụ%' 
                    THEN 1 ELSE 0 END
                WHERE is_ho_tro_dich_vu IS NULL OR is_ho_tro_dich_vu = 0
            """))
            conn.commit()
        except Exception:
            pass

        try:
            conn.execute(text("UPDATE cabinets SET report_key = 'thc' WHERE report_key IS NULL OR report_key = ''"))
            conn.commit()
        except Exception:
            pass

        # Auto-heal qlctkt data if all tasks were erroneously flagged as is_huy=1 by old bug
        try:
            total_tasks = conn.execute(text("SELECT count(*) FROM qlctkt_tasks")).scalar() or 0
            total_huy = conn.execute(text("SELECT count(*) FROM qlctkt_tasks WHERE is_huy = 1")).scalar() or 0
            if total_tasks > 0 and total_tasks == total_huy:
                from backend.database import SessionLocal
                from backend.services.codinh.importer_qlctkt import import_qlctkt_from_excel, bump_qlctkt_version
                from backend.services.codinh.reports.qlctkt_trien_khai import clear_qlctkt_stats_cache
                from backend.models.import_log import ImportLog

                db_repair = SessionLocal()
                try:
                    log = db_repair.query(ImportLog).filter(ImportLog.domain == 'qlctkt', ImportLog.status == 'COMPLETED').order_by(ImportLog.id.desc()).first()
                    target_file = None
                    log_fname = None
                    log_id = None
                    if log and log.file_path and Path(log.file_path).exists():
                        target_file = log.file_path
                        log_fname = log.filename
                        log_id = log.id
                    else:
                        files = sorted(Path('uploads').glob('codinh_*.xlsx'), key=lambda p: p.stat().st_mtime, reverse=True)
                        if files:
                            target_file = str(files[0])
                            log_fname = files[0].name

                    if target_file:
                        import_qlctkt_from_excel(db_repair, target_file, log_fname, import_id=log_id)
                        bump_qlctkt_version()
                        clear_qlctkt_stats_cache()
                finally:
                    db_repair.close()
        except Exception:
            pass

        # Auto-heal qlctkt data to restore 'Công việc chờ kết thúc' from Excel file into Tồn TK
        try:
            from backend.database import SessionLocal
            from backend.services.codinh.importer_qlctkt import import_qlctkt_from_excel, bump_qlctkt_version
            from backend.services.codinh.base import clear_codinh_stats_cache
            from backend.models.import_log import ImportLog
            from backend.services.codinh.importer_qlctkt import _get_setting, _set_setting

            db_repair = SessionLocal()
            try:
                healed = _get_setting(db_repair, "qlctkt_cho_ket_thuc_healed_v1", "0")
                if healed != "1":
                    log = db_repair.query(ImportLog).filter(ImportLog.domain == 'qlctkt', ImportLog.status == 'COMPLETED').order_by(ImportLog.id.desc()).first()
                    target_file = None
                    log_fname = None
                    log_id = None
                    if log:
                        f_candidates = [
                            getattr(log, 'file_path', None),
                            os.path.join("uploads", log.stored_filename) if getattr(log, 'stored_filename', None) else None,
                            os.path.join("uploads", log.file_name) if getattr(log, 'file_name', None) else None,
                        ]
                        for fc in f_candidates:
                            if fc and Path(fc).exists():
                                target_file = str(fc)
                                log_fname = getattr(log, 'file_name', None) or Path(fc).name
                                log_id = log.id
                                break
                    if not target_file:
                        files = sorted(Path('uploads').glob('codinh_*.xlsx'), key=lambda p: p.stat().st_mtime, reverse=True)
                        if files:
                            target_file = str(files[0])
                            log_fname = files[0].name

                    if target_file:
                        import_qlctkt_from_excel(db_repair, target_file, log_fname, import_id=log_id)
                        bump_qlctkt_version()
                        clear_codinh_stats_cache()
                    _set_setting(db_repair, "qlctkt_cho_ket_thuc_healed_v1", "1", commit=True)
            finally:
                db_repair.close()
        except Exception as ex:
            print(f"QLCTKT repair cho_ket_thuc notice: {ex}")

        try:
            existing_ver = conn.execute(
                text("SELECT key FROM system_settings WHERE key = 'auto_migrate_version'")
            ).fetchone()
            if existing_ver:
                conn.execute(
                    text("UPDATE system_settings SET value = :v, updated_at = CURRENT_TIMESTAMP WHERE key = 'auto_migrate_version'"),
                    {"v": MIGRATION_VERSION},
                )
            else:
                conn.execute(
                    text("INSERT INTO system_settings (key, value, updated_at) VALUES ('auto_migrate_version', :v, CURRENT_TIMESTAMP)"),
                    {"v": MIGRATION_VERSION},
                )
            conn.commit()
        except Exception:
            pass


auto_migrate_db()

# Ensure CĐBR default org and Tồn Kho sample data are seeded if empty
try:
    from backend.services.codinh import seed_default_codinh_if_needed
    from backend.services.ton_kho_service import seed_ton_kho_if_empty
    from backend.services.import_retention import prune_all_upload_histories
    from backend.database import SessionLocal
    _seed_db = SessionLocal()
    try:
        seed_default_codinh_if_needed(_seed_db)
        seed_ton_kho_if_empty(_seed_db)
        prune_all_upload_histories(_seed_db, max_files=5)
    finally:
        _seed_db.close()
except Exception as _ex:
    print(f"CĐBR org/ton_kho seed notice: {_ex}")

from backend.api.router_tasks import router as tasks_router
from backend.api.router_stats import router as stats_router
from backend.api.router_imports import (
    router as imports_router,
    cleanup_stale_upload_sessions,
    recover_orphan_import_jobs,
)
from backend.api.router_meta import router as meta_router
from backend.api.router_settings import router as settings_router
from backend.api.router_tracking import router as tracking_router
from backend.api.router_report_categories import router as reports_router
from backend.api.router_fixed_wo import router as fixed_wo_router
from backend.api.router_codinh import router as codinh_router, cleanup_stale_codinh_upload_sessions
from backend.api.router_device_recall import router as device_recall_router
from backend.api.router_ton_kho import router as ton_kho_router
from backend.api.router_quick_links import router as quick_links_router
from backend.api.router_autodidong import router as autodidong_router

# Cleanup stale upload sessions older than 24h at startup
try:
    cleanup_stale_upload_sessions()
except Exception as _ex:
    print(f"Startup upload cleanup notice: {_ex}")

try:
    cleanup_stale_codinh_upload_sessions()
except Exception as _ex:
    print(f"Startup CĐBR upload cleanup notice: {_ex}")

try:
    recover_orphan_import_jobs()
except Exception as _ex:
    print(f"Startup orphan import recovery notice: {_ex}")

app = FastAPI(
    title=APP_TITLE,
    version=APP_VERSION,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)


@app.on_event("startup")
def _start_autodidong_scheduler():
    try:
        from backend.services.schedule_service import start_scheduler
        start_scheduler()
    except Exception as ex:
        print(f"Scheduler startup notice: {ex}")


@app.on_event("shutdown")
def _stop_autodidong_scheduler():
    try:
        from backend.services.schedule_service import stop_scheduler
        stop_scheduler()
    except Exception:
        pass

# CORS configuration for development and aaPanel production
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount API routers
app.include_router(tasks_router)
app.include_router(stats_router)
app.include_router(imports_router)
app.include_router(meta_router)
app.include_router(settings_router)
app.include_router(tracking_router)
app.include_router(reports_router)
app.include_router(fixed_wo_router)
app.include_router(codinh_router)
app.include_router(device_recall_router, prefix="/api/device-recall", tags=["Thu Hồi Thiết Bị"])
app.include_router(ton_kho_router, prefix="/api/ton-kho", tags=["Tồn Kho"])
app.include_router(quick_links_router)
app.include_router(autodidong_router)


@app.get("/s/{slug}")
@app.get("/s/{slug}/")
def redirect_short_link(slug: str):
    """Chuyển hướng từ custom short link /s/{slug} tới link đích."""
    from backend.database import SessionLocal
    from backend.models.quick_link import QuickLink

    db = SessionLocal()
    try:
        clean_slug = slug.strip().lower()
        link = db.query(QuickLink).filter(QuickLink.slug == clean_slug, QuickLink.is_active == True).first()
        if link:
            link.click_count = (link.click_count or 0) + 1
            db.commit()
            target_url = link.url.strip()
            return RedirectResponse(url=target_url, status_code=307)
    except Exception as e:
        print(f"Short link redirect error: {e}")
    finally:
        db.close()
    return RedirectResponse(url="/khac", status_code=307)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": APP_TITLE, "version": APP_VERSION}


# Serve React static build if dist folder exists (e.g. on aaPanel single-server or production)
DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST_DIR.exists() and (DIST_DIR / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Don't hijack /api calls
        if full_path.startswith("api"):
            return {"error": "API route not found"}
        target = DIST_DIR / full_path
        if target.is_file():
            return FileResponse(target)

        # Check if full_path is a custom short link slug
        clean_slug = full_path.strip("/").lower()
        if clean_slug.startswith("s/"):
            clean_slug = clean_slug[2:].strip("/")

        RESERVED_PATHS = {
            "thuhoithietbi", "tonghopthietbi", "tonkho", "bieudocodinh", "dieuhanhcodinh", "admincodinh", "codinh", "admin", "search",
            "khac", "kpi", "autodidong", "dashboard", "docs", "openapi.json", "favicon.ico"
        }
        if (
            clean_slug
            and clean_slug not in RESERVED_PATHS
            and not clean_slug.endswith((".js", ".css", ".png", ".jpg", ".svg", ".json", ".ico", ".map"))
        ):
            from backend.database import SessionLocal
            from backend.models.quick_link import QuickLink
            db = SessionLocal()
            try:
                link = db.query(QuickLink).filter(QuickLink.slug == clean_slug, QuickLink.is_active == True).first()
                if link and link.url:
                    link.click_count = (link.click_count or 0) + 1
                    db.commit()
                    target_url = link.url.strip()
                    return RedirectResponse(url=target_url, status_code=307)
            except Exception as e:
                print(f"Error checking slug '{clean_slug}': {e}")
            finally:
                db.close()

        return FileResponse(DIST_DIR / "index.html")
