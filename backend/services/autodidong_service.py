# -*- coding: utf-8 -*-
"""
Service xử lý dữ liệu, sắp xếp và tạo nội dung báo cáo tự động cho /autodidong
Hỗ trợ: Tổng quan ALL-WO-HTH, Cơ Điện, Nhà Trạm + Gemini AI + Template chuẩn NetChat.
"""

import json
import re
from typing import Optional, List, Dict, Any
try:
    import requests
except ImportError:
    requests = None
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.models.fixed_wo_report import FixedWoItem
from backend.services.settings_service import get_setting, set_setting
from backend.services.stats_service import get_special_maintenance_stats
from backend.services.fixed_wo_service import get_or_create_all_wo_hth_report, get_fixed_wo_stats, get_fixed_wo_reports
from backend.services.report_category_service import get_report_categories
from backend.services.user_mapping import get_user_full_name
from backend.services.netchat_service import DEFAULT_NETCHAT_BASE_URL

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

DEFAULT_CLUSTER_LEADERS: Dict[str, str] = {
    "005_STI": "lamnt16",
    "001_BHL": "lamnt16",
    "004_CXN": "trunghh",
    "002_CLC": "tuanpb3",
    "006_HKE": "thangnv48",
    "003_THA": "",
    "007_SGG": "",
}

DEFAULT_USERNAME_ALIASES: Dict[str, str] = {
    "d00202612": "ngannq1",
    "d00170598": "congnv23",
}

DEFAULT_PROMPT_TEMPLATE = """Bạn là chuyên viên phân tích dữ liệu & điều hành kỹ thuật VCC Hà Tĩnh. Hãy phân tích số liệu JSON và viết báo cáo điều hành CỰC KỲ NGẮN GỌN, súc tích để gửi NetChat (dễ đọc trên điện thoại, đi thẳng vào điểm nóng và việc cần làm trước).

QUY TẮC BẮT BUỘC:
1. Mở đầu tin nhắn:
   **<Tên báo cáo>**
   Đóng <closed> / <total> ~ <completion_rate>%
   Tồn <pending> quá hạn <overdue>

   Tiến độ hôm qua: <closed_yesterday>
   Tiến độ hôm nay: <closed_today>

2. Phần phân tích điều hành (VIẾT NGẮN GỌN, mỗi mục chỉ 1-3 dòng cô đọng, bỏ hết câu chữ sáo rỗng dài dòng):
   - **📊 Nhận xét**: 1-2 câu ngắn nêu tốc độ xử lý, % quá hạn trên tổng tồn, và 1 cụm làm tốt nhất (nếu có).
   - **🔥 Cụm làm trước**: Liệt kê các cụm tồn/quá hạn cao nhất hoặc đang đứng yên (dạng ngắn: `STI tồn 33 qh 22 a @hapm2`, thêm 1 ghi chú cực ngắn nếu cần).
   - **👷 FT ưu tiên**:
     * Ưu tiên xử lý trước (tồn/quá hạn cao): mỗi người ngắn gọn `a @username tồn X qh Y` (TUYỆT ĐỐI KHÔNG ghi kèm tên nhóm/cụm như "(nhóm CD_CNKT)" hay "(BHL)" sau tên FT).
     * Xử lý nhanh (quá hạn 1): gộp 1 dòng `a @u1 @u2 ... quá hạn 1`.
   - **🎯 Hành động ngay**: 1-2 gạch đầu dòng thật ngắn chỉ rõ cụm/FT nào nên dồn làm trước để giảm quá hạn nhanh nhất.

3. QUY TẮC TAG NETCHAT:
   - BẮT BUỘC có chữ "a " ngay trước mọi @username (VD: a @ngannq1, a @lamnt16).
   - TUYỆT ĐỐI KHÔNG bọc dấu backtick (`) quanh @username hay quanh "a @username".
   - KHÔNG ghi tên nhóm/cụm kèm sau tên FT.
   - KHÔNG nhắc tên biến JSON tiếng Anh vào nội dung.
   - CHỈ tag @username có trong JSON (nếu leader_username rỗng "" thì KHÔNG tự bịa @username).
   - Chỉ dùng số liệu từ JSON, trả về văn bản thuần túy (không bọc ```markdown)."""


