import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  Search,
  Download,
  AlertCircle,
  FileSpreadsheet,
  Clock,
  Layers,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Cable,
  Eye,
  Copy
} from 'lucide-react';
import { codinhApi } from '../api/codinhApi';
import { formatGroupName } from '../utils/groupFormat';
import { getUserFullName } from '../utils/userMapping';
import { exportSingleSheetXlsx } from '../utils/excelExport';

function formatDateTime(val) {
  if (!val) return '--';
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  const pad = (n) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  const seconds = pad(d.getSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

function getStatusBadgeClass(status) {
  if (!status) return 'badge-neutral';
  const s = status.toLowerCase();
  if (s.includes('đóng')) return 'badge-success';
  if (s.includes('ft hoàn thành')) return 'badge-cyan';
  if (s.includes('quá hạn') || s.includes('trễ')) return 'badge-danger';
  if (s.includes('tiếp nhận') || s.includes('đang thực hiện') || s.includes('đang xử lý')) return 'badge-info';
  if (s.includes('hoàn thành')) return 'badge-success';
  return 'badge-warning';
}

function getMetricLabel(metric) {
  if (metric && metric.startsWith('d_')) {
    const parts = metric.substring(2).split('_');
    if (parts.length >= 4) {
      const dateStr = `${parts[2]}/${parts[1]}/${parts[0]}`;
      const subKey = parts.slice(3).join('_');
      const subMap = {
        ptm: 'PTM / Tổng Nghiệm Thu',
        dd: 'Đường Dây Nghiệm Thu (ĐD)',
        vtci: 'ĐD - VTCI',
        dd_other: 'ĐD (Ngoài VTCI)',
        ld: 'Lắp Đặt (ĐD Có Sẵn)',
      };
      return `${subMap[subKey] || 'Nghiệm Thu'} Ngày ${dateStr}`;
    }
    if (parts.length === 3) {
      return `Tồn Tạo Ngày ${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  }
  switch ((metric || '').toLowerCase()) {
    case 'tong_ptm':
    case 'tong_nt':
      return 'Tổng PTM / Nghiệm Thu (30 Ngày)';
    case 'tong_dd':
      return 'Tổng Đường Dây Nghiệm Thu (30 Ngày)';
    case 'tong_vtci':
      return 'Tổng ĐD - VTCI (30 Ngày)';
    case 'tong_dd_other':
      return 'Tổng ĐD Ngoài VTCI (30 Ngày)';
    case 'tong_ld':
      return 'Tổng Lắp Đặt ĐD Có Sẵn (30 Ngày)';
    case 'gt_30d':
      return 'Tồn Tạo > 30 Ngày';
    case 'closed':
    case 'da_dong':
    case 'dong':
      return 'WO Đã Đóng';
    case 'pending':
    case 'ton':
    case 'ton_viec':
      return 'WO Đang Tồn';
    case 'overdue':
      return 'Việc Tồn Quá Hạn';
    case 'closed_today':
    case 'dong_hom_nay':
      return 'WO Đóng Hôm Nay';
    case 'closed_yesterday':
    case 'dong_hom_qua':
      return 'WO Đóng Hôm Qua';
    case 'closed_week':
    case 'closed_this_week':
    case 'dong_tuan_qua':
    case 'tuan_qua':
      return 'WO Đóng Tuần Qua';
    case 'home_kem':
    case 'home_wifi_kem':
      return 'Đầu việc: Home Wifi Thu Kém';
    case 'port_kem':
    case 'port_kem_gpon':
      return 'Đầu việc: Port Kém GPON';
    case 'pending_under_24h':
    case 'ton_duoi_24h':
      return 'WO Tồn < 1 Ngày (<24h)';
    case 'pending_under_72h':
    case 'ton_duoi_72h':
      return 'WO Tồn < 3 Ngày (<72h)';
    case 'kpi_24h':
    case 'closed_24h':
    case 'closed_within_24h':
    case 'kpi_1_ngay':
      return 'WO Hoàn Thành Trong 24h (KPI 1 Ngày)';
    case 'kpi_72h':
    case 'closed_72h':
    case 'closed_within_72h':
    case 'kpi_3_ngay':
      return 'WO Hoàn Thành Trong 72h (KPI 3 Ngày)';
    case 'cabinet_total':
    case 'total_cabinets':
    case 'tu_thc':
      return 'Tổng Tủ THC';
    case 'cabinet_completed':
    case 'completed_cabinets':
    case 'tu_xong':
      return 'Tủ THC Đã Xong';
    case 'cabinet_pending':
    case 'pending_cabinets':
    case 'tu_ton':
      return 'Tủ THC Đang Tồn';
    case 'cabinet_overdue':
    case 'overdue_cabinets':
    case 'tu_qua_han':
      return 'Tủ THC Quá Hạn';
    // Báo hỏng THC Metrics
    case 'ton_pda':
      return 'Tồn PDA';
    case 'qua_han_pda':
      return 'Quá Hạn PDA';
    case 'ton_thay_hop':
    case 'ton_thay_the_hop':
    case 'thay_thu_ton':
      return 'Tồn Thay Thế Hộp';
    case 'qua_han_thay_hop':
    case 'qua_han_thay_the_hop':
    case 'thay_thu_qua_han':
      return 'Quá Hạn Thay Thế Hộp';
    // QLCTKT Metrics
    case 'cap_nhat_ho_so':
      return 'Cập Nhật Hồ Sơ';
    case 'nghiem_thu_n':
      return 'Nghiệm Thu Trong Ngày';
    case 'dd_nghiem_thu_n':
      return 'Số Lượng ĐD Nghiệm Thu';
    case 'dau_noi_n':
      return 'Đấu Nối Trong Ngày';
    case 'nsld':
      return 'Năng Suất Lao Động';
    case 'ton_tac_vu':
      return 'Tồn Tác Vụ GNOC (Nhóm 1)';
    case 'ton_tk_dd':
      return 'Tồn TK - Đường Dây';
    case 'ton_tk_ldtb':
      return 'Tồn TK - LĐTB';
    case 'wo_gnoc':
      return 'WO GNOC Đóng Trong Ngày (Nhóm 1)';
    case 'tk_dd':
      return 'Nghiệm Thu TK - Đường Dây';
    case 'tk_ldtb':
      return 'Nghiệm Thu TK - LĐTB';
    case 'ton_duong_day':
      return 'Tồn Đường Dây';
    case 'ton_duong_day_th':
      return 'Tích Hẹn Đường Dây (OK)';
    case 'ton_ldtb':
      return 'Tồn LĐTB';
    case 'ton_ldtb_th':
      return 'Tích Hẹn LĐTB (OK)';
    case 'ton_lt1':
      return 'Tồn < 1 Ngày';
    case 'ton_lt2':
      return 'Tồn < 2 Ngày';
    case 'ton_lt3':
      return 'Tồn < 3 Ngày';
    case 'ton_gt3':
      return 'Tồn > 3 Ngày';
    case 'tong_ton':
      return 'Tổng Tồn Triển Khai';
    case 'huy':
      return 'Việc HỦY';
    // Tổng Hợp Sự Cố Metrics
    case 'ton_truoc':
      return 'Tồn Trước Ngày n';
    case 'phat_sinh':
      return 'Phát Sinh Trong Ngày';
    case 'xu_ly':
      return 'Xử Lý Trong Ngày';
    case 'ton_su_co':
      return 'Tồn Sự Cố (GNOC)';
    case 'ton_tk':
      return 'Tồn TK (Phát Triển Mới)';
    case 'ton_su_co_tk':
      return 'Tồn Sự Cố + Triển Khai';
    case 'tac_vu_dong_n':
      return 'Tác Vụ Đã Đóng Trong Ngày';
    case 'lt_24h':
      return 'Sự Cố Tồn < 24h';
    case 'gt_24h':
      return 'Sự Cố Tồn > 24h';
    case 'lte_3h':
      return 'Sự Cố Tồn ≤ 3h';
    case 'h3_24':
      return 'Sự Cố Tồn 3h - 24h';
    case 'h24_48':
      return 'Sự Cố Tồn 24h - 48h';
    case 'h48_72':
      return 'Sự Cố Tồn 48h - 72h';
    case 'gt_72h':
      return 'Sự Cố Tồn > 72h';
    case 'tam_dung':
      return 'Sự Cố Tạm Dừng';
    case 'tong':
      return 'Tổng Tồn Sự Cố';
    case 'hot':
      return 'Sự Cố HOT';
    case 'qua_han':
      return 'Sự Cố Quá Hạn';
    case 'ton_nhom_1':
      return 'Tồn Triển Khai - Nhóm 1';
    case 'qua_han_block_3h':
      return 'Quá Hạn Block 3h';
    case 'qua_han_block_12h':
      return 'Quá Hạn Block 12h';
    case 'soc_tong':
      return 'Soc Mất Tín Hiệu (Tổng)';
    case 'soc_gt_72h':
      return 'Soc Mất Tín Hiệu (>72h)';
    case 'htdv_tong':
      return 'Hỗ Trợ Dịch Vụ (Tổng)';
    case 'htdv_qua_han':
      return 'Hỗ Trợ Dịch Vụ (Quá Hạn)';
    case 'htdv_gt_72h':
      return 'Hỗ Trợ Dịch Vụ (>72h)';
    default:
      if (metric && metric.startsWith('d_')) {
        const parts = metric.substring(2).split('_');
        if (parts.length === 3) return `Tồn Tạo Ngày ${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return 'Tất Cả Công Việc';
  }
}

export default function CodinhDrilldownModal({ isOpen, onClose, filterInfo, onSelectTask }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState('thoi_diem_yeu_cau_ket_thuc');
  const [sortOrder, setSortOrder] = useState('desc');
  const [expandedWos, setExpandedWos] = useState({});
  const [selectedCabinetWo, setSelectedCabinetWo] = useState(null);
  const [copiedCabId, setCopiedCabId] = useState(null);
  const [dualTab, setDualTab] = useState('gnoc');

  React.useEffect(() => {
    setDualTab('gnoc');
  }, [filterInfo?.metric, filterInfo?.targetName, filterInfo?.filterId]);

  const handleCopyCabinet = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedCabId(text);
    setTimeout(() => setCopiedCabId(null), 2000);
  };

  const toggleExpand = (maCv) => {
    setExpandedWos((prev) => ({
      ...prev,
      [maCv]: !prev[maCv],
    }));
  };

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder(key.startsWith('thoi_diem_') ? 'desc' : 'asc');
    }
  };

  const renderSortIndicator = (key) => {
    if (sortKey !== key) {
      return <span style={{ opacity: 0.35, marginLeft: '4px', fontSize: '0.72rem' }}>↕</span>;
    }
    return (
      <span style={{ color: '#8b5cf6', marginLeft: '4px', fontSize: '0.78rem', fontWeight: 800 }}>
        {sortOrder === 'asc' ? '▲' : '▼'}
      </span>
    );
  };

  const isDualMetric = filterInfo?.metric === 'ton_su_co_tk';
  const effectiveMetric = isDualMetric
    ? (dualTab === 'qlctkt' ? 'ton_tk' : 'ton_su_co')
    : (filterInfo?.metric || 'total');

  // Query drilldown tasks
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['codinh-drilldown-tasks', filterInfo, effectiveMetric, searchTerm, sortKey, sortOrder],
    queryFn: () => {
      return codinhApi.getDrilldownTasks({
        report: filterInfo.report || undefined,
        category_id: filterInfo.categoryId || undefined,
        month: filterInfo.month || undefined,
        date: filterInfo.date || undefined,
        metric: effectiveMetric,
        sub_metric: isDualMetric ? (dualTab === 'qlctkt' ? 'ton_tk' : 'ton_su_co') : undefined,
        filter_type: filterInfo.filterType || undefined,
        filter_id: filterInfo.filterId || undefined,
        target_name: filterInfo.targetName || undefined,
        search: searchTerm.trim() || undefined,
        sort_by: sortKey,
        sort_order: sortOrder,
        page: 1,
        page_size: 20000,
      });
    },
    enabled: Boolean(isOpen && filterInfo),
    keepPreviousData: true,
  });

  const isQlctkt = Boolean(
    data?.source === 'qlctkt' ||
    filterInfo?.report === 'qlctkt_trien_khai' ||
    filterInfo?.report === 'ton_tk_theo_ngay' ||
    filterInfo?.report === 'nghiem_thu_theo_ngay' ||
    effectiveMetric === 'ton_tk' ||
    effectiveMetric === 'nghiem_thu_n'
  );
  const isTongHopSuCo = Boolean(
    !isQlctkt &&
    (filterInfo?.report === 'tong_hop_su_co' || data?.report === 'tong_hop_su_co')
  );
  const isBlockOverdueMetric = effectiveMetric === 'qua_han_block_3h' || effectiveMetric === 'qua_han_block_12h';

  if (!isOpen || !filterInfo) return null;

  const total = data?.total_items || data?.total || 0;
  const items = data?.items || [];
  const totalCabinets = items.reduce((acc, t) => acc + (t.total_cabinets || 0), 0);

  // Export XLSX
  const handleExportCSV = async () => {
    if (!items.length) return;
    if (isQlctkt) {
      const headers = [
        'STT',
        'Task ID',
        'Dịch vụ',
        'Loại yêu cầu',
        'Account',
        'Tên khách hàng',
        'Địa chỉ lắp đặt',
        'Tổ Đội (file)',
        'Nhân viên thực hiện',
        'Trạm',
        'Tiến độ',
        'Ngày tạo',
        'Ngày kết thúc thực tế',
        'Số giờ tồn',
        ...(isBlockOverdueMetric ? ['Block quá hạn', 'TG tồn tính (h)', 'Gói cước', 'Nhóm ưu tiên'] : []),
        'Trạng thái GPON',
        'Tích hẹn',
        'Ghi chú đầu mối',
        'Lý do tích hủy',
        'CMTASKTYPENAME',
      ];
      const rows = items.map((t, idx) => [
        idx + 1,
        t.task_id || '',
        t.dich_vu || '',
        t.loai_yeu_cau || '',
        t.account || '',
        t.ten_khach_hang || '',
        t.dia_chi_lap_dat || '',
        t.to_doi_raw || '',
        t.nv_thuc_hien || '',
        t.tram || '',
        t.tien_do || '',
        t.ngay_tao || '',
        t.ngay_ket_thuc_thuc_te || '',
        t.so_gio_ton ?? '',
        ...(isBlockOverdueMetric ? [t.block_qua_han ?? '', t.tg_ton_tinh ?? '', t.goi_cuoc || '', t.muc_do_uu_tien || ''] : []),
        t.trang_thai_gpon || '',
        t.tich_hen || '',
        t.ghi_chu_dau_moi || '',
        t.ly_do_tich_huy || '',
        t.cmtasktypename || '',
      ]);
      const fileBase = `ChiTiet_QLCTKT_${filterInfo.targetName || 'ToanMang'}_${filterInfo.metric || 'All'}`.replace(/[\s/\\:]/g, '_');
      await exportSingleSheetXlsx(fileBase, 'Chi tiết QLCTKT', headers, rows);
      return;
    }
    const headers = isTongHopSuCo
      ? [
          'STT',
          'Mã công việc',
          'Thời gian tồn (H)',
          'Account',
          'Nội dung công việc',
          'Mô tả/Ghi chú',
          'Trạng thái WO',
          'Nhóm/Cụm',
          'Nhân viên thực hiện',
          'Yêu cầu kết thúc',
          'Thời gian còn lại (H)',
          'Tổng tủ THC',
          'Tủ THC đã xong',
          'Chi tiết tủ con'
        ]
      : [
          'STT',
          'Mã công việc',
          'Mã trạm',
          'Loại công việc',
          'Nội dung công việc',
          'Mô tả/Ghi chú',
          'Trạng thái WO',
          'Nhóm/Cụm',
          'Nhân viên thực hiện',
          'Yêu cầu kết thúc',
          'Thời gian còn lại (H)',
          'Tổng tủ THC',
          'Tủ THC đã xong',
          'Chi tiết tủ con'
        ];

    const rows = items.map((t, idx) => {
      const cabStr = (t.cabinets || [])
        .map((c) => `${c.ma_doi_tuong} (${c.trang_thai_thc})`)
        .join('; ');
      return [
        idx + 1,
        t.ma_cong_viec || '',
        isTongHopSuCo ? (t.thoi_gian_ton_hours ?? '') : (t.station_code || ''),
        isTongHopSuCo ? (t.account || '') : (t.loai_cong_viec || ''),
        t.noi_dung_cong_viec || '',
        t.ghi_chu || '',
        t.trang_thai || '',
        formatGroupName(t.group_name),
        t.employee_assigned_name || '',
        formatDateTime(t.thoi_diem_yeu_cau_ket_thuc),
        t.thoi_gian_con_lai ?? '',
        t.total_cabinets || 0,
        t.completed_cabinets || 0,
        cabStr
      ];
    });

    const fileBase = `ChiTiet_CDBR_${filterInfo.targetName || 'ToanMang'}_${filterInfo.metric || 'All'}`.replace(/[\s/\\:]/g, '_');
    await exportSingleSheetXlsx(fileBase, 'Chi tiết CĐBR', headers, rows);
  };

  return (
    <div
      className="modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 1050,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.2s ease-out'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-container"
        style={{
          width: '95vw',
          maxWidth: '1440px',
          height: '92vh',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--bg-primary)',
          borderRadius: 'var(--radius-xl)',
          boxShadow: 'var(--shadow-2xl)',
          overflow: 'hidden',
          border: '1px solid var(--border-color)',
        }}
      >
        {/* Responsive mobile style for cabinet viewer */}
        <style>{`
          @media (max-width: 768px) {
            .cabinet-viewer-sheet {
              max-height: 94vh !important;
              border-bottom-left-radius: 0 !important;
              border-bottom-right-radius: 0 !important;
              position: fixed !important;
              bottom: 0 !important;
              left: 0 !important;
              right: 0 !important;
              margin: 0 !important;
              width: 100% !important;
              max-width: 100% !important;
            }
            .cabinet-grid-container {
              grid-template-columns: 1fr !important;
            }
            .expanded-cabinet-box {
              left: 0 !important;
              max-width: calc(100vw - 28px) !important;
              padding: 8px 10px !important;
            }
          }
        `}</style>

        {/* MODAL HEADER */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--border-color)',
            background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.08) 0%, rgba(59, 130, 246, 0.04) 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="badge badge-purple" style={{ fontSize: '0.74rem', fontWeight: 800 }}>
                <Cable size={12} /> CHI TIẾT CỐ ĐỊNH BĂNG RỘNG
              </span>
              <span className="badge badge-neutral" style={{ fontSize: '0.74rem', fontWeight: 700 }}>
                {filterInfo.reportTitle || filterInfo.categoryName || 'Báo Cáo CĐBR'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                {filterInfo.targetName
                  ? filterInfo.filterType === 'employee'
                    ? getUserFullName(filterInfo.targetName)
                    : formatGroupName(filterInfo.targetName)
                  : 'Toàn Bộ Hệ Thống CĐBR'}
              </h3>
              <span
                style={{
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  color: '#8b5cf6',
                  background: 'rgba(139, 92, 246, 0.12)',
                  padding: '2px 10px',
                  borderRadius: 'var(--radius-full)',
                }}
              >
                Chỉ tiêu: {getMetricLabel(filterInfo.metric)}
              </span>
            </div>
          </div>

          {/* Close & Stats badges */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="badge" style={{ fontSize: '0.82rem', padding: '6px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
              {isQlctkt ? 'Task' : 'WO'}: <strong style={{ marginLeft: '4px', color: '#8b5cf6' }}>{total.toLocaleString()}</strong>
            </span>
            {totalCabinets > 0 && (
              <span className="badge badge-purple" style={{ fontSize: '0.82rem', padding: '6px 12px' }}>
                Tủ THC: <strong style={{ marginLeft: '4px' }}>{totalCabinets.toLocaleString()}</strong>
              </span>
            )}
            <button
              onClick={onClose}
              className="btn btn-outline"
              style={{
                width: '34px',
                height: '34px',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '50%',
              }}
              title="Đóng (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* DUAL TABS CHO TON_SU_CO_TK */}
        {isDualMetric && (
          <div
            style={{
              padding: '8px 20px',
              borderBottom: '1px solid var(--border-color)',
              background: 'var(--bg-tertiary)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Xem theo nguồn:
            </span>
            <button
              type="button"
              className={`btn ${dualTab === 'gnoc' ? 'btn-primary' : 'btn-outline'}`}
              style={{
                padding: '4px 14px',
                fontSize: '0.8rem',
                fontWeight: 700,
                height: '28px',
                background: dualTab === 'gnoc' ? '#8b5cf6' : undefined,
                borderColor: dualTab === 'gnoc' ? '#8b5cf6' : undefined,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
              onClick={() => setDualTab('gnoc')}
            >
              <span>⚡ Tồn Sự Cố (GNOC)</span>
            </button>
            <button
              type="button"
              className={`btn ${dualTab === 'qlctkt' ? 'btn-primary' : 'btn-outline'}`}
              style={{
                padding: '4px 14px',
                fontSize: '0.8rem',
                fontWeight: 700,
                height: '28px',
                background: dualTab === 'qlctkt' ? '#8b5cf6' : undefined,
                borderColor: dualTab === 'qlctkt' ? '#8b5cf6' : undefined,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
              onClick={() => setDualTab('qlctkt')}
            >
              <span>🛠️ Tồn TK (QLCTKT)</span>
            </button>
          </div>
        )}

        {/* TOOLBAR: SEARCH & EXCEL */}
        <div
          style={{
            padding: '10px 20px',
            borderBottom: '1px solid var(--border-color)',
            background: 'var(--bg-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          {/* Search box */}
          <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              type="text"
              className="form-control"
              placeholder={isTongHopSuCo ? "Tìm mã WO, Account, nội dung..." : "Tìm mã WO, mã trạm, mã tủ THC..."}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                paddingLeft: '32px',
                paddingRight: '24px',
                fontSize: '0.82rem',
                height: '34px',
                width: '100%',
              }}
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  padding: 0,
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              className="btn btn-outline"
              onClick={handleExportCSV}
              disabled={items.length === 0}
              style={{ gap: '6px', fontSize: '0.82rem', height: '34px', padding: '0 14px' }}
              title="Xuất file CSV/Excel chi tiết"
            >
              <Download size={14} /> Xuất Excel ({items.length})
            </button>
          </div>
        </div>

        {/* MODAL BODY TABLE */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            position: 'relative',
            background: 'var(--bg-primary)',
          }}
        >
          {isLoading ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-muted)' }}>
              <div className="spin" style={{ display: 'inline-block', marginBottom: '10px' }}>
                <Clock size={28} style={{ color: '#8b5cf6' }} />
              </div>
              <p style={{ fontSize: '0.9rem', fontWeight: 600 }}>Đang tải danh sách công việc chi tiết CĐBR...</p>
            </div>
          ) : items.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '10px', color: 'var(--text-muted)', padding: '40px' }}>
              <AlertCircle size={40} style={{ opacity: 0.4 }} />
              <p style={{ fontSize: '0.95rem', fontWeight: 600 }}>Không tìm thấy công việc nào phù hợp với bộ lọc</p>
              {searchTerm && (
                <button className="btn btn-outline" onClick={() => setSearchTerm('')} style={{ fontSize: '0.8rem', padding: '4px 12px' }}>
                  Xóa từ khóa tìm kiếm
                </button>
              )}
            </div>
          ) : (
            <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
              <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-tertiary)' }}>
                {isQlctkt ? (
                  <tr>
                    <th style={{ width: '38px', minWidth: '38px', whiteSpace: 'nowrap' }}>STT</th>
                    <th onClick={() => handleSort('task_id')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Task ID {renderSortIndicator('task_id')}
                    </th>
                    <th onClick={() => handleSort('dich_vu')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Dịch vụ {renderSortIndicator('dich_vu')}
                    </th>
                    <th onClick={() => handleSort('loai_yeu_cau')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Loại yêu cầu {renderSortIndicator('loai_yeu_cau')}
                    </th>
                    <th onClick={() => handleSort('account')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Account {renderSortIndicator('account')}
                    </th>
                    <th onClick={() => handleSort('ten_khach_hang')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Tên khách hàng {renderSortIndicator('ten_khach_hang')}
                    </th>
                    <th style={{ whiteSpace: 'nowrap', textAlign: 'left', minWidth: '180px' }}>Địa chỉ lắp đặt</th>
                    <th onClick={() => handleSort('nv_thuc_hien')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' }}>
                      Nhân viên thực hiện {renderSortIndicator('nv_thuc_hien')}
                    </th>
                    <th onClick={() => handleSort('tien_do')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'center' }}>
                      Tiến độ {renderSortIndicator('tien_do')}
                    </th>
                    <th onClick={() => handleSort('ngay_tao')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'center' }}>
                      Ngày tạo {renderSortIndicator('ngay_tao')}
                    </th>
                    <th onClick={() => handleSort('ngay_ket_thuc_thuc_te')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'center' }}>
                      Ngày KT thực tế {renderSortIndicator('ngay_ket_thuc_thuc_te')}
                    </th>
                    <th onClick={() => handleSort('so_gio_ton')} style={{ cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'right' }}>
                      Số giờ tồn {renderSortIndicator('so_gio_ton')}
                    </th>
                    {isBlockOverdueMetric && (
                      <>
                        <th style={{ whiteSpace: 'nowrap', textAlign: 'right', color: 'var(--danger-dark)' }}>
                          Block quá hạn
                        </th>
                        <th style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                          TG tồn tính (h)
                        </th>
                      </>
                    )}
                    <th style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>Trạng thái GPON</th>
                    <th style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>Tích hẹn</th>
                    <th style={{ whiteSpace: 'nowrap', textAlign: 'left', minWidth: '160px' }}>Ghi chú đầu mối</th>
                    <th style={{ whiteSpace: 'nowrap', textAlign: 'left', minWidth: '150px' }}>Lý do tích hủy</th>
                  </tr>
                ) : (
                  <tr>
                    <th style={{ width: '38px', minWidth: '38px', whiteSpace: 'nowrap' }}>STT</th>
                    
                    <th
                      onClick={() => handleSort('ma_cong_viec')}
                      style={{ width: '135px', minWidth: '130px', textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Mã công việc"
                    >
                      Mã công việc {renderSortIndicator('ma_cong_viec')}
                    </th>

                    {isTongHopSuCo ? (
                      <th
                        onClick={() => handleSort('thoi_gian_ton')}
                        style={{ width: '100px', minWidth: '95px', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                        title="Thời gian hiện tại trừ thời điểm bắt đầu thực hiện"
                      >
                        Thời gian tồn {renderSortIndicator('thoi_gian_ton')}
                      </th>
                    ) : (
                      <th
                        onClick={() => handleSort('station_code')}
                        style={{ width: '85px', minWidth: '85px', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                        title="Nhấn để sắp xếp theo Mã trạm"
                      >
                        Mã trạm {renderSortIndicator('station_code')}
                      </th>
                    )}

                    {isTongHopSuCo ? (
                      <th
                        onClick={() => handleSort('account')}
                        style={{ minWidth: '165px', maxWidth: '220px', textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                        title="Nhấn để sắp xếp theo Account"
                      >
                        Account {renderSortIndicator('account')}
                      </th>
                    ) : (
                      <th
                        onClick={() => handleSort('loai_cong_viec')}
                        style={{ minWidth: '160px', maxWidth: '220px', textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                        title="Nhấn để sắp xếp theo Loại công việc"
                      >
                        Loại công việc {renderSortIndicator('loai_cong_viec')}
                      </th>
                    )}

                    <th
                      onClick={() => handleSort('noi_dung_cong_viec')}
                      style={{ minWidth: '220px', maxWidth: '320px', textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Nội dung"
                    >
                      Nội dung công việc {renderSortIndicator('noi_dung_cong_viec')}
                    </th>

                    <th
                      onClick={() => handleSort('trang_thai')}
                      style={{ width: '105px', minWidth: '95px', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Trạng thái"
                    >
                      Trạng thái {renderSortIndicator('trang_thai')}
                    </th>

                    <th
                      style={{ width: '130px', minWidth: '115px', whiteSpace: 'nowrap', background: 'rgba(139, 92, 246, 0.1)', color: '#8b5cf6' }}
                      title="Tủ cáp (THC) con đối chiếu theo WO"
                    >
                      Tủ Cáp (THC)
                    </th>

                    <th
                      onClick={() => handleSort('employee_assigned_name')}
                      style={{ width: '150px', minWidth: '130px', textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Nhân viên"
                    >
                      Họ và tên {renderSortIndicator('employee_assigned_name')}
                    </th>

                    <th
                      onClick={() => handleSort('group_name')}
                      style={{ width: '1%', whiteSpace: 'nowrap', textAlign: 'center', padding: '6px 8px', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Nhóm"
                    >
                      Cụm / Nhóm {renderSortIndicator('group_name')}
                    </th>

                    <th
                      onClick={() => handleSort('thoi_diem_yeu_cau_ket_thuc')}
                      style={{ width: '140px', minWidth: '135px', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Yêu cầu kết thúc"
                    >
                      Yêu cầu kết thúc {renderSortIndicator('thoi_diem_yeu_cau_ket_thuc')}
                    </th>

                    <th
                      onClick={() => handleSort('thoi_gian_con_lai')}
                      style={{ width: '90px', minWidth: '85px', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}
                      title="Nhấn để sắp xếp theo Thời gian còn lại"
                    >
                      Còn lại (H) {renderSortIndicator('thoi_gian_con_lai')}
                    </th>

                    <th style={{ width: '85px', minWidth: '80px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      Thao tác
                    </th>
                  </tr>
                )}
              </thead>
              <tbody>
                {isQlctkt ? (
                  items.map((t, idx) => (
                    <tr
                      key={t.task_id || idx}
                      className="excel-row"
                      style={{ background: idx % 2 === 0 ? 'var(--bg-secondary)' : 'var(--bg-tertiary)' }}
                    >
                      <td className="cell-num" style={{ width: '38px', color: 'var(--text-muted)' }}>{idx + 1}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#8b5cf6', whiteSpace: 'nowrap' }}>{t.task_id}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{t.dich_vu || '--'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{t.loai_yeu_cau || '--'}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>{t.account || '--'}</td>
                      <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{t.ten_khach_hang || '--'}</td>
                      <td style={{ maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.dia_chi_lap_dat}>{t.dia_chi_lap_dat || '--'}</td>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--brand-primary)' }}>{t.nv_thuc_hien || '--'}</td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <span className={`badge ${t.tien_do === 'Kết thúc' ? 'badge-success' : t.tien_do === 'Cập nhật hồ sơ' ? 'badge-neutral' : 'badge-warning'}`} style={{ fontSize: '0.74rem' }}>
                          {t.tien_do}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', fontSize: '0.78rem' }}>{t.ngay_tao || '--'}</td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', fontSize: '0.78rem' }}>{t.ngay_ket_thuc_thuc_te || '--'}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 700, color: (t.so_gio_ton || 0) > 0 ? '#ef4444' : 'var(--text-primary)' }}>
                        {t.so_gio_ton !== null && t.so_gio_ton !== undefined ? Number(t.so_gio_ton).toFixed(1) : '--'}
                      </td>
                      {isBlockOverdueMetric && (
                        <>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 800, color: '#ef4444' }}>
                            {t.block_qua_han !== null && t.block_qua_han !== undefined ? t.block_qua_han : '--'}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                            {t.tg_ton_tinh !== null && t.tg_ton_tinh !== undefined ? Number(t.tg_ton_tinh).toFixed(2) : '--'}
                          </td>
                        </>
                      )}
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <span className={`badge ${t.is_duong_day_moi ? 'badge-purple' : 'badge-neutral'}`} style={{ fontSize: '0.72rem' }}>
                          {t.trang_thai_gpon || '--'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <span className={`badge ${t.is_tich_hen_ok ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: '0.72rem' }}>
                          {t.tich_hen || '--'}
                        </span>
                      </td>
                      <td style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: t.is_huy ? '#ef4444' : 'inherit' }} title={t.ghi_chu_dau_moi}>
                        {t.is_huy && <span style={{ fontWeight: 800, color: '#ef4444', marginRight: '4px' }}>[HỦY]</span>}
                        {t.ghi_chu_dau_moi || '--'}
                      </td>
                      <td style={{ maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: t.ly_do_tich_huy ? '#ef4444' : 'inherit' }} title={t.ly_do_tich_huy}>
                        {t.ly_do_tich_huy || '--'}
                      </td>
                    </tr>
                  ))
                ) : (
                  items.map((t, idx) => {
                    const isOverdue = t.is_overdue;
                    const isExpanded = expandedWos[t.ma_cong_viec];
                  const hasCabs = (t.cabinets && t.cabinets.length > 0);
                  const isAllCabsDone = hasCabs && t.completed_cabinets === t.total_cabinets;

                  return (
                    <React.Fragment key={t.ma_cong_viec}>
                      <tr
                        className="excel-row"
                        style={{
                          background: idx % 2 === 0 ? 'var(--bg-secondary)' : 'var(--bg-tertiary)',
                        }}
                      >
                        {/* STT */}
                        <td className="cell-num" style={{ width: '38px', color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </td>

                        {/* Mã công việc */}
                        <td
                          style={{
                            whiteSpace: 'nowrap',
                            fontWeight: 700,
                            fontFamily: 'var(--font-mono)',
                            color: isOverdue ? 'var(--danger-dark)' : '#8b5cf6',
                            cursor: 'pointer',
                          }}
                          title={`Nhấn để xem chi tiết đầy đủ của WO: ${t.ma_cong_viec}`}
                          onClick={() => onSelectTask && onSelectTask(t)}
                        >
                          {t.ma_cong_viec}
                        </td>

                        {/* Mã trạm / Thời gian tồn */}
                        {isTongHopSuCo ? (
                          <td
                            className="cell-num"
                            style={{
                              whiteSpace: 'nowrap',
                              fontWeight: 700,
                              fontFamily: 'var(--font-mono)',
                              color: (t.thoi_gian_ton_hours || 0) > 24 ? 'var(--danger-dark)' : 'var(--text-primary)',
                            }}
                            title={t.thoi_diem_bat_dau_thuc_hien ? `Bắt đầu: ${t.thoi_diem_bat_dau_thuc_hien}` : ''}
                          >
                            {t.thoi_gian_ton_hours !== null && t.thoi_gian_ton_hours !== undefined
                              ? `${Number(t.thoi_gian_ton_hours).toFixed(1)}h`
                              : '--'}
                          </td>
                        ) : (
                          <td className="cell-num" style={{ whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                            {t.station_code ? (
                              <span className="badge badge-neutral" style={{ fontSize: '0.72rem', padding: '1px 6px' }}>
                                {t.station_code}
                              </span>
                            ) : '--'}
                          </td>
                        )}

                        {/* Loại công việc / Account */}
                        {isTongHopSuCo ? (
                          <td
                            style={{
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '220px',
                              fontFamily: 'var(--font-mono)',
                              fontWeight: 600,
                              color: 'var(--brand-primary)',
                            }}
                            title={t.account || ''}
                          >
                            {t.account || '--'}
                          </td>
                        ) : (
                          <td
                            style={{
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '220px',
                            }}
                            title={t.loai_cong_viec}
                          >
                            {t.loai_cong_viec || '--'}
                          </td>
                        )}

                        {/* Nội dung công việc */}
                        <td
                          style={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '300px',
                          }}
                          title={t.noi_dung_cong_viec}
                        >
                          {t.noi_dung_cong_viec || '--'}
                        </td>

                        {/* Trạng thái WO */}
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          <span
                            className={`badge ${getStatusBadgeClass(t.trang_thai)}`}
                            style={{ fontSize: '0.74rem', padding: '2px 8px', fontWeight: 700 }}
                          >
                            {t.trang_thai}
                          </span>
                        </td>

                        {/* Tủ Cáp (THC) Status & Expand button */}
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          {hasCabs ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                onClick={() => setSelectedCabinetWo(t)}
                                className={`badge ${isAllCabsDone ? 'badge-success' : 'badge-purple'}`}
                                style={{
                                  fontSize: '0.72rem',
                                  padding: '2px 7px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  border: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                }}
                                title="Nhấn xem popup danh sách tủ con (không bị che)"
                              >
                                <Layers size={11} />
                                {t.completed_cabinets}/{t.total_cabinets} Xong
                              </button>
                              <button
                                onClick={() => toggleExpand(t.ma_cong_viec)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  color: '#8b5cf6',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                }}
                                title={isExpanded ? 'Thu gọn tủ inline' : 'Xem tủ ngay bên dưới'}
                              >
                                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>--</span>
                          )}
                        </td>

                        {/* Nhân viên */}
                        <td
                          style={{
                            whiteSpace: 'nowrap',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                          }}
                          title={t.employee_username ? `User: ${t.employee_username}` : ''}
                        >
                          {t.employee_assigned_name}
                        </td>

                        {/* Nhóm / Cụm */}
                        <td style={{ width: '1%', whiteSpace: 'nowrap', textAlign: 'center', padding: '3px 8px' }}>
                          <span className="badge" style={{ fontSize: '0.72rem', background: 'var(--bg-tertiary)', padding: '2px 6px' }}>
                            {formatGroupName(t.group_name)}
                          </span>
                        </td>

                        {/* Yêu cầu kết thúc */}
                        <td className="cell-num" style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                          {formatDateTime(t.thoi_diem_yeu_cau_ket_thuc)}
                        </td>

                        {/* Thời gian còn lại */}
                        <td
                          className="cell-num"
                          style={{
                            whiteSpace: 'nowrap',
                            fontWeight: 700,
                            fontFamily: 'var(--font-mono)',
                            color: isOverdue ? 'var(--danger-dark)' : 'var(--text-secondary)',
                          }}
                        >
                          {t.thoi_gian_con_lai !== null && t.thoi_gian_con_lai !== undefined
                            ? Number(t.thoi_gian_con_lai).toFixed(1)
                            : '--'}
                        </td>

                        {/* Thao tác Chi tiết */}
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap', padding: '2.5px 6px' }}>
                          <button
                            className="btn btn-outline"
                            onClick={() => onSelectTask && onSelectTask(t)}
                            title="Xem chi tiết đầy đủ, lịch sử và ghi chú WO"
                            style={{
                              padding: '2px 8px',
                              fontSize: '0.72rem',
                              height: '24px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Eye size={12} />
                            Chi tiết
                          </button>
                        </td>
                      </tr>

                      {/* EXPANDED ROW: CHILD CABINETS THC */}
                      {isExpanded && hasCabs && (
                        <tr style={{ background: 'rgba(139, 92, 246, 0.04)' }}>
                          <td colSpan={20} style={{ padding: '8px 12px' }}>
                            <div
                              className="expanded-cabinet-box"
                              style={{
                                position: 'sticky',
                                left: '8px',
                                maxWidth: 'min(94vw, 1050px)',
                                width: 'fit-content',
                                minWidth: 'min(100%, 300px)',
                                border: '1.5px solid #8b5cf6',
                                borderRadius: 'var(--radius-md)',
                                background: 'var(--bg-secondary)',
                                padding: '12px 14px',
                                boxShadow: '0 6px 20px rgba(0, 0, 0, 0.16)',
                                zIndex: 10,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <Layers size={14} style={{ color: '#8b5cf6' }} />
                                  <strong style={{ fontSize: '0.84rem', color: '#8b5cf6' }}>
                                    Danh Sách Tủ Cáp THC Con ({t.cabinets.length} tủ) của WO: {t.ma_cong_viec}
                                  </strong>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  onClick={() => setSelectedCabinetWo(t)}
                                  style={{ fontSize: '0.72rem', padding: '3px 10px', height: '26px', borderColor: '#8b5cf6', color: '#8b5cf6', gap: '4px', fontWeight: 700 }}
                                >
                                  <Eye size={12} /> Xem Dạng Popup (100% Không Bị Che)
                                </button>
                              </div>

                              <div className="cabinet-grid-container" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '8px' }}>
                                {t.cabinets.map((cab, cIdx) => (
                                  <div
                                    key={cab.id || cIdx}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      padding: '6px 10px',
                                      borderRadius: 'var(--radius-sm)',
                                      border: '1px solid var(--border-color)',
                                      background: cab.is_completed ? 'rgba(16, 185, 129, 0.06)' : 'var(--bg-tertiary)',
                                      fontSize: '0.78rem',
                                    }}
                                  >
                                    <div>
                                      <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                                        {cab.ma_doi_tuong}
                                      </strong>
                                      {cab.ma_tram && (
                                        <span style={{ marginLeft: '6px', color: 'var(--text-muted)' }}>
                                          [{cab.ma_tram}]
                                        </span>
                                      )}
                                    </div>
                                    <span
                                      className={`badge ${cab.is_completed ? 'badge-success' : 'badge-warning'}`}
                                      style={{ fontSize: '0.68rem', padding: '2px 6px', fontWeight: 700 }}
                                    >
                                      {cab.trang_thai_thc}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                }) )}
              </tbody>
            </table>
          )}
        </div>

        {/* 6. POPUP XEM TỦ CHUYÊN DỤNG (100% KHÔNG BỊ CHE KHUẤT) */}
        {selectedCabinetWo && (
          <div
            className="modal-overlay"
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.72)',
              backdropFilter: 'blur(4px)',
              zIndex: 1300,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '14px',
              animation: 'fadeIn 0.15s ease-out',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedCabinetWo(null);
            }}
          >
            <div
              className="cabinet-viewer-sheet"
              style={{
                width: '100%',
                maxWidth: '680px',
                maxHeight: '88vh',
                backgroundColor: 'var(--bg-primary)',
                borderRadius: 'var(--radius-xl)',
                boxShadow: 'var(--shadow-2xl)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                animation: 'slideUp 0.2s ease-out',
              }}
            >
              {/* Header */}
              <div
                style={{
                  padding: '14px 18px',
                  borderBottom: '1px solid var(--border-color)',
                  background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.12) 0%, rgba(59, 130, 246, 0.05) 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: 'rgba(139, 92, 246, 0.18)',
                      color: '#8b5cf6',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Layers size={18} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                      Danh Sách Tủ Cáp THC ({selectedCabinetWo.cabinets?.length || 0} tủ)
                    </h3>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <span>Mã WO: <strong style={{ fontFamily: 'var(--font-mono)', color: '#8b5cf6' }}>{selectedCabinetWo.ma_cong_viec}</strong></span>
                      {selectedCabinetWo.station_code && <span>• Trạm: <strong>{selectedCabinetWo.station_code}</strong></span>}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCabinetWo(null)}
                  className="btn-icon"
                  style={{ width: '32px', height: '32px', borderRadius: '50%', flexShrink: 0 }}
                  title="Đóng popup xem tủ"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Progress Summary Bar */}
              <div
                style={{
                  padding: '8px 18px',
                  background: 'var(--bg-tertiary)',
                  borderBottom: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="badge badge-success" style={{ fontWeight: 700 }}>
                    Đã Xong: {selectedCabinetWo.completed_cabinets || 0}
                  </span>
                  <span className="badge badge-warning" style={{ fontWeight: 700 }}>
                    Chưa Xong: {(selectedCabinetWo.total_cabinets || 0) - (selectedCabinetWo.completed_cabinets || 0)}
                  </span>
                </div>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
                  Tiến độ tủ: <strong style={{ color: '#8b5cf6' }}>{selectedCabinetWo.total_cabinets > 0 ? Math.round(((selectedCabinetWo.completed_cabinets || 0) / selectedCabinetWo.total_cabinets) * 100) : 0}%</strong>
                </span>
              </div>

              {/* Body: Danh sách tủ */}
              <div
                style={{
                  padding: '14px 18px',
                  overflowY: 'auto',
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                {(!selectedCabinetWo.cabinets || selectedCabinetWo.cabinets.length === 0) ? (
                  <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--text-muted)' }}>
                    <Layers size={36} style={{ opacity: 0.35, marginBottom: '8px' }} />
                    <p style={{ fontSize: '0.88rem' }}>Không có dữ liệu tủ THC nào liên kết với WO này</p>
                  </div>
                ) : (
                  selectedCabinetWo.cabinets.map((cab, idx) => {
                    const isCopied = copiedCabId === cab.ma_doi_tuong;
                    return (
                      <div
                        key={cab.id || idx}
                        style={{
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-lg)',
                          border: cab.is_completed ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border-color)',
                          background: cab.is_completed ? 'rgba(16, 185, 129, 0.04)' : 'var(--bg-secondary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>#{idx + 1}</span>
                            <strong
                              style={{
                                fontSize: '0.9rem',
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--text-primary)',
                                letterSpacing: '0.02em',
                              }}
                            >
                              {cab.ma_doi_tuong}
                            </strong>
                            {cab.ma_tram && (
                              <span className="badge badge-neutral" style={{ fontSize: '0.7rem', padding: '1px 6px' }}>
                                Trạm: {cab.ma_tram}
                              </span>
                            )}
                          </div>

                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                            {cab.tinh && <span>Tỉnh: {cab.tinh}</span>}
                            {cab.khu_vuc && <span>Khu vực: {cab.khu_vuc}</span>}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => handleCopyCabinet(cab.ma_doi_tuong)}
                            title="Sao chép mã tủ"
                            style={{ width: '28px', height: '28px', borderRadius: '6px' }}
                          >
                            {isCopied ? <CheckCircle2 size={14} style={{ color: 'var(--success)' }} /> : <Copy size={13} />}
                          </button>

                          <span
                            className={`badge ${cab.is_completed ? 'badge-success' : 'badge-warning'}`}
                            style={{ fontSize: '0.72rem', padding: '3px 8px', fontWeight: 700 }}
                          >
                            {cab.trang_thai_thc}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div
                style={{
                  padding: '10px 18px',
                  borderTop: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  display: 'flex',
                  justifyContent: 'flex-end',
                }}
              >
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setSelectedCabinetWo(null)}
                  style={{ padding: '6px 16px', fontSize: '0.82rem' }}
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

