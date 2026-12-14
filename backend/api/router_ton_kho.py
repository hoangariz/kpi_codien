from typing import Optional
from urllib.parse import quote
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Query, Response
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.services import ton_kho_service

router = APIRouter()


@router.get("/meta")
def api_get_ton_kho_meta(db: Session = Depends(get_db)):
    """Lấy metadata 2 file Tồn Kho, danh sách trạng thái, loại hàng và cây Cụm/Đội."""
    return ton_kho_service.get_ton_kho_meta(db)


@router.get("/logs")
def api_get_ton_kho_logs(db: Session = Depends(get_db)):
    """Lấy lịch sử nạp 2 file Tồn Kho và danh sách nhân sự chưa map được."""
    return ton_kho_service.get_ton_kho_logs_and_warnings(db)


@router.get("/items")
def api_get_ton_kho_items(
    status: Optional[str] = Query("Hàng mới", description="Trạng thái hàng (mặc định: Hàng mới, ALL để lấy tất cả)"),
    loai_hang: Optional[str] = Query(None, description="Loại hàng"),
    cluster_id: Optional[str] = Query(None, description="ID Cụm hoặc 'other'"),
    team_id: Optional[str] = Query(None, description="ID Đội hoặc 'other'"),
    search: Optional[str] = Query(None, description="Tìm theo tên/mã mặt hàng hoặc mã hoạch toán"),
    db: Session = Depends(get_db),
):
    """Danh sách mặt hàng gộp theo Mã mặt hàng."""
    return ton_kho_service.get_ton_kho_items(
        db=db,
        status=status,
        loai_hang=loai_hang,
        cluster_id=cluster_id,
        team_id=team_id,
        search=search,
    )


@router.get("/detail")
def api_get_ton_kho_detail(
    ma_mat_hang: str = Query(..., description="Mã mặt hàng"),
    db: Session = Depends(get_db),
):
    """Chi tiết tồn kho của 1 mã mặt hàng theo Trạng thái -> Đơn vị -> Cụm -> Đội -> Nhân viên."""
    try:
        return ton_kho_service.get_ton_kho_item_detail(db, ma_mat_hang)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/export")
def api_export_ton_kho_detail(
    ma_mat_hang: str = Query(..., description="Mã mặt hàng"),
    trang_thai: Optional[str] = Query(None, description="Trạng thái hoặc ALL"),
    db: Session = Depends(get_db),
):
    """Xuất Excel chi tiết tồn kho nhân viên theo từng mã mặt hàng."""
    try:
        xlsx_bytes = ton_kho_service.export_ton_kho_detail_xlsx(db, ma_mat_hang, trang_thai=trang_thai)
        safe_code = ma_mat_hang.replace("/", "_").replace("\\", "_").replace(" ", "_")
        filename = f"TonKho_{safe_code}.xlsx"
        encoded = quote(filename)
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{encoded}",
                "Access-Control-Expose-Headers": "Content-Disposition",
            },
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/upload/don-vi")
async def api_upload_ton_kho_don_vi(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload và nạp file Excel Tồn Kho Đơn Vị."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Vui lòng chọn file Excel Tồn Kho Đơn Vị!")
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File tải lên bị rỗng!")

    try:
        stored_name, size_bytes = ton_kho_service.save_uploaded_file_bytes(raw_bytes, file.filename, "don_vi")
        fpath = ton_kho_service.TON_KHO_UPLOAD_DIR / stored_name
        res = ton_kho_service.import_ton_kho_don_vi(db, fpath, file.filename, stored_name, size_bytes)
        return {
            "success": True,
            "message": f"Nạp thành công {res['row_count']} dòng Tồn Kho Đơn Vị (Tổng tồn: {res['total_qty']})!",
            "data": res,
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Lỗi xử lý file Tồn Kho Đơn Vị: {str(e)}")


@router.post("/upload/nhan-vien")
async def api_upload_ton_kho_nhan_vien(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload và nạp file Excel Tồn Kho Nhân Viên."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Vui lòng chọn file Excel Tồn Kho Nhân Viên!")
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File tải lên bị rỗng!")

    try:
        stored_name, size_bytes = ton_kho_service.save_uploaded_file_bytes(raw_bytes, file.filename, "nhan_vien")
        fpath = ton_kho_service.TON_KHO_UPLOAD_DIR / stored_name
        res = ton_kho_service.import_ton_kho_nhan_vien(db, fpath, file.filename, stored_name, size_bytes)
        return {
            "success": True,
            "message": f"Nạp thành công {res['row_count']} dòng Tồn Kho Nhân Viên (Khớp {res['matched_nv_count']}/{res['matched_nv_count'] + res['unmatched_nv_count']} NV)!",
            "data": res,
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Lỗi xử lý file Tồn Kho Nhân Viên: {str(e)}")


@router.post("/reload-demo")
def api_reload_demo_ton_kho(db: Session = Depends(get_db)):
    """Nạp lại dữ liệu từ 2 file mẫu Demo_Ton_Kho_Don_Vi.xlsx và Demo_Ton_Kho_Nhan_Vien.xlsx trên máy chủ."""
    try:
        res = ton_kho_service.reload_demo_ton_kho(db)
        return {"success": True, "message": "Đã nạp lại dữ liệu từ 2 file mẫu thành công!", "data": res}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/logs/{log_id}/activate")
def api_activate_ton_kho_log(log_id: int, db: Session = Depends(get_db)):
    """Kích hoạt / nạp lại một file lịch sử tồn kho trước đó."""
    try:
        res = ton_kho_service.activate_ton_kho_log(db, log_id)
        return {"success": True, "message": f"Đã kích hoạt lại file '{res['file_name']}'!", "data": res}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/logs/{log_id}")
def api_delete_ton_kho_log(log_id: int, db: Session = Depends(get_db)):
    """Xóa một file khỏi lịch sử quản lý tồn kho."""
    try:
        res = ton_kho_service.delete_ton_kho_log(db, log_id)
        return {"success": True, "message": "Đã xóa file khỏi lịch sử.", "data": res}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