def get_short_cluster_code(raw_name: str, strip_prefix_digits: bool = True) -> str:
    """Chuyển tên cụm dài thành mã ngắn (VD: 'Trung tâm Sông Trí (VCC_HTH_005_STI)' -> 'STI' hoặc '005_STI')."""
    if not raw_name:
        return ""
    s = str(raw_name).strip()
    m = re.search(r"VCC_HTH_(\d+_[A-Z0-9]+)", s, re.IGNORECASE)
    code_with_num = None
    if m:
        code_with_num = m.group(1).upper()
    else:
        m2 = re.search(r"HTH[-_](\d+[-_][A-Z0-9]+)", s, re.IGNORECASE)
        if m2:
            code_with_num = m2.group(1).replace("-", "_").upper()
        else:
            m3 = re.search(r"\b(\d{3}_[A-Z0-9]+)\b", s, re.IGNORECASE)
            if m3:
                code_with_num = m3.group(1).upper()

    if code_with_num:
        if strip_prefix_digits:
            parts = code_with_num.split("_", 1)
            return parts[1] if len(parts) == 2 else code_with_num
        return code_with_num

    # Special short names
    lower = s.lower()
    if "noc" in lower:
        return "NOC"
    if "cd_cnkt" in lower:
        return "CD_CNKT"
    if "vhkt" in lower:
        return "VHKT"
    return s


def get_autodidong_settings(db: Session) -> Dict[str, Any]:
    """Đọc toàn bộ cấu hình của /autodidong từ SystemSetting."""
    raw_leaders = get_setting(db, "autodidong_cluster_leaders", "")
    leaders = dict(DEFAULT_CLUSTER_LEADERS)
    if raw_leaders:
        try:
            parsed = json.loads(raw_leaders)
            if isinstance(parsed, dict):
                leaders.update({str(k): str(v or "").strip() for k, v in parsed.items()})
        except Exception:
            pass

    raw_aliases = get_setting(db, "autodidong_username_aliases", "")
    aliases = dict(DEFAULT_USERNAME_ALIASES)
    if raw_aliases:
        try:
            parsed_aliases = json.loads(raw_aliases)
            if isinstance(parsed_aliases, dict):
                aliases.update({
                    str(k).strip().lstrip("@").lower(): str(v or "").strip().lstrip("@")
                    for k, v in parsed_aliases.items()
                    if str(k).strip()
                })
        except Exception:
            pass

    prompt_tpl = get_setting(db, "autodidong_prompt_template", "") or DEFAULT_PROMPT_TEMPLATE

    ssl_raw = get_setting(db, "netchat_ssl_verify", "false").strip().lower()
    proxy_raw = get_setting(db, "netchat_ignore_proxy", "true").strip().lower()

    return {
        "gemini_api_key": get_setting(db, "gemini_api_key", ""),
        "gemini_model": get_setting(db, "gemini_model", DEFAULT_GEMINI_MODEL) or DEFAULT_GEMINI_MODEL,
        "netchat_base_url": get_setting(db, "netchat_base_url", DEFAULT_NETCHAT_BASE_URL) or DEFAULT_NETCHAT_BASE_URL,
        "netchat_bot_token": get_setting(db, "netchat_bot_token", ""),
        "netchat_bot_user_id": get_setting(db, "netchat_bot_user_id", ""),
        "netchat_ssl_verify": ssl_raw in ("true", "1", "yes"),
        "netchat_ignore_proxy": proxy_raw in ("true", "1", "yes"),
        "cluster_leaders": leaders,
        "username_aliases": aliases,
        "prompt_template": prompt_tpl,
    }


