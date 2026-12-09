from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime
from backend.database import Base


class NetChatGroup(Base):
    """Lưu danh sách kênh / nhóm NetChat đích để gửi báo cáo tự động."""
    __tablename__ = "netchat_groups"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(255), nullable=False)
    channel_id = Column(String(120), nullable=False, index=True)
    description = Column(Text, nullable=True)
    default_scope = Column(String(50), default="all", nullable=False)  # all | all_wo_hth | codien | nhatram
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AutoReportLog(Base):
    """Lịch sử các lần tạo và gửi báo cáo tự động lên NetChat."""
    __tablename__ = "auto_report_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scope = Column(String(50), nullable=False)  # all_wo_hth | codien | nhatram
    report_name = Column(String(255), nullable=False)
    channel_name = Column(String(255), nullable=True)
    channel_id = Column(String(120), nullable=False)
    message_text = Column(Text, nullable=False)
    image_count = Column(Integer, default=0)
    status = Column(String(30), default="SENT", nullable=False)  # SENT | FAILED
    error_detail = Column(Text, nullable=True)
    post_id = Column(String(120), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)


class AutoReportSchedule(Base):
    """Lịch hẹn tự động lấy số liệu mới, tạo text/ảnh và gửi lên NetChat theo giờ VN (UTC+7)."""
    __tablename__ = "auto_report_schedules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False, index=True)

    # Time & frequency (VN UTC+7)
    schedule_time = Column(String(10), nullable=False, default="08:30")
    frequency = Column(String(30), nullable=False, default="daily")  # daily | weekdays | custom_days | once
    days_of_week = Column(String(50), nullable=True)  # comma-separated 0..6 (0=Mon .. 6=Sun)
    run_date = Column(String(20), nullable=True)  # YYYY-MM-DD when frequency == 'once'

    # Report source (queried live at trigger time)
    scope = Column(String(50), nullable=False, default="codien")
    source_type = Column(String(50), nullable=True)
    source_id = Column(Integer, nullable=True)
    sub_id = Column(Integer, nullable=True)
    tag = Column(String(120), nullable=True)
    report_title_hint = Column(String(255), nullable=True)

    # Filter / sort / text / image options
    exclude_tu_choi = Column(Boolean, default=True, nullable=False)
    sort_by = Column(String(50), default="overdue", nullable=False)
    sort_order = Column(String(10), default="desc", nullable=False)
    only_no_progress_yesterday = Column(Boolean, default=False, nullable=False)
    max_groups = Column(Integer, default=5, nullable=False)
    max_employees = Column(Integer, default=12, nullable=False)
    use_gemini = Column(Boolean, default=True, nullable=False)
    custom_instruction = Column(Text, nullable=True)
    image_mode = Column(String(30), default="merged", nullable=False)  # merged | split | group_only | emp_only | none
    max_emp_rows_img = Column(Integer, default=25, nullable=False)

    # NetChat target
    target_type = Column(String(20), default="group", nullable=False)  # group | dm
    netchat_group_id = Column(Integer, nullable=True)
    channel_id = Column(String(120), nullable=True)
    channel_name = Column(String(255), nullable=True)
    dm_username = Column(String(120), nullable=True)
    root_id = Column(String(120), nullable=True)

    # Execution tracking
    last_run_date = Column(String(20), nullable=True)
    last_run_at = Column(DateTime, nullable=True)
    last_status = Column(String(30), nullable=True)  # RUNNING | SENT | FAILED
    last_error = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AutoScheduleHistory(Base):
    """Nhật ký lịch sử thao tác và các lượt chạy của lịch hẹn (Tạo, Tạm dừng, Bật lại, Chạy, Xóa & Khôi phục)."""
    __tablename__ = "auto_schedule_histories"

    id = Column(Integer, primary_key=True, autoincrement=True)
    schedule_id = Column(Integer, nullable=True, index=True)
    schedule_name = Column(String(255), nullable=False)
    action = Column(String(40), nullable=False, index=True)  # CREATED | UPDATED | PAUSED | RESUMED | DELETED | RESTORED | RUN_AUTO | RUN_MANUAL
    status = Column(String(30), default="OK", nullable=False)  # OK | SENT | FAILED
    schedule_time = Column(String(10), nullable=True)
    frequency = Column(String(30), nullable=True)
    report_name = Column(String(255), nullable=True)
    channel_name = Column(String(255), nullable=True)
    detail = Column(Text, nullable=True)
    snapshot_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
