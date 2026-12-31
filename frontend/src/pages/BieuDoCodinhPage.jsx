import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Building2,
  Users,
  Clock,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  LabelList,
} from 'recharts';
import { codinhApi } from '../api/codinhApi';

function getVnTodayStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

function getMonthStartStr(dateStr) {
  const parts = String(dateStr || '').split('-');
  if (parts.length === 3) return `${parts[0]}-${parts[1]}-01`;
  const today = getVnTodayStr();
  return `${today.slice(0, 7)}-01`;
}

function shiftDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

const fmtNum = (v) => Number(v || 0).toLocaleString('vi-VN');

const PIE_COLORS = ['#8b5cf6', '#3b82f6', '#06b6d4'];

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  const header = row?.full_date_vn || row?.name || label;
  const hasNtStack = payload.some((e) => ['vtci', 'dd_other', 'ld'].includes(e.dataKey));
  const ntTotal =
    row?.ptm !== undefined
      ? Number(row.ptm || 0)
      : payload
          .filter((e) => ['vtci', 'dd_other', 'ld'].includes(e.dataKey))
          .reduce((acc, e) => acc + Number(e.value || 0), 0);

  return (
    <div
      style={{
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        borderRadius: '10px',
        padding: '8px 12px',
        boxShadow: 'var(--shadow-lg)',
        fontSize: '0.78rem',
        color: 'var(--text-primary)',
      }}
    >
      <div style={{ fontWeight: 800, marginBottom: '5px', borderBottom: '1px solid var(--border-color)', paddingBottom: '4px' }}>
        {header}
      </div>
      {payload.map((entry) => (
        <div
          key={entry.dataKey || entry.name}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', marginTop: '2px' }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: entry.color }} />
            {entry.name}
          </span>
          <strong style={{ fontFamily: 'var(--font-mono)', color: entry.color }}>{fmtNum(entry.value)}</strong>
        </div>
      ))}
      {hasNtStack && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            marginTop: '6px',
            paddingTop: '5px',
            borderTop: '1px dashed var(--border-color)',
          }}
        >
          <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>Tổng Nghiệm thu (PTM)</span>
          <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--success-dark)', fontSize: '0.84rem' }}>
            {fmtNum(ntTotal)}
          </strong>
        </div>
      )}
    </div>
  );
}