def save_autodidong_settings(db: Session, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Lưu cấu hình /autodidong vào SystemSetting."""
    if "gemini_api_key" in payload and payload["gemini_api_key"] is not None:
        set_setting(db, "gemini_api_key", str(payload["gemini_api_key"]).strip(), "Google Gemini API Key for /autodidong")
    if "gemini_model" in payload and payload["gemini_model"] is not None:
        set_setting(db, "gemini_model", str(payload["gemini_model"]).strip() or DEFAULT_GEMINI_MODEL, "Gemini model name")
    if "netchat_base_url" in payload and payload["netchat_base_url"] is not None:
        set_setting(db, "netchat_base_url", str(payload["netchat_base_url"]).strip() or DEFAULT_NETCHAT_BASE_URL, "NetChat Bot Base URL")
    if "netchat_bot_token" in payload and payload["netchat_bot_token"] is not None:
        set_setting(db, "netchat_bot_token", str(payload["netchat_bot_token"]).strip(), "NetChat Bot Token")
    if "netchat_bot_user_id" in payload and payload["netchat_bot_user_id"] is not None:
        set_setting(db, "netchat_bot_user_id", str(payload["netchat_bot_user_id"]).strip(), "NetChat Bot User ID")
    if "netchat_ssl_verify" in payload and payload["netchat_ssl_verify"] is not None:
        set_setting(db, "netchat_ssl_verify", "true" if payload["netchat_ssl_verify"] else "false", "NetChat SSL Verify")
    if "netchat_ignore_proxy" in payload and payload["netchat_ignore_proxy"] is not None:
        set_setting(db, "netchat_ignore_proxy", "true" if payload["netchat_ignore_proxy"] else "false", "NetChat Ignore System Proxy")
    if "cluster_leaders" in payload and payload["cluster_leaders"] is not None:
        clean_leaders = {str(k).strip(): str(v or "").strip().lstrip("@") for k, v in payload["cluster_leaders"].items() if str(k).strip()}
        set_setting(db, "autodidong_cluster_leaders", json.dumps(clean_leaders, ensure_ascii=False), "Cluster leaders username mapping")
    if "username_aliases" in payload and payload["username_aliases"] is not None:
        clean_aliases = {
            str(k).strip().lstrip("@").lower(): str(v or "").strip().lstrip("@")
            for k, v in payload["username_aliases"].items()
            if str(k).strip()
        }
        set_setting(db, "autodidong_username_aliases", json.dumps(clean_aliases, ensure_ascii=False), "NetChat special username aliases mapping")
    if "prompt_template" in payload and payload["prompt_template"] is not None:
        set_setting(db, "autodidong_prompt_template", str(payload["prompt_template"]), "Custom prompt template for Gemini report")

    return get_autodidong_settings(db)


def _build_fixed_tags_map(db: Session) -> Dict[int, List[Dict[str, Any]]]:
    """Lấy danh sách nhóm/tag của các báo cáo cố định WO để hỗ trợ chọn bảng con."""
    tag_rows = (
        db.query(
            FixedWoItem.report_id,
            func.coalesce(FixedWoItem.tag, "Chưa phân nhóm").label("tag_name"),
            func.count(FixedWoItem.id).label("cnt"),
        )
        .group_by(FixedWoItem.report_id, func.coalesce(FixedWoItem.tag, "Chưa phân nhóm"))
        .all()
    )
    grouped: Dict[int, List[tuple]] = {}
    for rep_id, tname, cnt in tag_rows:
        t_clean = str(tname or "Chưa phân nhóm").strip() or "Chưa phân nhóm"
        grouped.setdefault(rep_id, []).append((t_clean, int(cnt or 0)))

    result: Dict[int, List[Dict[str, Any]]] = {}
    for rep_id, items in grouped.items():
        # Only expose sub-tags if there are multiple tags or a named tag
        if len(items) <= 1 and items[0][0] == "Chưa phân nhóm":
            result[rep_id] = []
            continue
        items.sort(key=lambda x: (x[0] == "Chưa phân nhóm", -x[1], x[0]))
        result[rep_id] = [
            {
                "key": f"fixed_tag:{rep_id}:{t_clean}",
                "source_type": "fixed_wo_tag",
                "source_id": rep_id,
                "sub_id": None,
                "tag": t_clean,
                "name": f"Nhóm {t_clean}",
                "count": cnt,
                "is_standalone": False,
                "is_other": t_clean in ("Chưa phân nhóm", "Khác"),
            }
            for t_clean, cnt in items
        ]
    return result


def list_report_sources(db: Session) -> Dict[str, Any]:
    """Trả về danh sách đầy đủ bảng mẹ, bảng con, bảng độc lập và nhóm tag cho các tab UI."""
    hth = get_or_create_all_wo_hth_report(db)
    categories = get_report_categories(db, include_summary=False)
    fixed_reports = get_fixed_wo_reports(db)
    fixed_tags_map = _build_fixed_tags_map(db)

    def build_cat_subs(cat: Dict[str, Any]) -> List[Dict[str, Any]]:
        subs_out: List[Dict[str, Any]] = []
        has_active_kw = False
        for sub in (cat.get("sub_categories") or []):
            if (sub.get("keyword") or "").strip():
                has_active_kw = True
            subs_out.append({
                "key": f"sub:{cat['id']}:{sub['id']}",
                "source_type": "category_sub",
                "source_id": cat["id"],
                "sub_id": sub["id"],
                "tag": None,
                "name": sub["name"],
                "keyword": sub.get("keyword"),
                "is_standalone": bool(sub.get("is_standalone_table")),
                "is_other": False,
            })
        if has_active_kw:
            other_name = (cat.get("other_sub_category_name") or "").strip() or "Còn lại / Khác"
            subs_out.append({
                "key": f"sub:{cat['id']}:0",
                "source_type": "category_sub",
                "source_id": cat["id"],
                "sub_id": 0,
                "tag": None,
                "name": other_name,
                "keyword": "KHÁC",
                "is_standalone": False,
                "is_other": True,
            })
        return subs_out

    def build_sources_for_view(view_name: str) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for cat in categories:
            if (cat.get("domain") or "codien") == "codinh":
                continue
            cat_view = cat.get("dashboard_view") or "codien"
            if cat_view == view_name or cat_view == "all":
                items.append({
                    "key": f"cat:{cat['id']}",
                    "source_type": "category_parent",
                    "source_id": cat["id"],
                    "sub_id": None,
                    "tag": None,
                    "name": cat["name"],
                    "is_priority": bool(cat.get("is_priority")),
                    "sort_order": cat.get("sort_order", 0),
                    "badge": cat.get("icon") or None,
                    "sub_categories": build_cat_subs(cat),
                })

            # Standalone sub-categories mapped directly to this view (mirrors ReportSelectorCards.jsx)
            for sub in (cat.get("sub_categories") or []):
                if sub.get("is_standalone_table"):
                    sub_view = (sub.get("dashboard_view") or "").strip() or cat_view
                    if sub_view == view_name or sub_view == "all":
                        sub_prio = sub.get("is_priority")
                        items.append({
                            "key": f"standalone:{cat['id']}:{sub['id']}",
                            "source_type": "category_sub",
                            "source_id": cat["id"],
                            "sub_id": sub["id"],
                            "tag": None,
                            "name": f"{sub['name']} (Bảng độc lập)",
                            "is_priority": bool(sub_prio if sub_prio is not None else cat.get("is_priority")),
                            "sort_order": sub.get("sort_order", 0),
                            "badge": sub.get("icon") or None,
                            "sub_categories": [],
                        })

        for rep in fixed_reports:
            if rep.get("report_type") == "all_wo_hth" or rep.get("name") == "All-Wo-HTH":
                continue
            r_view = rep.get("dashboard_view") or "nhatram"
            if r_view == view_name or r_view == "all":
                items.append({
                    "key": f"fixed:{rep['id']}",
                    "source_type": "fixed_wo",
                    "source_id": rep["id"],
                    "sub_id": None,
                    "tag": None,
                    "name": rep["name"],
                    "is_priority": bool(rep.get("is_priority")),
                    "sort_order": rep.get("sort_order", 0),
                    "badge": rep.get("icon") or None,
                    "sub_categories": fixed_tags_map.get(rep["id"], []),
                })

        items.sort(key=lambda x: (not x["is_priority"], x["sort_order"], x["name"]))
        return items

    hth_source = {
        "key": f"fixed:{hth.id}",
        "source_type": "fixed_wo",
        "source_id": hth.id,
        "sub_id": None,
        "tag": None,
        "name": hth.name,
        "is_priority": True,
        "sort_order": -1,
        "badge": getattr(hth, "icon", None) or None,
        "sub_categories": fixed_tags_map.get(hth.id, []),
    }
    overview_items = [hth_source] + build_sources_for_view("overview")

    return {
        "all_wo_hth": hth_source,
        "overview": overview_items,
        "codien": build_sources_for_view("codien"),
        "nhatram": build_sources_for_view("nhatram"),
    }


def sort_rows(rows: List[Dict[str, Any]], sort_by: str = "overdue", sort_order: str = "desc") -> List[Dict[str, Any]]:
    """Sắp xếp danh sách nhóm/cụm hoặc nhân viên theo tiêu chí chọn."""
    valid_fields = {"pending", "overdue", "completion_rate", "total", "closed", "closed_yesterday", "closed_today"}
    field = sort_by if sort_by in valid_fields else "overdue"
    reverse = (sort_order or "desc").lower() != "asc"

    normal = [r for r in rows if not r.get("is_other")]
    others = [r for r in rows if r.get("is_other")]

    def sort_key(r: Dict[str, Any]):
        primary = float(r.get(field) or 0)
        secondary = float(r.get("overdue") or 0) if field != "overdue" else float(r.get("pending") or 0)
        return (primary, secondary)

    normal.sort(key=sort_key, reverse=reverse)
    return normal + others


def resolve_netchat_username(raw_username: str, aliases_map: Dict[str, str]) -> str:
    """Chuyển mã nhân viên/user đặc biệt sang username NetChat chính xác."""
    clean = (raw_username or "").strip().lstrip("@")
    if not clean or not aliases_map:
        return clean
    mapped = aliases_map.get(clean.lower())
    return mapped.strip().lstrip("@") if mapped and mapped.strip() else clean


def apply_username_aliases_to_text(text: str, aliases_map: Dict[str, str]) -> str:
    """Đảm bảo mọi @alias trong text đều được đổi sang @netchat_username."""
    if not text or not aliases_map:
        return text
    result = text
    for src, target in aliases_map.items():
        if src and target:
            pattern = re.compile(rf"@{re.escape(src)}\b", re.IGNORECASE)
            result = pattern.sub(f"@{target}", result)
    return result


def resolve_cluster_leader(cluster_name: str, leaders_map: Dict[str, str]) -> str:
    """Tìm username của cụm trưởng theo tên cụm hoặc mã cụm."""
    if not cluster_name or not leaders_map:
        return ""
    code_num = get_short_cluster_code(cluster_name, strip_prefix_digits=False)  # e.g. 005_STI
    code_short = get_short_cluster_code(cluster_name, strip_prefix_digits=True)  # e.g. STI

    for candidate in [code_num, code_short, cluster_name.strip()]:
        for k, v in leaders_map.items():
            if k.strip().upper() == candidate.upper() and str(v or "").strip():
                return str(v).strip().lstrip("@")
    return ""


def fetch_report_dataset(
    db: Session,
    scope: str,
    source_type: Optional[str] = None,
    source_id: Optional[int] = None,
    sub_id: Optional[int] = None,
    tag: Optional[str] = None,
    exclude_tu_choi: bool = True,
    sort_by: str = "overdue",
    sort_order: str = "desc",
) -> Dict[str, Any]:
    """Lấy dữ liệu bảng thống kê theo scope/bảng đã chọn và sort sẵn theo yêu cầu."""
    settings = get_autodidong_settings(db)
    leaders_map = settings["cluster_leaders"]
    aliases_map = settings["username_aliases"]

    report_title = ""
    active_month = ""
    summary: Dict[str, Any] = {}
    by_group: List[Dict[str, Any]] = []
    by_employee: List[Dict[str, Any]] = []

    if source_type in ("fixed_wo", "fixed_wo_tag") or (scope == "all_wo_hth" and source_type not in ("category_parent", "category_sub")):
        hth = get_or_create_all_wo_hth_report(db)
        target_rep_id = source_id or hth.id
        target_tag = tag if (source_type == "fixed_wo_tag" or (tag and tag.strip())) else None
        stats = get_fixed_wo_stats(
            db,
            target_rep_id,
            exclude_tu_choi=exclude_tu_choi,
            tag_name=target_tag,
        )
        report_title = stats.get("name") or ("All-Wo-HTH" if scope == "all_wo_hth" else "Báo Cáo Cố Định WO")
        active_month = stats.get("active_month", "")
        summary = stats.get("summary") or {}
        by_group = stats.get("by_group") or []
        by_employee = stats.get("by_employee") or []
    else:
        stats = get_special_maintenance_stats(
            db,
            target_type="",
            exclude_tu_choi=exclude_tu_choi,
            category_id=source_id,
        )
        report_title = stats.get("target_task_type") or "Báo Cáo"
        # Look up exact category name
        if source_id:
            from backend.models.report_category import ReportCategory
            cat_row = db.query(ReportCategory).filter(ReportCategory.id == source_id).first()
            if cat_row:
                report_title = cat_row.name

        active_month = stats.get("active_month", "")
        summary = stats.get("summary") or {}
        by_group = stats.get("by_group") or []
        by_employee = stats.get("by_employee") or []

        if source_type == "category_sub" and sub_id is not None:
            sub_list = stats.get("sub_categories_stats") or []
            matched_sub = next((s for s in sub_list if s.get("id") == sub_id), None)
            if matched_sub:
                sub_name = (matched_sub.get("name") or "").strip()
                if sub_name in ("Còn lại / Khác", "Khác") and report_title:
                    report_title = f"{report_title} - {sub_name}"
                elif sub_name:
                    report_title = sub_name
                summary = matched_sub.get("summary") or summary
                by_group = matched_sub.get("by_group") or []
                by_employee = matched_sub.get("by_employee") or []

    # Sort both groups and employees according to user choice
    sorted_groups = sort_rows(by_group, sort_by=sort_by, sort_order=sort_order)
    sorted_employees = sort_rows(by_employee, sort_by=sort_by, sort_order=sort_order)

    # Enrich groups with short code + leader username
    enriched_groups = []
    for g in sorted_groups:
        raw_name = g.get("key_name", "")
        short_code = get_short_cluster_code(raw_name, strip_prefix_digits=True)
        code_with_num = get_short_cluster_code(raw_name, strip_prefix_digits=False)
        leader_user = "" if g.get("is_other") else resolve_netchat_username(resolve_cluster_leader(raw_name, leaders_map), aliases_map)
        leader_full = get_user_full_name(leader_user) if leader_user else ""
        enriched_groups.append({
            **g,
            "short_code": short_code,
            "code_with_num": code_with_num,
            "leader_username": leader_user,
            "leader_full_name": leader_full,
        })

    # Enrich employees with full_name + short group code + resolved NetChat username
    enriched_employees = []
    for e in sorted_employees:
        raw_uname = e.get("key_name", "")
        netchat_uname = raw_uname if e.get("is_other") else resolve_netchat_username(raw_uname, aliases_map)
        if e.get("is_other"):
            full_name = raw_uname
        else:
            mapped_name = get_user_full_name(raw_uname)
            if mapped_name == raw_uname and netchat_uname != raw_uname:
                mapped_name = get_user_full_name(netchat_uname)
            full_name = mapped_name
        grp_short = get_short_cluster_code(e.get("group_name", ""), strip_prefix_digits=True)
        enriched_employees.append({
            **e,
            "username": netchat_uname,
            "raw_username": raw_uname,
            "full_name": full_name,
            "group_short": grp_short,
        })

    return {
        "scope": scope,
        "report_title": report_title,
        "active_month": active_month,
        "sort_by": sort_by,
        "sort_order": sort_order,
        "summary": summary,
        "by_group": enriched_groups,
        "by_employee": enriched_employees,
    }


def build_template_report(
    dataset: Dict[str, Any],
    only_no_progress_yesterday: bool = False,
    max_groups: int = 5,
    max_employees: int = 12,
    group_overdue_one: bool = True,
) -> str:
    """Tạo text báo cáo theo đúng format chuẩn NetChat (có chữ 'a @username')."""
    title = dataset.get("report_title") or "Báo cáo"
    sort_by = dataset.get("sort_by", "overdue")
    groups = [g for g in (dataset.get("by_group") or []) if not g.get("is_other") and (g.get("pending", 0) > 0 or g.get("overdue", 0) > 0)]
    emps = [e for e in (dataset.get("by_employee") or []) if not e.get("is_other") and (e.get("pending", 0) > 0 or e.get("overdue", 0) > 0)]

    if only_no_progress_yesterday:
        no_prog_groups = [g for g in groups if (g.get("closed_yesterday") or 0) == 0]
        no_prog_emps = [e for e in emps if (e.get("closed_yesterday") or 0) == 0]
        if no_prog_groups or no_prog_emps:
            groups = no_prog_groups
            emps = no_prog_emps

    summary = dataset.get("summary") or {}
    tot_all = summary.get("total", 0) or 0
    cl_all = summary.get("closed", 0) or 0
    pe_all = summary.get("pending", 0) or 0
    ov_all = summary.get("overdue", 0) or 0
    cy_all = summary.get("closed_yesterday", 0) or 0
    ct_all = summary.get("closed_today", 0) or 0
    rate_all = summary.get("completion_rate")
    if rate_all is None:
        rate_all = round((cl_all / tot_all * 100), 1) if tot_all > 0 else 0.0
    rate_str = str(rate_all).replace(".", ",")

    lines = [
        f"**{title}**",
        f"Đóng {cl_all} / {tot_all} ~ {rate_str}%",
        f"Tồn {pe_all} quá hạn {ov_all}",
        "",
        f"Tiến độ hôm qua: {cy_all}",
        f"Tiến độ hôm nay: {ct_all}",
        "",
    ]

    # Clusters section
    for g in groups[:max_groups]:
        code = g.get("short_code") or g.get("key_name")
        pe = g.get("pending", 0)
        ov = g.get("overdue", 0)
        rate = g.get("completion_rate", 0)
        leader = (g.get("leader_username") or "").strip().lstrip("@")
        extra_rate = f" ({rate}%)" if sort_by == "completion_rate" else ""
        leader_part = f" a @{leader}" if leader else ""
        lines.append(f"{code} tồn {pe} qh {ov}{extra_rate}{leader_part}")

    lines.append("")
    lines.append("FT")

    # Employees section
    selected_emps = emps[:max_employees]
    normal_emps = []
    overdue_one_emps = []

    for e in selected_emps:
        pe = e.get("pending", 0)
        ov = e.get("overdue", 0)
        if group_overdue_one and ov == 1 and pe <= 2:
            overdue_one_emps.append(e)
        else:
            normal_emps.append(e)

    for e in normal_emps:
        uname = (e.get("username") or e.get("key_name") or "").strip().lstrip("@")
        pe = e.get("pending", 0)
        ov = e.get("overdue", 0)
        rate = e.get("completion_rate", 0)
        extra_rate = f" ({rate}%)" if sort_by == "completion_rate" else ""
        lines.append(f"a @{uname} tồn {pe} qh {ov}{extra_rate}")

    if overdue_one_emps:
        tags = " ".join(f"@{ (e.get('username') or e.get('key_name') or '').strip().lstrip('@') }" for e in overdue_one_emps)
        lines.append(f"a {tags} quá hạn 1")

    return "\n".join(lines).strip()


def generate_report_with_gemini(
    db: Session,
    dataset: Dict[str, Any],
    only_no_progress_yesterday: bool = False,
    max_groups: int = 5,
    max_employees: int = 12,
    custom_instruction: str = "",
) -> Dict[str, Any]:
    """Gọi Gemini API để tạo báo cáo; nếu chưa có API key hoặc lỗi thì dùng fallback template."""
    settings = get_autodidong_settings(db)
    api_key = (settings.get("gemini_api_key") or "").strip()
    model = (settings.get("gemini_model") or DEFAULT_GEMINI_MODEL).strip()
    prompt_tpl = (settings.get("prompt_template") or DEFAULT_PROMPT_TEMPLATE).strip()
    aliases_map = settings.get("username_aliases") or {}

    fallback_text = build_template_report(
        dataset,
        only_no_progress_yesterday=only_no_progress_yesterday,
        max_groups=max_groups,
        max_employees=max_employees,
    )

    if not api_key:
        return {
            "text": fallback_text,
            "used_gemini": False,
            "model": model,
            "notice": "Chưa cấu hình Gemini API Key, hệ thống đã tự tạo báo cáo theo mẫu chuẩn.",
        }

    # Prepare compact but rich analytical JSON so Gemini provides real insights while keeping token cost minimal
    all_valid_groups = [
        g for g in (dataset.get("by_group") or [])
        if not g.get("is_other") and (g.get("total", 0) > 0 or g.get("pending", 0) > 0)
    ]
    all_valid_emps = [
        e for e in (dataset.get("by_employee") or [])
        if not e.get("is_other") and (e.get("total", 0) > 0 or e.get("pending", 0) > 0)
    ]

    raw_groups = [g for g in all_valid_groups if (g.get("pending", 0) > 0 or g.get("overdue", 0) > 0)]
    raw_emps = [e for e in all_valid_emps if (e.get("pending", 0) > 0 or e.get("overdue", 0) > 0)]
    if only_no_progress_yesterday:
        no_prog_g = [g for g in raw_groups if (g.get("closed_yesterday") or 0) == 0]
        no_prog_e = [e for e in raw_emps if (e.get("closed_yesterday") or 0) == 0]
        if no_prog_g or no_prog_e:
            raw_groups = no_prog_g
            raw_emps = no_prog_e

    def _pack_group(g: Dict[str, Any]) -> Dict[str, Any]:
        pe = g.get("pending", 0) or 0
        ov = g.get("overdue", 0) or 0
        return {
            "code": g.get("short_code") or g.get("key_name"),
            "leader_username": g.get("leader_username") or "",
            "total": g.get("total", 0),
            "closed": g.get("closed", 0),
            "pending": pe,
            "overdue": ov,
            "rate": g.get("completion_rate", 0),
            "overdue_pct_of_pending": round((ov / pe * 100), 1) if pe > 0 else 0.0,
            "closed_today": g.get("closed_today", 0),
            "closed_yesterday": g.get("closed_yesterday", 0),
            "closed_7d": g.get("closed_last_7_days", 0),
        }

    def _pack_emp(e: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "username": e.get("username") or e.get("key_name"),
            "total": e.get("total", 0),
            "closed": e.get("closed", 0),
            "pending": e.get("pending", 0),
            "overdue": e.get("overdue", 0),
            "rate": e.get("completion_rate", 0),
            "closed_today": e.get("closed_today", 0),
            "closed_yesterday": e.get("closed_yesterday", 0),
            "closed_7d": e.get("closed_last_7_days", 0),
        }

    groups_payload = [_pack_group(g) for g in raw_groups[:max(max_groups, 7)]]
    best_groups = [
        _pack_group(g)
        for g in sorted(all_valid_groups, key=lambda x: (float(x.get("completion_rate") or 0), float(x.get("closed") or 0)), reverse=True)[:3]
    ]
    stale_groups = [
        _pack_group(g)
        for g in raw_groups
        if (g.get("closed_today") or 0) == 0 and (g.get("closed_yesterday") or 0) == 0
    ][:5]

    emps_payload = [_pack_emp(e) for e in raw_emps[:max(max_employees, 15)]]
    quick_win_employees = [
        {
            "username": e.get("username") or e.get("key_name"),
            "pending": e.get("pending", 0),
            "overdue": e.get("overdue", 0),
        }
        for e in raw_emps
        if (e.get("overdue") or 0) == 1 and (e.get("pending") or 0) <= 3
    ][:10]

    raw_sum = dataset.get("summary") or {}
    pe_tot = raw_sum.get("pending", 0) or 0
    ov_tot = raw_sum.get("overdue", 0) or 0
    compact_summary = {
        "total": raw_sum.get("total", 0),
        "closed": raw_sum.get("closed", 0),
        "pending": pe_tot,
        "overdue": ov_tot,
        "completion_rate": raw_sum.get("completion_rate", 0),
        "overdue_pct_of_pending": round((ov_tot / pe_tot * 100), 1) if pe_tot > 0 else 0.0,
        "closed_today": raw_sum.get("closed_today", 0),
        "closed_yesterday": raw_sum.get("closed_yesterday", 0),
        "closed_last_7_days": raw_sum.get("closed_last_7_days", 0),
        "ft_hoan_thanh": raw_sum.get("ft_hoan_thanh", 0),
        "tu_choi": raw_sum.get("tu_choi", 0),
    }

    data_context = {
        "report_title": dataset.get("report_title"),
        "active_month": dataset.get("active_month"),
        "sort_by": dataset.get("sort_by"),
        "sort_order": dataset.get("sort_order"),
        "total_active_groups": len(raw_groups),
        "total_active_employees": len(raw_emps),
        "summary": compact_summary,
        "top_focus_groups": groups_payload,
        "best_groups": best_groups,
        "stale_groups": stale_groups,
        "top_focus_employees": emps_payload,
        "quick_win_employees": quick_win_employees,
    }

    user_prompt = f"""{prompt_tpl}

Yêu cầu bổ sung từ người gửi: {custom_instruction.strip() if custom_instruction else "Không có"}

Dữ liệu JSON đầu vào (đã sắp xếp sẵn theo {dataset.get('sort_by')} {dataset.get('sort_order')}):
{json.dumps(data_context, ensure_ascii=False)}
"""

    if requests is None:
        return {
            "text": fallback_text,
            "used_gemini": False,
            "model": model,
            "notice": "Máy chủ chưa cài thư viện 'requests' (chạy pip install -r requirements.txt), đã dùng mẫu chuẩn thay thế.",
        }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    try:
        resp = requests.post(
            url,
            params={"key": api_key},
            json={
                "contents": [{"parts": [{"text": user_prompt}]}],
                "generationConfig": {
                    "temperature": 0.25,
                    "maxOutputTokens": 900,
                },
            },
            timeout=30,
        )
        if resp.status_code >= 400:
            err_msg = resp.text
            try:
                err_msg = resp.json().get("error", {}).get("message") or resp.text
            except Exception:
                pass
            return {
                "text": fallback_text,
                "used_gemini": False,
                "model": model,
                "notice": f"Gemini API trả về lỗi ({resp.status_code}): {err_msg}. Đã dùng mẫu chuẩn thay thế.",
            }

        body = resp.json()
        candidates = body.get("candidates") or []
        parts = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
        gen_text = "\n".join(p.get("text", "") for p in parts if p.get("text")).strip()
        # Strip accidental markdown code fences if Gemini wraps it
        gen_text = re.sub(r"^```[a-zA-Z]*\n?", "", gen_text).rstrip("`").strip()
        gen_text = apply_username_aliases_to_text(gen_text, aliases_map)

        if not gen_text:
            return {
                "text": fallback_text,
                "used_gemini": False,
                "model": model,
                "notice": "Gemini không trả về nội dung, đã dùng mẫu chuẩn thay thế.",
            }

        return {
            "text": gen_text,
            "used_gemini": True,
            "model": model,
            "notice": f"Đã tạo báo cáo bằng Gemini ({model}).",
        }
    except Exception as exc:
        return {
            "text": fallback_text,
            "used_gemini": False,
            "model": model,
            "notice": f"Lỗi gọi Gemini ({exc}). Đã dùng mẫu chuẩn thay thế.",
        }
