import React, { useState, useMemo } from 'react';
import { Calendar, Clock, Layers } from 'lucide-react';
import LevelTable from '../shared/LevelTable';

export function getNghiemThuTheoNgayCardKpis(summary = {}) {
  return [
    {
      label: 'NT NGÀY',
      value: (Number(summary.today_nt) || 0).toLocaleString(),
      variant: 'success',
      tooltip: 'Tổng công việc đã nghiệm thu ngày hiện tại',
    },
    {
      label: 'ĐD',
      value: (Number(summary.today_dd) || 0).toLocaleString(),
      variant: 'primary',
      tooltip: 'Đường dây mới (trừ thay đổi địa chỉ)',
    },
    {
      label: 'VTCI',
      value: (Number(summary.today_vtci) || 0).toLocaleString(),
      variant: 'purple',
      tooltip: 'TK VTCI (đường dây mới tại địa chỉ VTC)',
    },
    {
      label: 'LĐ',
      value: (Number(summary.today_ld) || 0).toLocaleString(),
      variant: 'cyan',
      tooltip: 'Lắp đặt thiết bị (GPON = đường dây có sẵn)',
    },
    {
      label: 'TĐ',
      value: (Number(summary.today_td) || 0).toLocaleString(),
      variant: 'warning',
      tooltip: 'Triển khai thay đổi địa chỉ lắp đặt (GPON = đường dây mới)',
    },
  ];
}

const baseThStyle = {
  fontSize: '0.66rem',
  padding: '3px 2px',
  lineHeight: '1.15',
  textAlign: 'center',
  verticalAlign: 'middle',
  fontWeight: 700,
  whiteSpace: 'nowrap',
};

const DAY_DIVIDER_BORDER = '2px solid rgba(139, 92, 246, 0.28)';

