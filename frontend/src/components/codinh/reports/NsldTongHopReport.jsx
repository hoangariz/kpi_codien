import React, { useState, useMemo } from 'react';
import { Calendar, Clock, AlertTriangle } from 'lucide-react';
import LevelTable from '../shared/LevelTable';

/**
 * Thẻ KPI mini cho bảng Năng suất lao động
 */
export function getNsldTongHopCardKpis(summary = {}) {
  return [
    { label: 'Tồn Tác Vụ', value: summary.ton_tac_vu || 0, color: 'warning' },
    { label: 'Tồn TK', value: (summary.ton_tk_dd || 0) + (summary.ton_tk_ldtb || 0), color: 'primary' },
    { label: 'WO+TK Ngày', value: (summary.wo_gnoc || 0) + (summary.tk_dd || 0) + (summary.tk_ldtb || 0), color: 'success' },
    { label: 'NSLĐ', value: summary.nsld ?? '—', color: 'purple' },
  ];
}

const baseThStyle = {
  whiteSpace: 'normal',
  wordBreak: 'normal',
  overflowWrap: 'break-word',
  textAlign: 'center',
  lineHeight: '1.15',
  fontSize: '0.68rem',
  padding: '4px 3px',
  boxSizing: 'border-box',
  verticalAlign: 'middle',
};

const SECTION_BORDER = '2px solid rgba(139, 92, 246, 0.25)';

