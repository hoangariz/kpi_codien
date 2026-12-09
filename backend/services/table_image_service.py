# -*- coding: utf-8 -*-
"""
Render ảnh bảng báo cáo dạng PNG trên server bằng Pillow (dùng cho lịch hẹn gửi tự động).
Đồng bộ thiết kế với frontend/src/utils/tableImageRenderer.js:
- Không có cột Cụm ở bảng Nhân viên (FT)
- Hàng TỔNG CỘNG nằm trên đầu ở cả 2 bảng (ngay dưới tiêu đề cột)
- Hỗ trợ đủ 5 chế độ: merged | split | group_only | emp_only | none
"""

import io
import os
import re
from typing import Dict, Any, List, Tuple, Optional

try:
    from PIL import Image, ImageDraw, ImageFont
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False


GROUP_NAME_MAP = {
    "Trung tâm Bắc Hồng Lĩnh (VCC_HTH_001_BHL)": "001_BHL",
    "Trung tâm Can Lộc (VCC_HTH_002_CLC)": "002_CLC",
    "Trung tâm Thạch Hà (VCC_HTH_003_THA)": "003_THA",
    "Trung tâm Cẩm Xuyên (VCC_HTH_004_CXN)": "004_CXN",
    "Trung tâm Sông Trí (VCC_HTH_005_STI)": "005_STI",
    "Trung tâm Hương Khê (VCC_HTH_006_HKE)": "006_HKE",
    "Trung tâm Sơn Giang (VCC_HTH_007_SGG)": "007_SGG",
    "NOC_Chi nhánh Hà Tĩnh": "NOC",
    "CD_CNKT_HTH Hà Tĩnh": "CD_CNKT",
    "Phòng VHKT - CNCT Hà Tĩnh": "VKHT_CNKT",
}

SORT_LABELS = {
    "overdue": "Quá hạn",
    "pending": "Tồn việc",
    "completion_rate": "% Đóng",
    "total": "Tổng",
    "closed_yesterday": "Đóng hôm qua",
    "closed_today": "Đóng hôm nay",
}


def format_group_name_short(name: str) -> str:
    if not name:
        return ""
    trimmed = str(name).strip()
    if trimmed in GROUP_NAME_MAP:
        return GROUP_NAME_MAP[trimmed]
    m = re.search(r"VCC_HTH_(\d+_[A-Z0-9]+)", trimmed, re.IGNORECASE)
    if m:
        return m.group(1).upper()
    m2 = re.search(r"HTH[-_](\d+[-_][A-Z0-9]+)", trimmed, re.IGNORECASE)
    if m2:
        return m2.group(1).replace("-", "_").upper()
    m3 = re.search(r"\((?:VCC_HTH_)?(\d{3}_[A-Z0-9]+)\)", trimmed, re.IGNORECASE)
    if m3:
        return m3.group(1).upper()
    return trimmed


