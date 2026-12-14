from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, DateTime, Float, Index
from backend.database import Base


class TonKhoImportLog(Base):
    __tablename__ = "ton_kho_import_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    file_type = Column(String(30), nullable=False, index=True)  # 'don_vi' | 'nhan_vien'
    file_name = Column(String(255), nullable=False)
    stored_filename = Column(String(255), nullable=True)
    file_size_bytes = Column(Integer, default=0, nullable=False)
    report_time_str = Column(String(100), nullable=True)
    row_count = Column(Integer, default=0, nullable=False)
    total_qty = Column(Float, default=0.0, nullable=False)
    matched_nv_count = Column(Integer, nullable=True)
    unmatched_nv_count = Column(Integer, nullable=True)
    is_active = Column(Integer, default=1, nullable=False, index=True)
    status = Column(String(50), default="COMPLETED", nullable=False)
    error_message = Column(Text, nullable=True)
    imported_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class TonKhoDonVi(Base):
    __tablename__ = "ton_kho_don_vi"

    id = Column(Integer, primary_key=True, autoincrement=True)
    loai_hang = Column(String(100), nullable=True, index=True)
    ma_mat_hang = Column(String(150), nullable=False, index=True)
    ten_mat_hang = Column(Text, nullable=True)
    ma_mat_hang_hoach_toan = Column(String(150), nullable=True, index=True)
    ten_mat_hang_hoach_toan = Column(Text, nullable=True)
    don_vi_tinh = Column(String(50), nullable=True)
    trang_thai = Column(String(100), nullable=False, index=True)
    so_luong_ton_don_vi = Column(Float, default=0.0, nullable=False)
    so_luong_ton_nv_don_vi = Column(Float, default=0.0, nullable=False)
    tong_ton = Column(Float, default=0.0, nullable=False)
    import_id = Column(Integer, nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    __table_args__ = (
        Index("idx_tk_dv_ma_tt", "ma_mat_hang", "trang_thai"),
    )


class TonKhoNhanVien(Base):
    __tablename__ = "ton_kho_nhan_vien"

    id = Column(Integer, primary_key=True, autoincrement=True)
    nv_raw = Column(String(255), nullable=True)
    nv_username = Column(String(150), nullable=True, index=True)
    nv_name = Column(String(150), nullable=True, index=True)
    nv_key = Column(String(255), nullable=True, index=True)
    loai_hang = Column(String(100), nullable=True, index=True)
    ma_mat_hang = Column(String(150), nullable=False, index=True)
    ten_mat_hang = Column(Text, nullable=True)
    ma_mat_hang_hoach_toan = Column(String(150), nullable=True, index=True)
    ten_mat_hang_hoach_toan = Column(Text, nullable=True)
    don_vi_tinh = Column(String(50), nullable=True)
    trang_thai = Column(String(100), nullable=False, index=True)
    so_luong_thuc_te = Column(Float, default=0.0, nullable=False)
    import_id = Column(Integer, nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    __table_args__ = (
        Index("idx_tk_nv_ma_tt", "ma_mat_hang", "trang_thai"),
        Index("idx_tk_nv_key", "nv_key"),
    )