export function buildNghiemThuTheoNgayColumns(activeDate = '', dateColumnsMeta = []) {
  // 1. Nhóm cột Tổng (30 ngày) ở đầu bảng: NT, đd, VTCI, lđ, tđ
  const cols = [
    {
      key: 'tong_nt',
      label: 'NT',
      exportLabel: 'Tổng 30N - NT',
      align: 'right',
      width: '44px',
      variant: 'success',
      drilldownMetric: 'tong_nt',
      sortable: true,
      tooltip: 'Tổng Nghiệm thu trong 30 ngày (= đd + lđ + tđ)',
      headerStyle: {
        ...baseThStyle,
        width: '44px',
        minWidth: '40px',
        maxWidth: '52px',
        background: 'rgba(16, 185, 129, 0.16)',
        color: 'var(--success-dark)',
        fontWeight: 800,
      },
    },
    {
      key: 'tong_dd',
      label: 'đd',
      exportLabel: 'Tổng 30N - đd',
      align: 'right',
      width: '40px',
      drilldownMetric: 'tong_dd',
      sortable: true,
      tooltip: 'Tổng Đường dây (30 ngày): đường dây mới (loại trừ thay đổi địa chỉ)',
      headerStyle: {
        ...baseThStyle,
        width: '40px',
        minWidth: '36px',
        maxWidth: '48px',
        background: 'rgba(59, 130, 246, 0.12)',
        color: 'var(--brand-primary)',
        fontWeight: 800,
      },
    },
    {
      key: 'tong_vtci',
      label: 'VTCI',
      exportLabel: 'Tổng 30N - VTCI',
      align: 'right',
      width: '42px',
      variant: 'purple',
      drilldownMetric: 'tong_vtci',
      sortable: true,
      tooltip: 'Tổng TK VTCI (30 ngày): đường dây mới tại địa chỉ có VTC',
      headerStyle: {
        ...baseThStyle,
        width: '42px',
        minWidth: '38px',
        maxWidth: '50px',
        background: 'rgba(139, 92, 246, 0.14)',
        color: '#7c3aed',
        fontWeight: 800,
      },
    },
    {
      key: 'tong_ld',
      label: 'lđ',
      exportLabel: 'Tổng 30N - lđ',
      align: 'right',
      width: '40px',
      variant: 'cyan',
      drilldownMetric: 'tong_ld',
      sortable: true,
      tooltip: 'Tổng Lắp đặt thiết bị (30 ngày): trạng thái GPON = đường dây có sẵn',
      headerStyle: {
        ...baseThStyle,
        width: '40px',
        minWidth: '36px',
        maxWidth: '48px',
        background: 'rgba(6, 182, 212, 0.12)',
        color: '#0891b2',
        fontWeight: 800,
      },
    },
    {
      key: 'tong_td',
      label: 'tđ',
      exportLabel: 'Tổng 30N - tđ',
      align: 'right',
      width: '40px',
      variant: 'warning',
      drilldownMetric: 'tong_td',
      sortable: true,
      tooltip: 'Tổng Triển khai thay đổi địa chỉ lắp đặt (30 ngày): đường dây mới',
      headerStyle: {
        ...baseThStyle,
        width: '40px',
        minWidth: '36px',
        maxWidth: '48px',
        background: 'rgba(245, 158, 11, 0.14)',
        color: 'var(--warning-dark)',
        fontWeight: 800,
        borderRight: DAY_DIVIDER_BORDER,
      },
      cellStyle: { borderRight: DAY_DIVIDER_BORDER },
    },
  ];

  // 2. 30 ngày, mỗi ngày có 4 cột con viết tắt: đd, VTCI, lđ, tđ
  dateColumnsMeta.forEach((d) => {
    const isWeekend = d.day_of_week === 5 || d.day_of_week === 6;
    const isToday = Boolean(d.is_today);
    const dayLabel = d.full_date_vn || d.date;
    const shortDay = d.label || d.date;
    const baseSubStyle = {
      ...baseThStyle,
      width: '32px',
      minWidth: '30px',
      maxWidth: '38px',
      background: isToday
        ? 'rgba(139, 92, 246, 0.10)'
        : isWeekend
        ? 'rgba(100, 116, 139, 0.08)'
        : 'rgba(59, 130, 246, 0.04)',
    };

    cols.push(
      {
        key: `${d.key}_dd`,
        label: 'đd',
        exportLabel: `${shortDay} - đd`,
        align: 'right',
        width: '32px',
        drilldownMetric: `${d.key}_dd`,
        sortable: true,
        tooltip: `Đường dây nghiệm thu ngày ${dayLabel}`,
        headerStyle: {
          ...baseSubStyle,
          color: 'var(--brand-primary)',
        },
      },
      {
        key: `${d.key}_vtci`,
        label: 'VTCI',
        exportLabel: `${shortDay} - VTCI`,
        align: 'right',
        width: '36px',
        variant: 'purple',
        drilldownMetric: `${d.key}_vtci`,
        sortable: true,
        tooltip: `TK VTCI ngày ${dayLabel}`,
        headerStyle: {
          ...baseSubStyle,
          width: '36px',
          minWidth: '34px',
          maxWidth: '42px',
          color: '#7c3aed',
        },
      },
      {
        key: `${d.key}_ld`,
        label: 'lđ',
        exportLabel: `${shortDay} - lđ`,
        align: 'right',
        width: '32px',
        variant: 'cyan',
        drilldownMetric: `${d.key}_ld`,
        sortable: true,
        tooltip: `Lắp đặt (GPON = đường dây có sẵn) ngày ${dayLabel}`,
        headerStyle: {
          ...baseSubStyle,
          color: '#0891b2',
        },
      },
      {
        key: `${d.key}_td`,
        label: 'tđ',
        exportLabel: `${shortDay} - tđ`,
        align: 'right',
        width: '32px',
        variant: 'warning',
        drilldownMetric: `${d.key}_td`,
        sortable: true,
        tooltip: `Thay đổi địa chỉ (GPON = đường dây mới) ngày ${dayLabel}`,
        headerStyle: {
          ...baseSubStyle,
          color: 'var(--warning-dark)',
          borderRight: DAY_DIVIDER_BORDER,
        },
        cellStyle: { borderRight: DAY_DIVIDER_BORDER },
      }
    );
  });

  return cols;
}