def _find_font_path(bold: bool = False) -> Optional[str]:
    if bold:
        candidates = [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\tahomabd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
    else:
        candidates = [
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arial.ttf",
            r"C:\Windows\Fonts\tahoma.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def _load_font(size: int, bold: bool = False):
    path = _find_font_path(bold=bold)
    if path:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            pass
    return ImageFont.load_default()


def _text_width(draw: "ImageDraw.ImageDraw", text: str, font) -> float:
    bbox = draw.textbbox((0, 0), str(text or ""), font=font)
    return float(bbox[2] - bbox[0])


def _truncate_text(draw: "ImageDraw.ImageDraw", text: str, font, max_w: float) -> str:
    s = str(text or "")
    if _text_width(draw, s, font) <= max_w:
        return s
    trimmed = s
    while trimmed and _text_width(draw, trimmed + "...", font) > max_w:
        trimmed = trimmed[:-1]
    return (trimmed + "...") if trimmed else s[:1]


def _draw_text_vcenter(draw: "ImageDraw.ImageDraw", x: float, y_center: float, text: str, font, fill: str, align: str = "left"):
    w = _text_width(draw, text, font)
    bbox = draw.textbbox((0, 0), text or "A", font=font)
    h = bbox[3] - bbox[1]
    y_top = y_center - h / 2 - bbox[1]
    if align == "center":
        x_draw = x - w / 2
    elif align == "right":
        x_draw = x - w
    else:
        x_draw = x
    draw.text((x_draw, y_top), text, font=font, fill=fill)


def _build_section_columns(sec_type: str) -> List[Dict[str, Any]]:
    return [
        {"key": "_stt", "label": "STT", "width": 42, "align": "center"},
        {
            "key": "key_name",
            "label": "Nhóm / Cụm" if sec_type == "group" else "Nhân Viên (FT)",
            "width": 190,
            "align": "left",
        },
        {"key": "total", "label": "Tổng", "width": 66, "align": "right"},
        {"key": "closed", "label": "Đã Đóng", "width": 72, "align": "right", "color": "#047857"},
        {"key": "completion_rate", "label": "% Đóng", "width": 72, "align": "right"},
        {"key": "pending", "label": "Tồn", "width": 66, "align": "right", "color": "#b45309"},
        {"key": "overdue", "label": "Quá Hạn", "width": 74, "align": "right", "color": "#b91c1c"},
        {"key": "closed_today", "label": "Hôm Nay", "width": 74, "align": "right", "color": "#047857"},
        {"key": "closed_yesterday", "label": "Hôm Qua", "width": 76, "align": "right", "color": "#0369a1"},
        {"key": "closed_last_7_days", "label": "7 Ngày", "width": 68, "align": "right"},
    ]


def _render_single_png(
    title: str,
    active_month: str,
    summary: Dict[str, Any],
    sections: List[Dict[str, Any]],
    sort_by: str,
    sort_order: str,
) -> bytes:
    scale = 2
    pad_x = 20 * scale
    pad_y = 18 * scale
    header_h = 74 * scale
    sec_header_h = 30 * scale
    thead_h = 30 * scale
    row_h = 26 * scale
    sec_gap = 18 * scale

    layouts = []
    for sec in sections:
        cols = _build_section_columns(sec["type"])
        total_w = sum(c["width"] for c in cols)
        layouts.append({**sec, "cols": cols, "total_w": total_w})

    table_max_w = max([760] + [s["total_w"] for s in layouts]) * scale
    canvas_w = table_max_w + pad_x * 2

    total_h = pad_y * 2 + header_h + 16 * scale
    for idx, sec in enumerate(layouts):
        data_rows = len(sec["rows"]) + 1  # +1 for TỔNG CỘNG
        total_h += sec_header_h + thead_h + data_rows * row_h
        if idx < len(layouts) - 1:
            total_h += sec_gap

    img = Image.new("RGB", (canvas_w, total_h), "#ffffff")
    draw = ImageDraw.Draw(img)

    f_title = _load_font(15 * scale, bold=True)
    f_sec = _load_font(13 * scale, bold=True)
    f_bold_12 = _load_font(12 * scale, bold=True)
    f_bold_11 = _load_font(11.5 * scale, bold=True)
    f_reg_11 = _load_font(11.5 * scale, bold=False)
    f_sum_lbl = _load_font(11 * scale, bold=True)

    # Header card
    draw.rounded_rectangle(
        [pad_x, pad_y, pad_x + table_max_w, pad_y + header_h - 8 * scale],
        radius=8 * scale,
        fill="#f1f5f9",
        outline="#cbd5e1",
        width=scale,
    )

    title_full = f"{title} ({active_month})" if active_month else title
    title_str = _truncate_text(draw, title_full, f_title, table_max_w - 220 * scale)
    _draw_text_vcenter(draw, pad_x + 14 * scale, pad_y + 21 * scale, title_str, f_title, "#0f172a", "left")

    order_txt = "Tăng dần" if (sort_order or "").lower() == "asc" else "Giảm dần"
    sort_badge = f"Sắp xếp: {SORT_LABELS.get(sort_by, sort_by)} ({order_txt})"
    _draw_text_vcenter(draw, pad_x + table_max_w - 14 * scale, pad_y + 21 * scale, sort_badge, f_sum_lbl, "#0369a1", "right")

    # Summary strip
    sum_items = [
        ("Tổng", summary.get("total", 0), "#0284c7"),
        ("Đã đóng", summary.get("closed", 0), "#059669"),
        ("Tồn", summary.get("pending", 0), "#d97706"),
        ("Quá hạn", summary.get("overdue", 0), "#dc2626"),
        ("Tỷ lệ", f"{summary.get('completion_rate', 0)}%", "#0f172a"),
        ("Hôm qua", f"+{summary.get('closed_yesterday', 0)}", "#0369a1"),
        ("Hôm nay", f"+{summary.get('closed_today', 0)}", "#059669"),
    ]
    sx = pad_x + 14 * scale
    sy = pad_y + 46 * scale
    for lbl, val, color in sum_items:
        lbl_txt = f"{lbl}: "
        _draw_text_vcenter(draw, sx, sy, lbl_txt, f_sum_lbl, "#64748b", "left")
        sx += _text_width(draw, lbl_txt, f_sum_lbl)
        val_txt = str(val)
        _draw_text_vcenter(draw, sx, sy, val_txt, f_bold_12, color, "left")
        sx += _text_width(draw, val_txt, f_bold_12) + 16 * scale

    cur_y = pad_y + header_h

    for sec in layouts:
        extra_w = (table_max_w - sec["total_w"] * scale)
        cols = []
        for c in sec["cols"]:
            w_px = c["width"] * scale + (extra_w if c["key"] == "key_name" else 0)
            cols.append({**c, "w_px": w_px})

        # Section heading
        _draw_text_vcenter(draw, pad_x, cur_y + sec_header_h / 2, sec["heading"], f_sec, "#0f172a", "left")
        cur_y += sec_header_h

        # Table Header
        cx = pad_x
        for col in cols:
            w = col["w_px"]
            is_sorted = col["key"] == sort_by
            bg_col = "#bae6fd" if is_sorted else "#e2e8f0"
            draw.rectangle([cx, cur_y, cx + w, cur_y + thead_h], fill=bg_col, outline="#cbd5e1", width=scale)
            arrow = (" ▲" if (sort_order or "").lower() == "asc" else " ▼") if is_sorted else ""
            h_lbl = f"{col['label']}{arrow}"
            t_col = "#0369a1" if is_sorted else "#1e293b"
            if col["align"] == "center":
                _draw_text_vcenter(draw, cx + w / 2, cur_y + thead_h / 2, h_lbl, f_bold_11, t_col, "center")
            elif col["align"] == "right":
                _draw_text_vcenter(draw, cx + w - 7 * scale, cur_y + thead_h / 2, h_lbl, f_bold_11, t_col, "right")
            else:
                _draw_text_vcenter(draw, cx + 8 * scale, cur_y + thead_h / 2, h_lbl, f_bold_11, t_col, "left")
            cx += w
        cur_y += thead_h

        # Summary TỔNG CỘNG Row (TOP of each table right under column headers)
        tx = pad_x
        for col in cols:
            w = col["w_px"]
            draw.rectangle([tx, cur_y, tx + w, cur_y + row_h], fill="#eff6ff", outline="#93c5fd", width=scale)
            k = col["key"]
            if k == "_stt":
                val = "Σ"
            elif k == "key_name":
                val = "TỔNG CỘNG"
            elif k == "completion_rate":
                val = f"{summary.get('completion_rate', 0)}%"
            else:
                val = str(summary.get(k, 0))
            t_col = col.get("color", "#0f172a")
            if col["align"] == "center":
                _draw_text_vcenter(draw, tx + w / 2, cur_y + row_h / 2, val, f_bold_11, t_col, "center")
            elif col["align"] == "right":
                _draw_text_vcenter(draw, tx + w - 7 * scale, cur_y + row_h / 2, val, f_bold_11, t_col, "right")
            else:
                _draw_text_vcenter(draw, tx + 8 * scale, cur_y + row_h / 2, val, f_bold_11, t_col, "left")
            tx += w
        cur_y += row_h

        # Data Rows
        for r_idx, row in enumerate(sec["rows"]):
            row_bg = "#f8fafc" if r_idx % 2 == 1 else "#ffffff"
            is_ov_high = (row.get("overdue") or 0) > 0
            rx = pad_x
            for col in cols:
                w = col["w_px"]
                k = col["key"]
                is_sorted = k == sort_by
                cell_bg = "#eef8fe" if is_sorted else row_bg
                if k == "overdue" and is_ov_high and not row.get("is_other"):
                    cell_bg = "#fef2f2"
                draw.rectangle([rx, cur_y, rx + w, cur_y + row_h], fill=cell_bg, outline="#cbd5e1", width=scale)

                t_col = col.get("color", "#1e293b")
                font = f_reg_11
                if k == "_stt":
                    val = "-" if row.get("is_other") else str(r_idx + 1)
                    t_col = "#64748b"
                elif k == "key_name":
                    if sec["type"] == "group":
                        val = row.get("key_name", "") if row.get("is_other") else format_group_name_short(row.get("key_name", ""))
                    else:
                        val = row.get("key_name", "") if row.get("is_other") else (row.get("full_name") or row.get("key_name") or "")
                    font = f_bold_11
                elif k == "completion_rate":
                    rate = row.get("completion_rate", 0) or 0
                    val = f"{rate}%"
                    t_col = "#047857" if rate >= 80 else ("#dc2626" if rate < 50 else "#0369a1")
                    font = f_bold_11
                elif k == "overdue":
                    ov = row.get("overdue", 0) or 0
                    val = str(ov)
                    t_col = "#dc2626" if ov > 0 else "#94a3b8"
                    font = f_bold_11 if ov > 0 else f_reg_11
                elif k in ("closed_today", "closed_yesterday"):
                    n = row.get(k, 0) or 0
                    val = f"+{n}" if n > 0 else "0"
                    t_col = col.get("color", "#047857") if n > 0 else "#94a3b8"
                    font = f_bold_11 if n > 0 else f_reg_11
                else:
                    val = str(row.get(k, 0) or 0)
                    if k in ("total", "pending"):
                        font = f_bold_11

                val_drawn = _truncate_text(draw, val, font, w - 12 * scale)
                if col["align"] == "center":
                    _draw_text_vcenter(draw, rx + w / 2, cur_y + row_h / 2, val_drawn, font, t_col, "center")
                elif col["align"] == "right":
                    _draw_text_vcenter(draw, rx + w - 7 * scale, cur_y + row_h / 2, val_drawn, font, t_col, "right")
                else:
                    _draw_text_vcenter(draw, rx + 8 * scale, cur_y + row_h / 2, val_drawn, font, t_col, "left")
                rx += w
            cur_y += row_h

        cur_y += sec_gap

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_report_images_bytes(
    dataset: Dict[str, Any],
    image_mode: str = "merged",
    max_emp_rows: int = 25,
) -> List[Tuple[str, bytes, str]]:
    """
    Tạo danh sách (filename, png_bytes, 'image/png') từ dataset theo image_mode.
    Trả về list rỗng nếu image_mode == 'none' hoặc chưa cài Pillow.
    """
    if not dataset or image_mode == "none" or not HAS_PILLOW:
        return []

    title = dataset.get("report_title") or "Báo Cáo"
    active_month = dataset.get("active_month") or ""
    summary = dataset.get("summary") or {}
    sort_by = dataset.get("sort_by") or "overdue"
    sort_order = dataset.get("sort_order") or "desc"

    group_rows = [r for r in (dataset.get("by_group") or []) if (r.get("total") or 0) > 0 or (r.get("pending") or 0) > 0]
    all_emp_rows = [r for r in (dataset.get("by_employee") or []) if (r.get("total") or 0) > 0 or (r.get("pending") or 0) > 0]
    emp_rows = all_emp_rows[:max_emp_rows] if max_emp_rows and max_emp_rows > 0 else all_emp_rows

    group_sec = {
        "heading": f"THEO NHÓM / CỤM ({len(group_rows)})",
        "type": "group",
        "rows": group_rows,
    }
    emp_heading = (
        f"THEO NHÂN VIÊN (TOP {len(emp_rows)}/{len(all_emp_rows)})"
        if max_emp_rows and max_emp_rows > 0 and len(all_emp_rows) > max_emp_rows
        else f"THEO NHÂN VIÊN ({len(emp_rows)})"
    )
    emp_sec = {
        "heading": emp_heading,
        "type": "employee",
        "rows": emp_rows,
    }

    results: List[Tuple[str, bytes, str]] = []
    if image_mode == "merged":
        png = _render_single_png(title, active_month, summary, [group_sec, emp_sec], sort_by, sort_order)
        results.append(("bao_cao_tong_hop.png", png, "image/png"))
    elif image_mode == "split":
        png1 = _render_single_png(f"{title} - Nhóm / Cụm", active_month, summary, [group_sec], sort_by, sort_order)
        png2 = _render_single_png(f"{title} - Nhân Viên (FT)", active_month, summary, [emp_sec], sort_by, sort_order)
        results.append(("1_nhom_cum.png", png1, "image/png"))
        results.append(("2_nhan_vien.png", png2, "image/png"))
    elif image_mode == "group_only":
        png = _render_single_png(f"{title} - Nhóm / Cụm", active_month, summary, [group_sec], sort_by, sort_order)
        results.append(("nhom_cum.png", png, "image/png"))
    elif image_mode == "emp_only":
        png = _render_single_png(f"{title} - Nhân Viên (FT)", active_month, summary, [emp_sec], sort_by, sort_order)
        results.append(("nhan_vien.png", png, "image/png"))

    return results