export default function BieuDoCodinhPage({ onNavigateToCodinh }) {
  const vnToday = useMemo(() => getVnTodayStr(), []);
  const defaultStart = useMemo(() => getMonthStartStr(vnToday), [vnToday]);

  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(vnToday);
  const [level, setLevel] = useState('cluster'); // 'cluster' | 'team'
  const [selectedClusterId, setSelectedClusterId] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['codinh-tk-charts', startDate, endDate, selectedClusterId, selectedTeamId],
    queryFn: () =>
      codinhApi.getTkCharts({
        start_date: startDate || null,
        end_date: endDate || null,
        cluster_id: selectedClusterId || null,
        team_id: selectedTeamId || null,
      }),
    keepPreviousData: true,
  });

  const activePreset = useMemo(() => {
    const today = vnToday;
    const fmt = (dt) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const [y, m] = today.split('-').map(Number);
    const prevEnd = fmt(new Date(y, m - 1, 0));
    const prevStart = fmt(new Date(y, m - 2, 1));

    if (startDate === getMonthStartStr(today) && endDate === today) return 'mtd';
    if (startDate === shiftDateStr(today, -6) && endDate === today) return '7d';
    if (startDate === shiftDateStr(today, -13) && endDate === today) return '14d';
    if (startDate === shiftDateStr(today, -29) && endDate === today) return '30d';
    if (startDate === prevStart && endDate === prevEnd) return 'prev_month';
    return '';
  }, [startDate, endDate, vnToday]);

  const applyPreset = (type) => {
    const today = getVnTodayStr();
    if (type === 'mtd') {
      setStartDate(getMonthStartStr(today));
      setEndDate(today);
    } else if (type === '7d') {
      setStartDate(shiftDateStr(today, -6));
      setEndDate(today);
    } else if (type === '14d') {
      setStartDate(shiftDateStr(today, -13));
      setEndDate(today);
    } else if (type === '30d') {
      setStartDate(shiftDateStr(today, -29));
      setEndDate(today);
    } else if (type === 'prev_month') {
      const [y, m] = today.split('-').map(Number);
      const prevEnd = new Date(y, m - 1, 0);
      const prevStart = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), 1);
      const f = (dt) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      setStartDate(f(prevStart));
      setEndDate(f(prevEnd));
    }
  };

  const clusters = data?.clusters || [];
  const teams = data?.teams || [];
  const daily = data?.daily || [];
  const summary = data?.summary || {};

  // Teams shown in Đội comparison chart & team selector (filtered by selectedClusterId if picked)
  const visibleTeams = useMemo(() => {
    if (!selectedClusterId) return teams;
    return teams.filter((t) => String(t.cluster_id) === String(selectedClusterId));
  }, [teams, selectedClusterId]);

  const orgChartRows = useMemo(() => {
    const list = level === 'cluster' ? clusters : visibleTeams;
    return [...list].sort((a, b) => (b.ptm || 0) - (a.ptm || 0));
  }, [level, clusters, visibleTeams]);

  const tonChartRows = useMemo(() => {
    const list = level === 'cluster' ? clusters : visibleTeams;
    return [...list].sort((a, b) => (b.ton_total || 0) - (a.ton_total || 0));
  }, [level, clusters, visibleTeams]);

  const pieData = useMemo(() => {
    return [
      { name: 'ĐD - VTCI', value: Number(summary.vtci || 0) },
      { name: 'ĐD Ngoài VTCI', value: Number(summary.dd_other || 0) },
      { name: 'Lắp đặt (LĐ)', value: Number(summary.ld || 0) },
    ].filter((x) => x.value > 0);
  }, [summary]);

  const scopeLabel = useMemo(() => {
    if (selectedTeamId) {
      const t = teams.find((x) => String(x.team_id) === String(selectedTeamId));
      return t ? t.ten_doi : 'Đội đã chọn';
    }
    if (selectedClusterId) {
      const c = clusters.find((x) => String(x.cluster_id) === String(selectedClusterId));
      return c ? c.ten_cum : 'Cụm đã chọn';
    }
    return 'Toàn đơn vị';
  }, [selectedClusterId, selectedTeamId, clusters, teams]);

  const cardBoxStyle = {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-color)',
    borderRadius: '14px',
    padding: '14px',
    boxShadow: 'var(--shadow-sm)',
  };

  return (
    <div style={{ maxWidth: '1320px', margin: '0 auto', padding: '10px 10px 60px' }}>
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={onNavigateToCodinh}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={15} /> CĐBR
          </button>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '1.12rem',
                fontWeight: 800,
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
              }}
            >
              <BarChart3 size={20} style={{ color: '#8b5cf6' }} />
              Biểu Đồ Nghiệm Thu &amp; Tồn TK Theo Ngày
            </h1>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              Phân tích theo Cụm / Đội từ nguồn QLCTKT {data?.qlctkt_updated_at ? `• Cập nhật: ${data.qlctkt_updated_at}` : ''}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          className="btn btn-outline"
          style={{ padding: '6px 12px', fontSize: '0.8rem', gap: '5px' }}
        >
          <RefreshCw size={14} className={isFetching ? 'spin' : ''} /> Làm mới
        </button>
      </div>

      {/* Controls Bar: Date Range + Level Switch + Cluster/Team Filter */}
      <div style={{ ...cardBoxStyle, marginBottom: '12px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '10px',
          }}
        >
          {/* Date Inputs */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              <Calendar size={15} style={{ color: '#8b5cf6' }} /> Khoảng ngày:
            </span>
            <input
              type="date"
              value={startDate}
              max={endDate || vnToday}
              onChange={(e) => setStartDate(e.target.value)}
              style={{
                padding: '5px 9px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
                fontWeight: 700,
              }}
            />
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>đến</span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              style={{
                padding: '5px 9px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
                fontWeight: 700,
              }}
            />
          </div>

          {/* Quick Presets */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {[
              { id: 'mtd', label: 'Đầu tháng → Nay', color: '#7c3aed' },
              { id: '7d', label: '7 ngày', color: '#2563eb' },
              { id: '14d', label: '14 ngày', color: '#0891b2' },
              { id: '30d', label: '30 ngày', color: '#0f766e' },
              { id: 'prev_month', label: 'Tháng trước', color: '#d97706' },
            ].map((p) => {
              const isActive = activePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '999px',
                    border: `1.5px solid ${isActive ? p.color : 'var(--border-color)'}`,
                    background: isActive ? p.color : 'var(--bg-tertiary)',
                    color: isActive ? '#fff' : 'var(--text-primary)',
                    fontSize: '0.76rem',
                    fontWeight: isActive ? 700 : 600,
                    cursor: 'pointer',
                    boxShadow: isActive ? `0 2px 8px ${p.color}40` : 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Level + Scope Filters (Chỉ mức Cụm / Đội) */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            paddingTop: '10px',
            borderTop: '1px dashed var(--border-color)',
          }}
        >
          <div style={{ display: 'inline-flex', background: 'var(--bg-tertiary)', padding: '3px', borderRadius: '10px', gap: '4px' }}>
            <button
              type="button"
              onClick={() => {
                setLevel('cluster');
                setSelectedTeamId('');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: level === 'cluster' ? '#8b5cf6' : 'transparent',
                color: level === 'cluster' ? '#fff' : 'var(--text-secondary)',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Building2 size={14} /> Theo Cụm
            </button>
            <button
              type="button"
              onClick={() => setLevel('team')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: level === 'team' ? '#2563eb' : 'transparent',
                color: level === 'team' ? '#fff' : 'var(--text-secondary)',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Users size={14} /> Theo Đội
            </button>
          </div>

          <select
            value={selectedClusterId}
            onChange={(e) => {
              setSelectedClusterId(e.target.value);
              setSelectedTeamId('');
            }}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              minWidth: '185px',
            }}
          >
            <option value="">Tất cả các Cụm (Toàn đơn vị)</option>
            {clusters
              .filter((c) => !c.is_other)
              .map((c) => (
                <option key={c.cluster_id} value={c.cluster_id}>
                  {c.short_name} ({c.ma_cum})
                </option>
              ))}
          </select>

          <select
            value={selectedTeamId}
            onChange={(e) => setSelectedTeamId(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              minWidth: '185px',
            }}
          >
            <option value="">Tất cả các Đội</option>
            {visibleTeams
              .filter((t) => !t.is_other)
              .map((t) => (
                <option key={t.team_id} value={t.team_id}>
                  {t.ten_doi}
                </option>
              ))}
          </select>

          {(selectedClusterId || selectedTeamId) && (
            <button
              type="button"
              onClick={() => {
                setSelectedClusterId('');
                setSelectedTeamId('');
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-tertiary)',
                color: 'var(--brand-primary)',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Xóa lọc đơn vị
            </button>
          )}
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
          gap: '10px',
          marginBottom: '12px',
        }}
      >
        <div style={cardBoxStyle}>
          <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Tổng Nghiệm Thu (PTM) • {scopeLabel}
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--success-dark)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {isLoading ? '...' : fmtNum(summary.ptm)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            Từ {startDate.split('-').reverse().join('/')} đến {endDate.split('-').reverse().join('/')}
          </div>
        </div>

        <div style={cardBoxStyle}>
          <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Đường Dây Mới (ĐD)
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--brand-primary)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {isLoading ? '...' : fmtNum(summary.dd)}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#7c3aed', marginTop: '2px', fontWeight: 600 }}>
            VTCI: {fmtNum(summary.vtci)} • Ngoài VTCI: {fmtNum(summary.dd_other)}
          </div>
        </div>

        <div style={cardBoxStyle}>
          <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Lắp Đặt Thiết Bị (LĐ)
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0891b2', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {isLoading ? '...' : fmtNum(summary.ld)}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            {summary.ptm > 0 ? `${((summary.ld / summary.ptm) * 100).toFixed(1)}% tổng nghiệm thu` : '—'}
          </div>
        </div>

        <div style={cardBoxStyle}>
          <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Tồn TK Phát Sinh Trong Kỳ / Tổng Hiện Hữu
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--warning-dark)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {isLoading ? '...' : `${fmtNum(summary.ton_in_range)} / ${fmtNum(summary.ton_total)}`}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            ĐD tồn: {fmtNum(summary.ton_dd)} • LĐTB tồn: {fmtNum(summary.ton_ldtb)}
          </div>
        </div>
      </div>

      {/* Chart 1: Daily Trend (Nghiệm thu Stacked Bars + Tồn TK Line) */}
      <div style={{ ...cardBoxStyle, marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              1. Diễn Biến Theo Ngày: Nghiệm Thu (PTM) vs Tồn TKM Trong Ngày — {scopeLabel}
            </h3>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Cột chồng thể hiện cơ cấu Nghiệm thu mỗi ngày (VTCI + Ngoài VTCI + LĐ); đường cam là tổng Tồn TKM trong ngày (khớp Tổng tồn bên Tổng Hợp TK)
            </div>
          </div>
        </div>

        <div style={{ width: '100%', height: '310px' }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daily} margin={{ top: 20, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '0.78rem' }} />
              <Bar dataKey="vtci" name="ĐD - VTCI" stackId="nt" fill="#8b5cf6" radius={[0, 0, 0, 0]} />
              <Bar dataKey="dd_other" name="ĐD Ngoài VTCI" stackId="nt" fill="#3b82f6" />
              <Bar dataKey="ld" name="Lắp đặt (LĐ)" stackId="nt" fill="#06b6d4" radius={[4, 4, 0, 0]}>
                {daily.length <= 20 && (
                  <LabelList
                    dataKey="ptm"
                    position="top"
                    formatter={(v) => (v > 0 ? fmtNum(v) : '')}
                    style={{ fontSize: '10px', fontWeight: 700, fill: 'var(--text-primary)' }}
                  />
                )}
              </Bar>
              <Line
                type="monotone"
                dataKey="ton_tk"
                name="Tồn TKM trong ngày"
                stroke="#f59e0b"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#f59e0b' }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 1b: Daily Trend theo Đường dây (FTTH) */}
      <div style={{ ...cardBoxStyle, marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              1b. Diễn Biến Theo Ngày: Đường Dây (FTTH) vs Tồn Triển Khai Đường Dây — {scopeLabel}
            </h3>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Cột chồng thể hiện ĐD thường (Ngoài VTCI) + ĐD - VTCI; cột Thay đổi địa chỉ lắp đặt; đường cam là Tồn triển khai đường dây (khớp Tổng Hợp TK)
            </div>
          </div>
        </div>

        <div style={{ width: '100%', height: '310px' }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daily} margin={{ top: 20, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '0.78rem' }} />
              <Bar dataKey="dd_other" name="ĐD thường (Ngoài VTCI)" stackId="dd" fill="#3b82f6" />
              <Bar dataKey="vtci" name="ĐD - VTCI" stackId="dd" fill="#8b5cf6" radius={[4, 4, 0, 0]}>
                {daily.length <= 20 && (
                  <LabelList
                    dataKey="dd"
                    position="top"
                    formatter={(v) => (v > 0 ? fmtNum(v) : '')}
                    style={{ fontSize: '10px', fontWeight: 700, fill: 'var(--text-primary)' }}
                  />
                )}
              </Bar>
              <Bar dataKey="dd_thay_doi_dc" name="Thay đổi địa chỉ lắp đặt" stackId="tdc" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Line
                type="monotone"
                dataKey="ton_dd_tk"
                name="Tồn triển khai đường dây"
                stroke="#f59e0b"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#f59e0b' }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Charts 2 & 3 & 4 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
          gap: '12px',
          marginBottom: '12px',
        }}
      >
        {/* Chart 2: Nghiệm thu theo Cụm / Đội */}
        <div style={cardBoxStyle}>
          <h3 style={{ margin: '0 0 4px 0', fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            2. Sản Lượng Nghiệm Thu Theo {level === 'cluster' ? 'Cụm' : 'Đội'}
          </h3>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '10px' }}>
            Xếp hạng theo tổng PTM (chạm cột để lọc biểu đồ ngày)
          </div>
          <div style={{ width: '100%', height: Math.max(280, orgChartRows.length * 32) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={orgChartRows}
                layout="vertical"
                margin={{ top: 4, right: 44, left: 6, bottom: 4 }}
                onClick={(state) => {
                  const clicked = state?.activePayload?.[0]?.payload;
                  if (!clicked) return;
                  if (level === 'cluster' && clicked.cluster_id) {
                    setSelectedClusterId(String(clicked.cluster_id));
                    setSelectedTeamId('');
                  } else if (level === 'team' && clicked.team_id) {
                    setSelectedTeamId(String(clicked.team_id));
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <YAxis
                  type="category"
                  dataKey="short_name"
                  width={118}
                  tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '0.76rem' }} />
                <Bar dataKey="vtci" name="ĐD - VTCI" stackId="a" fill="#8b5cf6" />
                <Bar dataKey="dd_other" name="ĐD Ngoài VTCI" stackId="a" fill="#3b82f6" />
                <Bar dataKey="ld" name="Lắp đặt (LĐ)" stackId="a" fill="#06b6d4" radius={[0, 4, 4, 0]}>
                  <LabelList
                    dataKey="ptm"
                    position="right"
                    formatter={(v) => (v > 0 ? fmtNum(v) : '')}
                    style={{ fontSize: '11px', fontWeight: 800, fill: 'var(--text-primary)' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: Tồn TK theo Cụm / Đội */}
        <div style={cardBoxStyle}>
          <h3 style={{ margin: '0 0 4px 0', fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            3. Tồn TK Theo {level === 'cluster' ? 'Cụm' : 'Đội'} (Trong Kỳ vs Tổng Hiện Tại)
          </h3>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '10px' }}>
            So sánh Tồn TK phát sinh trong khoảng ngày chọn với tổng Tồn TK hiện hữu
          </div>
          <div style={{ width: '100%', height: Math.max(280, tonChartRows.length * 32) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={tonChartRows}
                layout="vertical"
                margin={{ top: 4, right: 42, left: 6, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <YAxis
                  type="category"
                  dataKey="short_name"
                  width={118}
                  tick={{ fontSize: 11, fill: 'var(--text-primary)', fontWeight: 600 }}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '0.76rem' }} />
                <Bar dataKey="ton_in_range" name="Tồn phát sinh trong kỳ" fill="#f59e0b" radius={[0, 4, 4, 0]}>
                  <LabelList
                    dataKey="ton_in_range"
                    position="right"
                    formatter={(v) => (v > 0 ? fmtNum(v) : '')}
                    style={{ fontSize: '10px', fontWeight: 700, fill: '#b45309' }}
                  />
                </Bar>
                <Bar dataKey="ton_total" name="Tổng tồn TK hiện hữu" fill="#ef4444" radius={[0, 4, 4, 0]}>
                  <LabelList
                    dataKey="ton_total"
                    position="right"
                    formatter={(v) => (v > 0 ? fmtNum(v) : '')}
                    style={{ fontSize: '10px', fontWeight: 700, fill: '#b91c1c' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Chart 4 (Pie Donut) + Compact Org Table */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
          gap: '12px',
        }}
      >
        <div style={cardBoxStyle}>
          <h3 style={{ margin: '0 0 4px 0', fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            4. Cơ Cấu Nghiệm Thu ({scopeLabel})
          </h3>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
            Tỉ trọng VTCI, ĐD Ngoài VTCI và Lắp đặt (LĐ)
          </div>
          {pieData.length === 0 ? (
            <div style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Chưa có dữ liệu nghiệm thu trong khoảng ngày đã chọn.
            </div>
          ) : (
            <div style={{ width: '100%', height: '250px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={86}
                    paddingAngle={3}
                    label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                  >
                    {pieData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => fmtNum(val)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Summary Table (Cụm / Đội) */}
        <div style={{ ...cardBoxStyle, overflowX: 'auto' }}>
          <h3 style={{ margin: '0 0 8px 0', fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Bảng Số Liệu Theo {level === 'cluster' ? 'Cụm' : 'Đội'}
          </h3>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                <th style={{ textAlign: 'left', padding: '6px 4px' }}>{level === 'cluster' ? 'Cụm' : 'Đội'}</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>PTM</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>VTCI</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>Ngoài VTC</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>LĐ</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>Tồn kỳ</th>
                <th style={{ textAlign: 'right', padding: '6px 4px' }}>Tổng tồn</th>
              </tr>
            </thead>
            <tbody>
              {orgChartRows.map((r) => {
                const isPicked =
                  (level === 'cluster' && String(r.cluster_id) === String(selectedClusterId)) ||
                  (level === 'team' && String(r.team_id) === String(selectedTeamId));
                return (
                  <tr
                    key={r.cluster_id || r.team_id || r.name}
                    onClick={() => {
                      if (level === 'cluster' && r.cluster_id) {
                        setSelectedClusterId(isPicked ? '' : String(r.cluster_id));
                        setSelectedTeamId('');
                      } else if (level === 'team' && r.team_id) {
                        setSelectedTeamId(isPicked ? '' : String(r.team_id));
                      }
                    }}
                    style={{
                      borderBottom: '1px solid var(--border-subtle)',
                      cursor: 'pointer',
                      background: isPicked ? 'rgba(139, 92, 246, 0.1)' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '6px 4px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {r.short_name}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', fontWeight: 800, color: 'var(--success-dark)', fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.ptm)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', color: '#7c3aed', fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.vtci)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', color: 'var(--brand-primary)', fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.dd_other)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', color: '#0891b2', fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.ld)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', color: 'var(--warning-dark)', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.ton_in_range)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '6px 4px', color: 'var(--danger-dark)', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
                      {fmtNum(r.ton_total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid var(--border-color)', background: 'var(--bg-tertiary)', fontWeight: 800 }}>
                <td style={{ padding: '7px 4px', color: 'var(--text-primary)' }}>Tổng cộng</td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: 'var(--success-dark)', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.ptm || 0), 0))}
                </td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: '#7c3aed', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.vtci || 0), 0))}
                </td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: 'var(--brand-primary)', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.dd_other || 0), 0))}
                </td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: '#0891b2', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.ld || 0), 0))}
                </td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: 'var(--warning-dark)', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.ton_in_range || 0), 0))}
                </td>
                <td style={{ textAlign: 'right', padding: '7px 4px', color: 'var(--danger-dark)', fontFamily: 'var(--font-mono)' }}>
                  {fmtNum(orgChartRows.reduce((s, x) => s + Number(x.ton_total || 0), 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