export default function NghiemThuTheoNgayReport({
  statsData,
  selectedDate,
  onDateChange,
  onDrilldown,
  orgMetadata = {},
  emptyOrg = false,
  reportTitle = 'Nghiệm thu theo ngày',
  lastUpdatedStr = null,
}) {
  const [level, setLevel] = useState('employee'); // Mặc định mở tab Nhân viên

  const activeDate = selectedDate || statsData?.selected_date || '';
  const dateColumnsMeta = useMemo(() => {
    return statsData?.date_columns_meta || [];
  }, [statsData?.date_columns_meta]);

  const columns = useMemo(() => {
    return buildNghiemThuTheoNgayColumns(activeDate, dateColumnsMeta);
  }, [activeDate, dateColumnsMeta]);

  const groupedColumnsConfig = useMemo(() => {
    const groups = [
      {
        groupName: 'Tổng (30 ngày)',
        groupColumns: ['tong_nt', 'tong_dd', 'tong_vtci', 'tong_ld', 'tong_td'],
        groupStyle: {
          background: 'rgba(16, 185, 129, 0.16)',
          color: 'var(--success-dark)',
          fontWeight: 800,
          textAlign: 'center',
          fontSize: '0.72rem',
          padding: '4px 6px',
          lineHeight: '1.2',
          borderRight: DAY_DIVIDER_BORDER,
        },
      },
    ];

    dateColumnsMeta.forEach((d, idx) => {
      const isWeekend = d.day_of_week === 5 || d.day_of_week === 6;
      const isToday = Boolean(d.is_today);
      let bg = idx % 2 === 0 ? 'rgba(59, 130, 246, 0.11)' : 'rgba(59, 130, 246, 0.05)';
      let color = 'var(--brand-primary)';

      if (isToday) {
        bg = 'rgba(139, 92, 246, 0.18)';
        color = '#7c3aed';
      } else if (isWeekend) {
        bg = 'rgba(100, 116, 139, 0.14)';
        color = 'var(--text-secondary)';
      }

      groups.push({
        groupName: isToday ? `${d.label} (Nay)` : d.label,
        groupColumns: [`${d.key}_dd`, `${d.key}_vtci`, `${d.key}_ld`, `${d.key}_td`],
        groupStyle: {
          background: bg,
          color: color,
          fontWeight: 800,
          textAlign: 'center',
          fontSize: '0.70rem',
          padding: '4px 4px',
          lineHeight: '1.2',
          borderRight: DAY_DIVIDER_BORDER,
        },
      });
    });

    return groups;
  }, [dateColumnsMeta]);

  const shiftDay = (dateStr, days) => {
    if (!dateStr || !dateStr.includes('-')) {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      dateStr = `${y}-${m}-${d}`;
    }
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d + days);
    const ry = dt.getFullYear();
    const rm = String(dt.getMonth() + 1).padStart(2, '0');
    const rd = String(dt.getDate()).padStart(2, '0');
    return `${ry}-${rm}-${rd}`;
  };

  const handlePrevDay = () => {
    const cur = activeDate || statsData?.selected_date;
    const newDate = shiftDay(cur, -1);
    if (onDateChange) onDateChange(newDate);
  };

  const handleNextDay = () => {
    const cur = activeDate || statsData?.selected_date;
    const newDate = shiftDay(cur, 1);
    if (onDateChange) onDateChange(newDate);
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
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      vnToday = `${y}-${m}-${d}`;
    }

    const available = statsData?.available_dates || [];
    let target = vnToday;
    if (available.length > 0 && !available.includes(vnToday)) {
      target = available[0];
    }
    if (onDateChange) onDateChange(target);
  };

  const rows =
    level === 'cluster'
      ? statsData?.by_cluster || []
      : level === 'team'
        ? statsData?.by_team || []
        : statsData?.by_employee || [];

  const summary = statsData?.summary || null;

  return (
    <div>
      {/* 1. Header Toolbar Chọn Ngày Ngay Trên Bảng */}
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
            ✅ {reportTitle}
          </span>
          <span
            className="badge badge-purple"
            style={{ fontSize: '0.74rem', padding: '2px 10px', fontWeight: 700 }}
          >
            Mốc thời gian: {activeDate ? activeDate.split('-').reverse().join('/') : 'Hôm nay'}
          </span>
          <span
            style={{
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              marginLeft: '6px',
            }}
            title="Chú thích viết tắt: đd = Đường dây mới (trừ thay đổi ĐC) | VTCI = Đường dây mới VTC | lđ = Lắp đặt (đường dây có sẵn) | tđ = Thay đổi địa chỉ (đường dây mới)"
          >
            <Layers size={13} /> <strong>đd</strong>: Đường dây • <strong>lđ</strong>: Có sẵn • <strong>tđ</strong>: Thay đổi ĐC (đd + lđ + tđ = NT)
          </span>
          {statsData?.last_data_update_vn && (
            <span
              style={{
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
              title="Thời điểm file QLCTKT được nạp gần nhất"
            >
              <Clock size={12} /> Cập nhật: {statsData.last_data_update_vn}
            </span>
          )}
        </div>

        {/* Thanh Chọn Ngày Ngay Trên Bảng */}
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
            Mốc tính:
          </span>
          <button
            type="button"
            onClick={handlePrevDay}
            className="btn btn-outline"
            style={{ padding: '2px 8px', fontSize: '0.78rem', height: '26px' }}
            title="Lùi 1 ngày"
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
            onClick={handleNextDay}
            className="btn btn-outline"
            style={{ padding: '2px 8px', fontSize: '0.78rem', height: '26px' }}
            title="Tiến 1 ngày"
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
            title="Xem ngày hôm nay"
          >
            Hôm nay
          </button>
        </div>
      </div>

      {/* 2. Bảng Dữ Liệu 3 Cấp (LevelTable) */}
      <LevelTable
        reportKey="nghiem_thu_theo_ngay"
        level={level}
        onLevelChange={setLevel}
        rows={rows}
        summary={summary}
        metricColumns={columns}
        groupedColumnsConfig={groupedColumnsConfig}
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
