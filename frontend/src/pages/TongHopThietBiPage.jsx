import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Search,
  X,
  Copy,
  Check,
  Download,
  Filter,
  CheckCircle2,
  Ban,
  Package,
  ArrowUp,
  RotateCcw,
} from 'lucide-react';
import thietBiDanhMuc from '../data/thietBiDanhMuc.json';
import { exportSingleSheetXlsx } from '../utils/excelExport';

const PAGE_STEP = 60;

function normalizeVi(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function getLoaiBadgeStyle(loai) {
  switch (loai) {
    case 'ONT':
      return { bg: 'rgba(37, 99, 235, 0.12)', color: '#2563eb', border: 'rgba(37, 99, 235, 0.3)' };
    case 'HW':
      return { bg: 'rgba(139, 92, 246, 0.12)', color: '#7c3aed', border: 'rgba(139, 92, 246, 0.3)' };
    case 'OTT':
      return { bg: 'rgba(14, 165, 233, 0.12)', color: '#0284c7', border: 'rgba(14, 165, 233, 0.3)' };
    case 'THS':
      return { bg: 'rgba(245, 158, 11, 0.12)', color: '#d97706', border: 'rgba(245, 158, 11, 0.3)' };
    case 'CAM':
      return { bg: 'rgba(236, 72, 153, 0.12)', color: '#db2777', border: 'rgba(236, 72, 153, 0.3)' };
    default:
      return { bg: 'rgba(100, 116, 139, 0.1)', color: 'var(--text-muted)', border: 'var(--border-color)' };
  }
}

export default function TongHopThietBiPage({ onNavigateToCodinh }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [ptFilter, setPtFilter] = useState('all'); // 'all' | '1' | '0'
  const [loaiFilter, setLoaiFilter] = useState('all');
  const [plFilter, setPlFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [copiedId, setCopiedId] = useState(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Pre-index normalized search strings once
  const indexedDevices = useMemo(() => {
    return thietBiDanhMuc.map((item) => ({
      ...item,
      _search: normalizeVi(`${item.name} ${item.loai} ${item.dv} ${item.pl}`),
    }));
  }, []);

  const loaiOptions = useMemo(() => {
    const counts = {};
    thietBiDanhMuc.forEach((d) => {
      counts[d.loai] = (counts[d.loai] || 0) + 1;
    });
    const order = ['ONT', 'HW', 'OTT', 'THS', 'CAM', 'Bỏ'];
    return order
      .filter((k) => counts[k])
      .map((k) => ({ value: k, count: counts[k] }));
  }, []);

  const plOptions = useMemo(() => {
    const counts = {};
    thietBiDanhMuc.forEach((d) => {
      counts[d.pl] = (counts[d.pl] || 0) + 1;
    });
    const order = ['FTTH', 'TH_BoxTV360', 'TH_THS2C', 'CAM', 'Bỏ'];
    return order
      .filter((k) => counts[k])
      .map((k) => ({ value: k, count: counts[k] }));
  }, []);

  const filteredDevices = useMemo(() => {
    const tokens = normalizeVi(searchTerm)
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);

    return indexedDevices.filter((item) => {
      if (ptFilter === '1' && item.pt !== 1) return false;
      if (ptFilter === '0' && item.pt !== 0) return false;
      if (loaiFilter !== 'all' && item.loai !== loaiFilter) return false;
      if (plFilter !== 'all' && item.pl !== plFilter) return false;

      if (tokens.length > 0) {
        for (let i = 0; i < tokens.length; i++) {
          if (!item._search.includes(tokens[i])) return false;
        }
      }
      return true;
    });
  }, [indexedDevices, searchTerm, ptFilter, loaiFilter, plFilter]);

  // Reset pagination when filter changes
  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [searchTerm, ptFilter, loaiFilter, plFilter]);

  const stats = useMemo(() => {
    let pt1 = 0;
    for (let i = 0; i < filteredDevices.length; i++) {
      if (filteredDevices[i].pt === 1) pt1++;
    }
    return {
      total: filteredDevices.length,
      pt1,
      pt0: filteredDevices.length - pt1,
    };
  }, [filteredDevices]);

  const displayedDevices = useMemo(() => {
    return filteredDevices.slice(0, visibleCount);
  }, [filteredDevices, visibleCount]);

  const hasActiveFilter =
    searchTerm.trim() !== '' || ptFilter !== 'all' || loaiFilter !== 'all' || plFilter !== 'all';

  const handleResetFilters = () => {
    setSearchTerm('');
    setPtFilter('all');
    setLoaiFilter('all');
    setPlFilter('all');
    if (searchInputRef.current) searchInputRef.current.focus();
  };

  const handleCopyName = (name, id) => {
    if (!name) return;
    navigator.clipboard?.writeText(name);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleExportExcel = () => {
    const headers = ['STT', 'Tên hàng hóa', 'Loại hàng hóa', 'Dịch vụ chuẩn', 'Phải thu = 1', 'PL'];
    const rows = filteredDevices.map((item, idx) => [
      idx + 1,
      item.name,
      item.loai,
      item.dv,
      item.pt,
      item.pl,
    ]);
    exportSingleSheetXlsx('Tong_hop_danh_sach_thiet_bi', 'DanhSachThietBi', headers, rows);
  };

  return (
    <div
      style={{
        maxWidth: '880px',
        margin: '0 auto',
        padding: '10px 10px 84px',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* 1. TOP NAVIGATION BAR */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '10px',
          flexWrap: 'wrap',
        }}
      >
        <button
          onClick={() => {
            if (onNavigateToCodinh) onNavigateToCodinh();
            else {
              window.history.pushState({}, '', '/codinh');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }
          }}
          className="btn"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.84rem',
            padding: '7px 12px',
            borderRadius: '8px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-primary)',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          <ArrowLeft size={15} /> Báo cáo CĐBR
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={() => setShowFilters((v) => !v)}
            className="btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.8rem',
              padding: '7px 11px',
              borderRadius: '8px',
              background: showFilters ? 'rgba(37, 99, 235, 0.1)' : 'var(--bg-secondary)',
              border: showFilters ? '1px solid rgba(37, 99, 235, 0.35)' : '1px solid var(--border-color)',
              color: showFilters ? '#2563eb' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            <Filter size={14} /> Bộ lọc
          </button>

          <button
            onClick={handleExportExcel}
            className="btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.8rem',
              padding: '7px 11px',
              borderRadius: '8px',
              background: '#16a34a',
              border: 'none',
              color: '#fff',
              cursor: 'pointer',
              fontWeight: 700,
            }}
            title="Xuất danh sách hiện tại ra Excel"
          >
            <Download size={14} /> Xuất Excel
          </button>
        </div>
      </div>

      {/* 2. HEADER CARD */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.1) 0%, rgba(37, 99, 235, 0.06) 100%)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          borderRadius: '12px',
          padding: '12px 14px',
          marginBottom: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: '#059669',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Package size={20} />
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '1.02rem',
                fontWeight: 800,
                color: 'var(--text-primary)',
                lineHeight: 1.25,
              }}
            >
              Tổng Hợp Danh Sách Thiết Bị CĐBR
            </h1>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Tra cứu nhanh tên hàng hóa, loại thiết bị, dịch vụ chuẩn &amp; quy định thu hồi (<strong>{thietBiDanhMuc.length.toLocaleString('vi-VN')}</strong> mã)
            </div>
          </div>
        </div>
      </div>

      {/* 3. SEARCH BAR + FILTERS (MOBILE OPTIMIZED, NON-OVERLAPPING) */}
      <div
        style={{
          position: 'relative',
          zIndex: 0,
          marginBottom: '10px',
        }}
      >
        {/* Instant Search Form with Explicit Search Button (dismisses mobile keyboard on submit) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            searchInputRef.current?.blur();
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <div
            style={{
              position: 'relative',
              flex: 1,
              minWidth: 0,
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.06)',
              borderRadius: '12px',
            }}
          >
            <Search
              size={18}
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#2563eb',
                pointerEvents: 'none',
              }}
            />
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              placeholder="Nhập tên thiết bị, model (VD: F670Y, HG8145...)"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: searchTerm ? '11px 38px 11px 38px' : '11px 12px 11px 38px',
                borderRadius: '12px',
                border: '1.5px solid rgba(37, 99, 235, 0.4)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: '16px', // >= 16px prevents iOS auto-zoom
                fontWeight: 500,
                boxSizing: 'border-box',
                outline: 'none',
              }}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Xóa tìm kiếm"
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'var(--bg-tertiary, rgba(0,0,0,0.08))',
                  border: 'none',
                  borderRadius: '50%',
                  width: '28px',
                  height: '28px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '0 16px',
              height: '44px',
              borderRadius: '12px',
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              fontSize: '0.9rem',
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
            }}
          >
            <Search size={16} /> Tìm
          </button>
        </form>

        {/* Collapsible Filter Chips */}
        {showFilters && (
          <div
            style={{
              marginTop: '8px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: '10px',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            {/* Row 1: Phải thu status */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
              <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                Thu hồi:
              </span>
              {[
                { val: 'all', label: 'Tất cả', color: '#2563eb' },
                { val: '1', label: '✅ Phải thu (= 1)', color: '#059669' },
                { val: '0', label: '⛔ Bỏ (= 0)', color: '#64748b' },
              ].map((opt) => {
                const active = ptFilter === opt.val;
                return (
                  <button
                    key={opt.val}
                    onClick={() => setPtFilter(opt.val)}
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: active ? 700 : 500,
                      padding: '5px 10px',
                      borderRadius: '20px',
                      border: active ? `1.5px solid ${opt.color}` : '1px solid var(--border-color)',
                      background: active ? `${opt.color}18` : 'var(--bg-primary)',
                      color: active ? opt.color : 'var(--text-secondary)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Row 2: Loại hàng hóa */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
              <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                Loại:
              </span>
              <button
                onClick={() => setLoaiFilter('all')}
                style={{
                  fontSize: '0.74rem',
                  fontWeight: loaiFilter === 'all' ? 700 : 500,
                  padding: '4px 10px',
                  borderRadius: '20px',
                  border: loaiFilter === 'all' ? '1.5px solid #2563eb' : '1px solid var(--border-color)',
                  background: loaiFilter === 'all' ? 'rgba(37, 99, 235, 0.12)' : 'var(--bg-primary)',
                  color: loaiFilter === 'all' ? '#2563eb' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Tất cả
              </button>
              {loaiOptions.map((opt) => {
                const active = loaiFilter === opt.value;
                const st = getLoaiBadgeStyle(opt.value);
                return (
                  <button
                    key={opt.value}
                    onClick={() => setLoaiFilter(active ? 'all' : opt.value)}
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: active ? 700 : 500,
                      padding: '4px 10px',
                      borderRadius: '20px',
                      border: active ? `1.5px solid ${st.color}` : '1px solid var(--border-color)',
                      background: active ? st.bg : 'var(--bg-primary)',
                      color: active ? st.color : 'var(--text-secondary)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.value} ({opt.count})
                  </button>
                );
              })}
            </div>

            {/* Row 3: Phân loại (PL) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
              <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                PL:
              </span>
              <button
                onClick={() => setPlFilter('all')}
                style={{
                  fontSize: '0.74rem',
                  fontWeight: plFilter === 'all' ? 700 : 500,
                  padding: '4px 10px',
                  borderRadius: '20px',
                  border: plFilter === 'all' ? '1.5px solid #2563eb' : '1px solid var(--border-color)',
                  background: plFilter === 'all' ? 'rgba(37, 99, 235, 0.12)' : 'var(--bg-primary)',
                  color: plFilter === 'all' ? '#2563eb' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Tất cả
              </button>
              {plOptions.map((opt) => {
                const active = plFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setPlFilter(active ? 'all' : opt.value)}
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: active ? 700 : 500,
                      padding: '4px 10px',
                      borderRadius: '20px',
                      border: active ? '1.5px solid #0284c7' : '1px solid var(--border-color)',
                      background: active ? 'rgba(14, 165, 233, 0.12)' : 'var(--bg-primary)',
                      color: active ? '#0284c7' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.value} ({opt.count})
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 4. RESULTS SUMMARY BAR */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '10px',
          padding: '0 2px',
          fontSize: '0.8rem',
          color: 'var(--text-secondary)',
        }}
      >
        <div>
          Tìm thấy <strong style={{ color: '#2563eb' }}>{stats.total.toLocaleString('vi-VN')}</strong> thiết bị
          <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            (<span style={{ color: '#059669', fontWeight: 700 }}>{stats.pt1}</span> phải thu •{' '}
            <span>{stats.pt0}</span> bỏ)
          </span>
        </div>

        {hasActiveFilter && (
          <button
            onClick={handleResetFilters}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'transparent',
              border: 'none',
              color: '#ef4444',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              padding: '2px 4px',
            }}
          >
            <RotateCcw size={13} /> Đặt lại bộ lọc
          </button>
        )}
      </div>

      {/* 5. DEVICE CARDS LIST (MOBILE-OPTIMIZED) */}
      {displayedDevices.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '44px 16px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: '12px',
            color: 'var(--text-muted)',
          }}
        >
          <div style={{ fontSize: '2rem', marginBottom: '8px' }}>🔍</div>
          <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Không tìm thấy thiết bị nào phù hợp
          </div>
          <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
            Thử gõ từ khóa ngắn hơn (ví dụ: <code>F670</code>, <code>HG8145</code>, <code>wifi</code>) hoặc đặt lại bộ lọc.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {displayedDevices.map((item) => {
            const isThu = item.pt === 1;
            const loaiStyle = getLoaiBadgeStyle(item.loai);

            return (
              <div
                key={item.id}
                style={{
                  background: 'var(--bg-secondary)',
                  border: isThu ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border-color)',
                  borderLeft: isThu ? '4px solid #10b981' : '4px solid rgba(148, 163, 184, 0.5)',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  boxShadow: 'var(--shadow-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                {/* Row 1: Device Name + Copy + Thu hoi Status */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '0.92rem',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      lineHeight: 1.38,
                      wordBreak: 'break-word',
                      flex: 1,
                    }}
                  >
                    {item.name}
                  </div>

                  <button
                    onClick={() => handleCopyName(item.name, item.id)}
                    style={{
                      background: copiedId === item.id ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-primary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '6px',
                      padding: '5px 7px',
                      color: copiedId === item.id ? '#059669' : 'var(--text-muted)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      flexShrink: 0,
                    }}
                    title="Sao chép tên hàng hóa"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check size={13} /> Đã chép
                      </>
                    ) : (
                      <Copy size={13} />
                    )}
                  </button>
                </div>

                {/* Row 2: Attributes Badges */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    {/* Loại hàng hóa */}
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '6px',
                        background: loaiStyle.bg,
                        color: loaiStyle.color,
                        border: `1px solid ${loaiStyle.border}`,
                      }}
                    >
                      Loại: {item.loai}
                    </span>

                    {/* Dịch vụ chuẩn */}
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: '6px',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      DV: {item.dv}
                    </span>

                    {/* PL */}
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: '6px',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      PL: {item.pl}
                    </span>
                  </div>

                  {/* Phải thu = 1 / 0 Pill */}
                  {isThu ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '0.73rem',
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: '999px',
                        background: 'rgba(16, 185, 129, 0.14)',
                        color: '#059669',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                      }}
                    >
                      <CheckCircle2 size={12} /> Phải thu (1)
                    </span>
                  ) : (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: '999px',
                        background: 'rgba(100, 116, 139, 0.1)',
                        color: 'var(--text-muted)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <Ban size={11} /> Bỏ (0)
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 6. LOAD MORE BUTTON */}
      {visibleCount < filteredDevices.length && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: '10px',
            marginTop: '14px',
            flexWrap: 'wrap',
          }}
        >
          <button
            onClick={() => setVisibleCount((c) => c + 100)}
            className="btn"
            style={{
              padding: '10px 18px',
              borderRadius: '10px',
              fontSize: '0.85rem',
              fontWeight: 700,
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
            }}
          >
            Xem thêm (+{Math.min(100, filteredDevices.length - visibleCount)})
          </button>

          <button
            onClick={() => setVisibleCount(filteredDevices.length)}
            className="btn"
            style={{
              padding: '10px 16px',
              borderRadius: '10px',
              fontSize: '0.85rem',
              fontWeight: 600,
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
              cursor: 'pointer',
            }}
          >
            Hiện tất cả ({filteredDevices.length})
          </button>
        </div>
      )}

      {/* 7. FLOATING SCROLL TO TOP */}
      {showScrollTop && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Lên đầu trang"
          style={{
            position: 'fixed',
            right: '16px',
            bottom: '20px',
            width: '44px',
            height: '44px',
            borderRadius: '50%',
            background: '#2563eb',
            color: '#fff',
            border: 'none',
            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: 100,
          }}
        >
          <ArrowUp size={20} />
        </button>
      )}
    </div>
  );
}