export function buildNsldTongHopColumns(selectedDate = '') {
  let dayStr = 'n';
  if (selectedDate && selectedDate.includes('-')) {
    const parts = selectedDate.split('-');
    if (parts.length === 3) dayStr = parseInt(parts[2], 10) || parts[2];
  }

  return [
    {
      key: 'so_nv',
      label: 'Số NV',
      align: 'right',
      width: '48px',
      sortable: true,
      tooltip: 'Số nhân viên active của Đội/Cụm (Nhân viên = 1; Chưa phân đội = 0)',
      headerStyle: {
        ...baseThStyle,
        width: '48px',
        minWidth: '44px',
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 'ton_tac_vu',
      label: 'Tồn tác vụ',
      exportLabel: 'Tồn tác vụ (Nhóm 1 GNOC)',
      align: 'right',
      width: '72px',
      variant: 'warning',
      drilldownMetric: 'ton_tac_vu',
      sortable: true,
      tooltip: 'Tổng tồn Nhóm 1 GNOC: Bảo dưỡng THC + ĐH Port Kém + Báo hỏng THC + Sự cố + SOC + HTDV',
      headerStyle: {
        ...baseThStyle,
        width: '72px',
        minWidth: '64px',
        background: 'rgba(245, 158, 11, 0.14)',
        color: 'var(--warning-dark)',
        fontWeight: 800,
        borderRight: SECTION_BORDER,
      },
      cellStyle: { borderRight: SECTION_BORDER, fontWeight: 700 },
    },
    {
      key: 'ton_tk_dd',
      label: 'Đường dây',
      exportLabel: 'Tồn TK - Đường dây',
      align: 'right',
      width: '68px',
      variant: 'primary',
      drilldownMetric: 'ton_tk_dd',
      sortable: true,
      tooltip: 'Tồn Triển khai Đường dây mới (từ Tổng Hợp TK)',
      headerStyle: {
        ...baseThStyle,
        width: '68px',
        minWidth: '60px',
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 'ton_tk_ldtb',
      label: 'LĐTB',
      exportLabel: 'Tồn TK - LĐTB',
      align: 'right',
      width: '64px',
      variant: 'cyan',
      drilldownMetric: 'ton_tk_ldtb',
      sortable: true,
      tooltip: 'Tồn Triển khai Lắp đặt thiết bị (từ Tổng Hợp TK)',
      headerStyle: {
        ...baseThStyle,
        width: '64px',
        minWidth: '58px',
        background: 'rgba(6, 182, 212, 0.10)',
        color: '#0891b2',
        borderRight: SECTION_BORDER,
      },
      cellStyle: { borderRight: SECTION_BORDER },
    },
    {
      key: 'tong_ton',
      label: 'Tổng tồn',
      exportLabel: 'Tổng tồn (= Tồn tác vụ + Tồn TK)',
      align: 'right',
      width: '74px',
      variant: 'danger',
      sortable: true,
      tooltip: 'Tổng tồn = Tồn tác vụ + Đường dây + LĐTB',
      headerStyle: {
        ...baseThStyle,
        width: '74px',
        minWidth: '66px',
        background: 'rgba(239, 68, 68, 0.12)',
        color: 'var(--danger-dark)',
        fontWeight: 800,
        borderRight: SECTION_BORDER,
      },
      cellStyle: { borderRight: SECTION_BORDER, fontWeight: 800 },
    },
    {
      key: 'wo_gnoc',
      label: 'wo gnoc',
      exportLabel: `NSLĐ - WO GNOC đóng ngày ${dayStr}`,
      align: 'right',
      width: '68px',
      variant: 'success',
      drilldownMetric: 'wo_gnoc',
      sortable: true,
      tooltip: `Tổng WO GNOC đã đóng trong ngày ${dayStr} của nhân viên thuộc /codinh`,
      headerStyle: {
        ...baseThStyle,
        width: '68px',
        minWidth: '60px',
        background: 'rgba(16, 185, 129, 0.10)',
        color: 'var(--success-dark)',
        fontWeight: 700,
      },
    },
    {
      key: 'tk_dd',
      label: 'đường dây',
      exportLabel: `NSLĐ - TK Đường dây ngày ${dayStr}`,
      align: 'right',
      width: '68px',
      variant: 'primary',
      drilldownMetric: 'tk_dd',
      sortable: true,
      tooltip: `Nghiệm thu TK Đường dây trong ngày ${dayStr} (từ Nghiệm thu theo ngày - cột ĐD)`,
      headerStyle: {
        ...baseThStyle,
        width: '68px',
        minWidth: '60px',
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 'tk_ldtb',
      label: 'lđtb',
      exportLabel: `NSLĐ - TK LĐTB ngày ${dayStr}`,
      align: 'right',
      width: '62px',
      variant: 'cyan',
      drilldownMetric: 'tk_ldtb',
      sortable: true,
      tooltip: `Nghiệm thu TK LĐTB trong ngày ${dayStr} (từ Nghiệm thu theo ngày - cột lđ)`,
      headerStyle: {
        ...baseThStyle,
        width: '62px',
        minWidth: '56px',
        background: 'rgba(6, 182, 212, 0.10)',
        color: '#0891b2',
      },
    },
    {
      key: 'nsld',
      label: 'NSLĐ',
      exportLabel: `NSLĐ TB ngày ${dayStr}`,
      align: 'right',
      width: '66px',
      variant: 'purple',
      isFloat: true,
      sortable: true,
      tooltip: `NSLĐ = (wo gnoc + đường dây + lđtb) / Số NV`,
      headerStyle: {
        ...baseThStyle,
        width: '66px',
        minWidth: '60px',
        background: 'rgba(139, 92, 246, 0.16)',
        color: '#7c3aed',
        fontWeight: 800,
      },
      cellStyle: { fontWeight: 800 },
    },
  ];
}

function buildMultiTierHeaderRows(selectedDate = '') {
  let dayStr = 'n';
  if (selectedDate && selectedDate.includes('-')) {
    const parts = selectedDate.split('-');
    if (parts.length === 3) dayStr = parseInt(parts[2], 10) || parts[2];
  }

  // Tier 1: Số NV | Tồn tác vụ | Tồn TK (2) | Tổng tồn | NSLĐ (4)
  const tier1 = [
    {
      key: 't1_so_nv',
      rowSpan: 3,
      colSpan: 1,
      label: 'Số NV',
      sortKey: 'so_nv',
      align: 'right',
      width: '48px',
      tooltip: 'Số nhân viên active (Đội/Cụm)',
      style: {
        ...baseThStyle,
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 't1_ton_tac_vu',
      rowSpan: 3,
      colSpan: 1,
      label: 'Tồn tác vụ',
      sortKey: 'ton_tac_vu',
      align: 'right',
      width: '72px',
      tooltip: 'Tổng tồn Nhóm 1 GNOC (Bảo dưỡng THC, ĐH Port Kém, Báo hỏng THC, Sự cố, SOC, HTDV)',
      style: {
        ...baseThStyle,
        background: 'rgba(245, 158, 11, 0.15)',
        color: 'var(--warning-dark)',
        fontWeight: 800,
        borderRight: SECTION_BORDER,
      },
    },
    {
      key: 't1_ton_tk',
      isGroup: true,
      rowSpan: 1,
      colSpan: 2,
      label: 'Tồn TK',
      tooltip: 'Tồn triển khai (từ Tổng Hợp TK)',
      style: {
        ...baseThStyle,
        background: 'rgba(59, 130, 246, 0.12)',
        color: 'var(--brand-primary)',
        fontWeight: 800,
        borderRight: SECTION_BORDER,
      },
    },
    {
      key: 't1_tong_ton',
      rowSpan: 3,
      colSpan: 1,
      label: 'Tổng tồn',
      sortKey: 'tong_ton',
      align: 'right',
      width: '74px',
      tooltip: 'Tổng tồn = Tồn tác vụ + Tồn TK (Đường dây + LĐTB)',
      style: {
        ...baseThStyle,
        background: 'rgba(239, 68, 68, 0.14)',
        color: 'var(--danger-dark)',
        fontWeight: 800,
        borderRight: SECTION_BORDER,
      },
    },
    {
      key: 't1_nsld',
      isGroup: true,
      rowSpan: 1,
      colSpan: 4,
      label: `NSLĐ (Ngày ${dayStr})`,
      tooltip: `Sản lượng hoàn thành ngày ${dayStr} và NSLĐ bình quân đầu người`,
      style: {
        ...baseThStyle,
        background: 'rgba(139, 92, 246, 0.16)',
        color: '#7c3aed',
        fontWeight: 800,
      },
    },
  ];

  // Tier 2: Đường dây | LĐTB | wo gnoc | TK (2) | NSLĐ
  const tier2 = [
    {
      key: 't2_ton_tk_dd',
      rowSpan: 2,
      colSpan: 1,
      label: 'Đường dây',
      sortKey: 'ton_tk_dd',
      align: 'right',
      width: '68px',
      tooltip: 'Tồn TK Đường dây mới (Tổng Hợp TK)',
      style: {
        ...baseThStyle,
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 't2_ton_tk_ldtb',
      rowSpan: 2,
      colSpan: 1,
      label: 'LĐTB',
      sortKey: 'ton_tk_ldtb',
      align: 'right',
      width: '64px',
      tooltip: 'Tồn TK LĐTB (Tổng Hợp TK)',
      style: {
        ...baseThStyle,
        background: 'rgba(6, 182, 212, 0.10)',
        color: '#0891b2',
        borderRight: SECTION_BORDER,
      },
    },
    {
      key: 't2_wo_gnoc',
      rowSpan: 2,
      colSpan: 1,
      label: 'wo gnoc',
      sortKey: 'wo_gnoc',
      align: 'right',
      width: '68px',
      tooltip: `Tổng WO GNOC đã đóng trong ngày ${dayStr} của nhân viên thuộc /codinh`,
      style: {
        ...baseThStyle,
        background: 'rgba(16, 185, 129, 0.12)',
        color: 'var(--success-dark)',
        fontWeight: 700,
      },
    },
    {
      key: 't2_tk',
      isGroup: true,
      rowSpan: 1,
      colSpan: 2,
      label: 'TK',
      tooltip: `Nghiệm thu triển khai ngày ${dayStr} (từ Nghiệm thu theo ngày)`,
      style: {
        ...baseThStyle,
        background: 'rgba(59, 130, 246, 0.12)',
        color: 'var(--brand-primary)',
        fontWeight: 800,
      },
    },
    {
      key: 't2_nsld',
      rowSpan: 2,
      colSpan: 1,
      label: 'NSLĐ',
      sortKey: 'nsld',
      align: 'right',
      width: '66px',
      tooltip: '(wo gnoc + đường dây + lđtb) / Số NV',
      style: {
        ...baseThStyle,
        background: 'rgba(139, 92, 246, 0.16)',
        color: '#7c3aed',
        fontWeight: 800,
      },
    },
  ];

  // Tier 3: đường dây | lđtb (under TK)
  const tier3 = [
    {
      key: 't3_tk_dd',
      rowSpan: 1,
      colSpan: 1,
      label: 'đường dây',
      sortKey: 'tk_dd',
      align: 'right',
      width: '68px',
      tooltip: `Nghiệm thu TK Đường dây ngày ${dayStr}`,
      style: {
        ...baseThStyle,
        background: 'rgba(59, 130, 246, 0.08)',
        color: 'var(--brand-primary)',
      },
    },
    {
      key: 't3_tk_ldtb',
      rowSpan: 1,
      colSpan: 1,
      label: 'lđtb',
      sortKey: 'tk_ldtb',
      align: 'right',
      width: '62px',
      tooltip: `Nghiệm thu TK LĐTB ngày ${dayStr}`,
      style: {
        ...baseThStyle,
        background: 'rgba(6, 182, 212, 0.10)',
        color: '#0891b2',
      },
    },
  ];

  return [tier1, tier2, tier3];
}

export default function NsldTongHopReport({
  statsData,
  selectedDate,
  onDateChange,
  onDrilldown,
  orgMetadata = {},
  emptyOrg = false,
  reportTitle = 'Năng suất lao động',
  lastUpdatedStr = null,
}) {
  const [level, setLevel] = useState('cluster');

  const activeDate = selectedDate || statsData?.selected_date || '';
  const columns = useMemo(() => buildNsldTongHopColumns(activeDate), [activeDate]);
  const multiTierHeaderRows = useMemo(() => buildMultiTierHeaderRows(activeDate), [activeDate]);

  const shiftDay = (dateStr, days) => {
    if (!dateStr || !dateStr.includes('-')) {
      const now = new Date();
      dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };

  const handleToday = () => {
    const now = new Date();
    let vnToday = '';
    try {
      vnToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
    } catch (e) {
      vnToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const available = statsData?.available_dates || [];
    const target = available.length > 0 && !available.includes(vnToday) ? available[0] : vnToday;
    if (onDateChange) onDateChange(target);
  };

  const rows =
    level === 'cluster'
      ? statsData?.by_cluster || []
      : level === 'team'
        ? statsData?.by_team || []
        : statsData?.by_employee || [];

  const summary = statsData?.summary || null;
  const missingSources = statsData?.missing_sources || [];
  const gnocMaxDate = statsData?.gnoc_max_date || null;
  const isDateAfterGnoc = Boolean(gnocMaxDate && activeDate && activeDate > gnocMaxDate);

  return (
    <div>
      {/* Header Toolbar Chọn Ngày */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '8px 14px',
          background: 'var(--bg-secondary)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-color)',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            📊 {reportTitle}
          </span>
          <span
            className="badge badge-purple"
            style={{ fontSize: '0.74rem', padding: '2px 10px', fontWeight: 700 }}
          >
            Ngày: {activeDate ? activeDate.split('-').reverse().join('/') : 'Hôm nay'}
          </span>
          {lastUpdatedStr && (
            <span
              style={{
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Clock size={12} /> {lastUpdatedStr}
            </span>
          )}
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: 'var(--bg-primary)',
            padding: '3px 8px',
            borderRadius: '8px',
            border: '1px solid #8b5cf6',
          }}
        >
          <Calendar size={14} style={{ color: '#8b5cf6' }} />
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Ngày:
          </span>
          <button
            type="button"
            onClick={() => onDateChange && onDateChange(shiftDay(activeDate || statsData?.selected_date, -1))}
            className="btn btn-outline"
            style={{ padding: '2px 8px', fontSize: '0.78rem', height: '26px' }}
          >
            ←
          </button>
          <input
            type="date"
            value={activeDate}
            onChange={(e) => onDateChange && onDateChange(e.target.value)}
            style={{
              padding: '2px 8px',
              borderRadius: '6px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 700,
              height: '26px',
            }}
          />
          <button
            type="button"
            onClick={() => onDateChange && onDateChange(shiftDay(activeDate || statsData?.selected_date, 1))}
            className="btn btn-outline"
            style={{ padding: '2px 8px', fontSize: '0.78rem', height: '26px' }}
          >
            →
          </button>
          <button
            type="button"
            onClick={handleToday}
            className="btn btn-primary"
            style={{
              padding: '2px 10px',
              fontSize: '0.76rem',
              fontWeight: 700,
              height: '26px',
              background: '#8b5cf6',
              borderColor: '#8b5cf6',
            }}
          >
            Hôm nay
          </button>
        </div>
      </div>

      {missingSources.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 14px',
            marginBottom: '12px',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            color: 'var(--warning-dark)',
            fontSize: '0.8rem',
            fontWeight: 600,
          }}
        >
          <AlertTriangle size={15} />
          <span>
            Chưa có dữ liệu nguồn: {missingSources.join(', ').toUpperCase()}. Hãy nạp đủ file GNOC và QLCTKT tại /admincodinh để xem đủ số liệu.
          </span>
        </div>
      )}

      {isDateAfterGnoc && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 14px',
            marginBottom: '12px',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(59, 130, 246, 0.08)',
            border: '1px solid rgba(59, 130, 246, 0.28)',
            color: 'var(--brand-primary)',
            fontSize: '0.79rem',
            fontWeight: 600,
          }}
        >
          <span>
            Dữ liệu WO đóng trên file GNOC hiện chỉ có đến ngày{' '}
            <strong>{gnocMaxDate.split('-').reverse().join('/')}</strong>, nên ngày{' '}
            <strong>{activeDate.split('-').reverse().join('/')}</strong> có <code>wo gnoc = 0</code>. Hãy nạp file GNOC mới hơn hoặc chọn ngày cũ hơn để đối chiếu.
          </span>
          {onDateChange && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onDateChange(gnocMaxDate)}
              style={{ fontSize: '0.75rem', padding: '3px 10px', borderColor: 'var(--brand-primary)', color: 'var(--brand-primary)' }}
            >
              Xem ngày {gnocMaxDate.split('-').reverse().join('/')}
            </button>
          )}
        </div>
      )}

      {/* Breakdown chú thích tồn GNOC ở summary */}
      {summary && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '8px 12px',
            marginBottom: '10px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            fontSize: '0.74rem',
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            <strong>Tồn tác vụ ({(summary.ton_tac_vu || 0).toLocaleString()}):</strong>{' '}
            THC: {(summary.ton_thc || 0).toLocaleString()} • Port Kém: {(summary.ton_port_kem || 0).toLocaleString()} • Sự Cố: {(summary.ton_su_co || 0).toLocaleString()} • Báo hỏng THC: {(summary.ton_bao_hong_thc || 0).toLocaleString()} • SOC: {(summary.ton_soc || 0).toLocaleString()} • HTDV: {(summary.ton_htdv || 0).toLocaleString()}
          </span>
          <span style={{ opacity: 0.4 }}>|</span>
          <span>
            <strong>WO GNOC đóng ngày ({(summary.wo_gnoc || 0).toLocaleString()}):</strong> Toàn bộ WO GNOC đã đóng của NV thuộc CĐBR
          </span>
        </div>
      )}

      <LevelTable
        reportKey="nsld_tong_hop"
        level={level}
        onLevelChange={setLevel}
        rows={rows}
        summary={summary}
        metricColumns={columns}
        multiTierHeaderRows={multiTierHeaderRows}
        onDrilldown={onDrilldown}
        orgMetadata={orgMetadata}
        emptyOrg={emptyOrg}
        reportTitle={reportTitle}
        lastUpdatedStr={lastUpdatedStr}
        statsData={statsData}
        selectedDate={activeDate}
        onDateChange={onDateChange}
      />
    </div>
  );
}
