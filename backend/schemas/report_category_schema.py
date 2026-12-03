from typing import Optional, List
from datetime import datetime
import json
from pydantic import BaseModel, field_validator


class ReportCategorySummary(BaseModel):
    total: int = 0
    closed: int = 0
    pending: int = 0
    overdue: int = 0
    completion_rate: float = 0.0
    total_cabinets: Optional[int] = 0
    completed_cabinets: Optional[int] = 0
    pending_cabinets: Optional[int] = 0
    overdue_cabinets: Optional[int] = 0
    cabinet_rate: Optional[float] = 0.0
    closed_today: Optional[int] = 0
    closed_yesterday: Optional[int] = 0
    closed_week: Optional[int] = 0
    home_kem_count: Optional[int] = 0
    port_kem_count: Optional[int] = 0
    is_port_kem: Optional[bool] = False


class ReportSubCategoryBase(BaseModel):
    name: str
    keyword: str
    description: Optional[str] = None
    icon: Optional[str] = None
    sort_order: Optional[int] = 0
    is_standalone_table: Optional[bool] = False
    dashboard_view: Optional[str] = None
    is_priority: Optional[bool] = None


class ReportSubCategoryCreate(ReportSubCategoryBase):
    pass


class ReportSubCategoryUpdate(BaseModel):
    name: Optional[str] = None
    keyword: Optional[str] = None
    description: Optional[str] = None
    icon: Optional[str] = None
    sort_order: Optional[int] = None
    is_standalone_table: Optional[bool] = None
    dashboard_view: Optional[str] = None
    is_priority: Optional[bool] = None


class ReportSubCategoryResponse(ReportSubCategoryBase):
    id: int
    category_id: int
    summary: Optional[ReportCategorySummary] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class ReportCategoryCreate(BaseModel):
    name: str
    loai_cong_viec: str = ""
    description: Optional[str] = None
    icon: Optional[str] = None
    exclude_closed_prior_months: bool = True
    sort_order: Optional[int] = 0
    # Multi-filter fields
    filter_mode: Optional[str] = "by_loai"   # "by_loai" | "by_system"
    filter_values: Optional[List[str]] = []   # list of selected values
    domain: Optional[str] = "codien"         # "codien" | "codinh"
    dashboard_view: Optional[str] = "codien" # "codien" | "nhatram" | "overview" | "all"
    is_priority: Optional[bool] = False
    is_all_wo: Optional[bool] = False
    other_sub_category_name: Optional[str] = "Còn lại / Khác"


class ReportCategoryUpdate(BaseModel):
    name: Optional[str] = None
    loai_cong_viec: Optional[str] = None
    description: Optional[str] = None
    icon: Optional[str] = None
    exclude_closed_prior_months: Optional[bool] = None
    sort_order: Optional[int] = None
    # Multi-filter fields
    filter_mode: Optional[str] = None
    filter_values: Optional[List[str]] = None
    domain: Optional[str] = None
    dashboard_view: Optional[str] = None
    is_priority: Optional[bool] = None
    is_all_wo: Optional[bool] = None
    other_sub_category_name: Optional[str] = None


class ReportCategoryResponse(BaseModel):
    id: int
    name: str
    loai_cong_viec: str
    description: Optional[str] = None
    icon: Optional[str] = None
    is_default: bool = False
    exclude_closed_prior_months: bool = True
    sort_order: int = 0
    # Multi-filter fields
    filter_mode: str = "by_loai"
    filter_values: List[str] = []
    domain: str = "codien"
    dashboard_view: str = "codien"
    is_priority: bool = False
    is_all_wo: bool = False
    other_sub_category_name: Optional[str] = "Còn lại / Khác"
    summary: Optional[ReportCategorySummary] = None
    sub_categories: List[ReportSubCategoryResponse] = []
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    @field_validator("other_sub_category_name", mode="before")
    @classmethod
    def default_other_name(cls, v):
        if not v or not str(v).strip():
            return "Còn lại / Khác"
        return str(v).strip()

    @field_validator("filter_values", mode="before")
    @classmethod
    def parse_filter_values(cls, v):
        if isinstance(v, str):
            try:
                parsed = json.loads(v)
                if isinstance(parsed, list):
                    return [str(x) for x in parsed]
                return [v] if v else []
            except Exception:
                return [v] if v else []
        elif isinstance(v, list):
            return [str(x) for x in v]
        return []

    class Config:
        from_attributes = True


