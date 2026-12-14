import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Package,
  Search,
  X,
  Building2,
  Users,
  Download,
  ChevronRight,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import { tonKhoApi } from '../api/tonKhoApi';

const PAGE_STEP = 50;

const formatNum = (val) => {
  const num = Number(val || 0);
  if (Number.isInteger(num)) return num.toLocaleString('vi-VN');
  return num.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
};

const statusBadgeStyle = (statusName) => {
  const lower = (statusName || '').toLowerCase();
  if (lower.includes('mới')) {
    return {
      bg: 'rgba(16, 185, 129, 0.14)',
      color: 'var(--success-dark, #047857)',
      border: 'rgba(16, 185, 129, 0.35)',
    };
  }
  if (lower.includes('thu hồi bảo hành')) {
    return {
      bg: 'rgba(245, 158, 11, 0.14)',
      color: 'var(--warning-dark, #b45309)',
      border: 'rgba(245, 158, 11, 0.35)',
    };
  }
  if (lower.includes('thu hồi')) {
    return {
      bg: 'rgba(59, 130, 246, 0.14)',
      color: 'var(--brand-primary, #1d4ed8)',
      border: 'rgba(59, 130, 246, 0.35)',
    };
  }
  if (lower.includes('doa')) {
    return {
      bg: 'rgba(168, 85, 247, 0.14)',
      color: '#7e22ce',
      border: 'rgba(168, 85, 247, 0.35)',
    };
  }
  return {
    bg: 'var(--bg-tertiary)',
    color: 'var(--text-secondary)',
    border: 'var(--border-color)',
  };
};

export default function TonKhoPage({ onNavigateToCodinh }) {
  const searchInputRef = useRef(null);

  // Outside list search only (grouped by Mã mặt hàng across all statuses)
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  // Detail modal state
  const [selectedMaHang, setSelectedMaHang] = useState(null);
  const [detailStatusTab, setDetailStatusTab] = useState('Hàng mới');
  const [detailClusterFilter, setDetailClusterFilter] = useState(null);
  const [detailTeamFilter, setDetailTeamFilter] = useState('');
  const [detailNvSearch, setDetailNvSearch] = useState('');

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [debouncedSearch]);

  // Metadata query (timestamps)
  const { data: meta } = useQuery({
    queryKey: ['tonKhoMeta'],
    queryFn: tonKhoApi.getMeta,
    staleTime: 60 * 1000,
  });

  // Items list query: always grouped by Mã mặt hàng across all statuses
  const { data: itemsData, isLoading: itemsLoading, isFetching: itemsFetching } = useQuery({
    queryKey: ['tonKhoItems', 'ALL', debouncedSearch],
    queryFn: () =>
      tonKhoApi.getItems({
        status: 'ALL',
        search: debouncedSearch || null,
      }),
    keepPreviousData: true,
  });

  // Detail query when an item card is tapped
  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ['tonKhoDetail', selectedMaHang],
    queryFn: () => tonKhoApi.getItemDetail(selectedMaHang),
    enabled: Boolean(selectedMaHang),
  });

  // Default detail status tab = 'Hàng mới' (or first available status)
  useEffect(() => {
    if (!detailData) return;
    const available = detailData.statuses || [];
    if (available.includes('Hàng mới')) {
      setDetailStatusTab('Hàng mới');
    } else if (available.length > 0) {
      setDetailStatusTab(available[0]);
    } else {
      setDetailStatusTab('ALL');
    }
    setDetailClusterFilter(null);
    setDetailTeamFilter('');
    setDetailNvSearch('');
  }, [detailData]);

  // Lock page scroll while modal is open
  useEffect(() => {
    if (!selectedMaHang) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [selectedMaHang]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setDebouncedSearch(searchInput.trim());
    if (searchInputRef.current) {
      searchInputRef.current.blur();
    }
  };

  const clearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
    if (searchInputRef.current) {
      searchInputRef.current.blur();
    }
  };

  const activeDetailSection = useMemo(() => {
    if (!detailData) return null;
    if (detailStatusTab === 'ALL') return detailData.all_combined;
    const found = (detailData.by_status || []).find((b) => b.trang_thai === detailStatusTab);
    return found || detailData.all_combined;
  }, [detailData, detailStatusTab]);

  const detailAvailableTeams = useMemo(() => {
    if (!activeDetailSection) return [];
    const map = new Map();
    (activeDetailSection.employees || []).forEach((emp) => {
      if (detailClusterFilter !== null) {
        if (detailClusterFilter === -1 && emp.cluster_id !== null) return;
        if (detailClusterFilter !== -1 && emp.cluster_id !== detailClusterFilter) return;
      }
      if (emp.team_id && emp.ten_doi) {
        map.set(emp.team_id, emp.ten_doi);
      }
    });
    return Array.from(map.entries()).map(([id, ten_doi]) => ({ id, ten_doi }));
  }, [activeDetailSection, detailClusterFilter]);

  const filteredDetailEmployees = useMemo(() => {
    if (!activeDetailSection) return [];
    const q = detailNvSearch.trim().toLowerCase();
    return (activeDetailSection.employees || []).filter((emp) => {
      if (detailClusterFilter !== null) {
        if (detailClusterFilter === -1 && emp.cluster_id !== null) return false;
        if (detailClusterFilter !== -1 && emp.cluster_id !== detailClusterFilter) return false;
      }
      if (detailTeamFilter && String(emp.team_id) !== String(detailTeamFilter)) {
        return false;
      }
      if (q) {
        const hay = `${emp.nv_name || ''} ${emp.nv_username || ''} ${emp.nv_raw || ''} ${emp.ten_doi || ''} ${emp.ten_cum || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeDetailSection, detailClusterFilter, detailTeamFilter, detailNvSearch]);

  const items = itemsData?.items || [];
  const displayedItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount]);

  return (
    <div
      style={{
        maxWidth: '980px',
        margin: '0 auto',
        padding: '10px 10px 64px',
      }}
    >
      {/* 1. Compact Header */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <button
            type="button"
            onClick={onNavigateToCodinh}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 11px',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={15} /> CĐBR
          </button>
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                fontSize: '1.08rem',
                fontWeight: 800,
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                lineHeight: 1.25,
              }}
            >
              <Package size={18} style={{ color: '#0f766e', flexShrink: 0 }} />
              <span>Tra Cứu Tồn Kho</span>
            </h1>
            {meta && (
              <div
                style={{
                  fontSize: '0.72rem',
                  color: 'var(--text-secondary)',
                  marginTop: '1px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                ĐV: {meta.active_don_vi?.report_time_str || meta.active_don_vi?.imported_at_vn || '—'} • NV:{' '}
                {meta.active_nhan_vien?.report_time_str || meta.active_nhan_vien?.imported_at_vn || '—'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Clean Search Bar Only (Non-sticky to prevent overlapping navbar) */}
      <div
        style={{
          position: 'relative',
          zIndex: 0,
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          borderRadius: '14px',
          padding: '10px',
          marginBottom: '10px',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <form
          onSubmit={handleSearchSubmit}
          style={{
            display: 'flex',
            gap: '8px',
            alignItems: 'stretch',
          }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <Search
              size={17}
              style={{
                position: 'absolute',
                left: '11px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm tên mặt hàng, mã vật tư..."
              style={{
                width: '100%',
                padding: '10px 34px 10px 35px',
                fontSize: '16px',
                borderRadius: '10px',
                border: '1.5px solid var(--border-color)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
            />
            {searchInput && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Xóa tìm kiếm"
                style={{
                  position: 'absolute',
                  right: '6px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '5px',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button
            type="submit"
            style={{
              padding: '0 16px',
              borderRadius: '10px',
              border: 'none',
              background: '#0f766e',
              color: '#fff',
              fontWeight: 700,
              fontSize: '0.9rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Search size={16} /> Tìm
          </button>
        </form>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: '8px',
            paddingLeft: '2px',
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            {itemsLoading
              ? 'Đang tải danh sách...'
              : `${formatNum(items.length)} mã mặt hàng (gộp tất cả trạng thái)`}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>Chạm để xem chi tiết</span>
        </div>
      </div>

      {/* 3. Items List */}
      {itemsLoading ? (
        <div
          style={{
            textAlign: 'center',
            padding: '44px 16px',
            color: 'var(--text-secondary)',
            background: 'var(--bg-secondary)',
            borderRadius: '14px',
            border: '1px solid var(--border-color)',
          }}
        >
          Đang tải danh sách tồn kho...
        </div>
      ) : items.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '44px 16px',
            color: 'var(--text-secondary)',
            background: 'var(--bg-secondary)',
            borderRadius: '14px',
            border: '1px solid var(--border-color)',
          }}
        >
          <Package size={36} style={{ opacity: 0.4, marginBottom: '8px' }} />
          <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '4px', color: 'var(--text-primary)' }}>
            Không tìm thấy mặt hàng phù hợp
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Thử nhập từ khóa khác (tên thiết bị hoặc mã mặt hàng).
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
              gap: '10px',
              opacity: itemsFetching ? 0.72 : 1,
              transition: 'opacity 0.15s ease',
            }}
          >
            {displayedItems.map((item) => {
              const breakdown = item.status_breakdown || [];
              return (
                <div
                  key={item.ma_mat_hang}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMaHang(item.ma_mat_hang)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedMaHang(item.ma_mat_hang);
                    }
                  }}
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '14px',
                    padding: '12px 13px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                    boxShadow: 'var(--shadow-sm)',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                >
                  <div>
                    {/* Code + Type + Unit + Arrow */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        marginBottom: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center', minWidth: 0 }}>
                        <span
                          style={{
                            fontFamily: 'var(--font-mono, monospace)',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background: 'rgba(15, 118, 110, 0.12)',
                            color: '#0f766e',
                          }}
                        >
                          {item.ma_mat_hang}
                        </span>
                        {item.loai_hang && (
                          <span
                            style={{
                              fontSize: '0.71rem',
                              fontWeight: 600,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              background: 'var(--bg-tertiary)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {item.loai_hang}
                          </span>
                        )}
                        {item.don_vi_tinh && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {item.don_vi_tinh}
                          </span>
                        )}
                      </div>
                      <ChevronRight size={17} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    </div>

                    {/* Item Name */}
                    <div
                      style={{
                        fontSize: '0.93rem',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        lineHeight: 1.38,
                        marginBottom: '4px',
                      }}
                    >
                      {item.ten_mat_hang}
                    </div>

                    {item.ma_mat_hang_hoach_toan &&
                      item.ma_mat_hang_hoach_toan !== item.ma_mat_hang && (
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          HT: {item.ma_mat_hang_hoach_toan}
                        </div>
                      )}
                  </div>

                  <div>
                    {/* Accurate per-status chips */}
                    {breakdown.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                        {breakdown.map((sb) => {
                          const styleObj = statusBadgeStyle(sb.trang_thai);
                          return (
                            <span
                              key={sb.trang_thai}
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: styleObj.bg,
                                color: styleObj.color,
                                border: `1px solid ${styleObj.border}`,
                              }}
                            >
                              {sb.trang_thai}: {formatNum(sb.qty_tong_ton)}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Consistent 3-column metrics strip: Kho ĐV + NV ĐV = Tổng tồn */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '6px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        background: 'var(--bg-tertiary)',
                      }}
                    >
                      <div>
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.68rem', fontWeight: 600 }}>
                          Kho ĐV
                        </div>
                        <div style={{ fontWeight: 800, color: '#0f766e', fontSize: '0.94rem' }}>
                          {formatNum(item.qty_kho_dv)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.68rem', fontWeight: 600 }}>
                          NV giữ ({item.nv_holder_count})
                        </div>
                        <div style={{ fontWeight: 800, color: 'var(--brand-primary, #2563eb)', fontSize: '0.94rem' }}>
                          {formatNum(item.qty_nv_dv)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.68rem', fontWeight: 600 }}>
                          Tổng tồn
                        </div>
                        <div style={{ fontWeight: 800, color: '#7c3aed', fontSize: '0.96rem' }}>
                          {formatNum(item.qty_tong_ton)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {visibleCount < items.length && (
            <div style={{ textAlign: 'center', marginTop: '14px' }}>
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_STEP)}
                style={{
                  padding: '10px 20px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Xem thêm ({formatNum(items.length - visibleCount)} mã còn lại)
              </button>
            </div>
          )}
        </>
      )}

      {/* 4. Mobile-First Detail Bottom Sheet / Modal */}
      {selectedMaHang && (
        <div
          onClick={() => setSelectedMaHang(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.68)',
            backdropFilter: 'blur(2px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 0,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '880px',
              maxHeight: '92vh',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              borderTopLeftRadius: '18px',
              borderTopRightRadius: '18px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: 'var(--shadow-xl)',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '12px 14px',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '10px',
                background: 'var(--bg-tertiary)',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginBottom: '4px' }}>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono, monospace)',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '6px',
                      background: '#0f766e',
                      color: '#fff',
                    }}
                  >
                    {selectedMaHang}
                  </span>
                  {detailData?.item?.loai_hang && (
                    <span
                      style={{
                        fontSize: '0.73rem',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '6px',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {detailData.item.loai_hang}
                    </span>
                  )}
                  {detailData?.item?.don_vi_tinh && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                      ĐVT: {detailData.item.don_vi_tinh}
                    </span>
                  )}
                </div>

                <h2
                  style={{
                    margin: 0,
                    fontSize: '1rem',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                    lineHeight: 1.35,
                  }}
                >
                  {detailData?.item?.ten_mat_hang || 'Đang tải chi tiết...'}
                </h2>

                {detailData?.item?.ma_mat_hang_hoach_toan && (
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                    Hoạch toán: <strong>{detailData.item.ma_mat_hang_hoach_toan}</strong>
                    {detailData.item.ten_mat_hang_hoach_toan
                      ? ` — ${detailData.item.ten_mat_hang_hoach_toan}`
                      : ''}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                <a
                  href={tonKhoApi.getExportUrl(selectedMaHang, detailStatusTab)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    padding: '7px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    textDecoration: 'none',
                  }}
                >
                  <Download size={14} /> Excel
                </a>
                <button
                  type="button"
                  onClick={() => setSelectedMaHang(null)}
                  aria-label="Đóng"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '12px 14px 28px', overflowY: 'auto', flex: 1 }}>
              {detailLoading || !detailData ? (
                <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-secondary)' }}>
                  Đang tải số liệu tồn kho chi tiết...
                </div>
              ) : (
                <>
                  {/* Status Tabs (Default: Hàng mới) */}
                  <div style={{ marginBottom: '12px' }}>
                    <div
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        marginBottom: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Layers size={13} /> Trạng thái hàng hóa:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {(detailData.by_status || []).map((section) => {
                        const isActive = detailStatusTab === section.trang_thai;
                        return (
                          <button
                            key={section.trang_thai}
                            type="button"
                            onClick={() => {
                              setDetailStatusTab(section.trang_thai);
                              setDetailTeamFilter('');
                            }}
                            style={{
                              padding: '6px 11px',
                              borderRadius: '999px',
                              fontSize: '0.79rem',
                              fontWeight: isActive ? 700 : 600,
                              cursor: 'pointer',
                              border: isActive ? '1.5px solid #0f766e' : '1px solid var(--border-color)',
                              background: isActive ? '#0f766e' : 'var(--bg-tertiary)',
                              color: isActive ? '#fff' : 'var(--text-primary)',
                            }}
                          >
                            {section.trang_thai} ({formatNum(section.don_vi_summary?.qty_tong_ton)})
                          </button>
                        );
                      })}
                      {(detailData.by_status || []).length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailStatusTab('ALL');
                            setDetailTeamFilter('');
                          }}
                          style={{
                            padding: '6px 11px',
                            borderRadius: '999px',
                            fontSize: '0.79rem',
                            fontWeight: detailStatusTab === 'ALL' ? 700 : 600,
                            cursor: 'pointer',
                            border: detailStatusTab === 'ALL' ? '1.5px solid #2563eb' : '1px solid var(--border-color)',
                            background: detailStatusTab === 'ALL' ? '#2563eb' : 'var(--bg-tertiary)',
                            color: detailStatusTab === 'ALL' ? '#fff' : 'var(--text-primary)',
                          }}
                        >
                          Tất cả ({formatNum(detailData.all_combined?.don_vi_summary?.qty_tong_ton)})
                        </button>
                      )}
                    </div>
                  </div>

                  {activeDetailSection && (
                    <>
                      {/* 1. Đơn Vị Summary */}
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 1fr)',
                          gap: '8px',
                          marginBottom: '14px',
                        }}
                      >
                        <div
                          style={{
                            padding: '10px',
                            borderRadius: '10px',
                            background: 'rgba(15, 118, 110, 0.08)',
                            border: '1px solid rgba(15, 118, 110, 0.25)',
                          }}
                        >
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            Kho Đơn Vị
                          </div>
                          <div style={{ fontSize: '1.14rem', fontWeight: 800, color: '#0f766e' }}>
                            {formatNum(activeDetailSection.don_vi_summary?.qty_kho_dv)}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: '10px',
                            borderRadius: '10px',
                            background: 'rgba(37, 99, 235, 0.08)',
                            border: '1px solid rgba(37, 99, 235, 0.25)',
                          }}
                        >
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            NV Đơn Vị
                          </div>
                          <div style={{ fontSize: '1.14rem', fontWeight: 800, color: 'var(--brand-primary, #2563eb)' }}>
                            {formatNum(activeDetailSection.don_vi_summary?.qty_nv_dv)}
                          </div>
                          {activeDetailSection.don_vi_summary?.nv_file_total !==
                            activeDetailSection.don_vi_summary?.qty_nv_dv && (
                            <div style={{ fontSize: '0.67rem', color: '#b45309', marginTop: '2px' }}>
                              File NV: {formatNum(activeDetailSection.don_vi_summary?.nv_file_total)}
                            </div>
                          )}
                        </div>

                        <div
                          style={{
                            padding: '10px',
                            borderRadius: '10px',
                            background: 'rgba(124, 58, 237, 0.08)',
                            border: '1px solid rgba(124, 58, 237, 0.25)',
                          }}
                        >
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            Tổng Tồn ĐV
                          </div>
                          <div style={{ fontSize: '1.14rem', fontWeight: 800, color: '#7c3aed' }}>
                            {formatNum(activeDetailSection.don_vi_summary?.qty_tong_ton)}
                          </div>
                        </div>
                      </div>

                      {!activeDetailSection.don_vi_summary?.in_dv_file && detailStatusTab !== 'ALL' && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 12px',
                            borderRadius: '8px',
                            background: 'rgba(245, 158, 11, 0.12)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            color: 'var(--warning-dark, #b45309)',
                            fontSize: '0.79rem',
                            marginBottom: '12px',
                          }}
                        >
                          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                          <span>Trạng thái này có trên file Nhân viên nhưng không có dòng tương ứng ở file Kho Đơn Vị.</span>
                        </div>
                      )}

                      {/* 2. Phân bổ theo Cụm */}
                      <div style={{ marginBottom: '14px' }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            marginBottom: '8px',
                          }}
                        >
                          <div
                            style={{
                              fontSize: '0.82rem',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Building2 size={15} style={{ color: 'var(--brand-primary, #2563eb)' }} />
                            Tồn theo Cụm (chạm để lọc NV)
                          </div>
                          {detailClusterFilter !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailClusterFilter(null);
                                setDetailTeamFilter('');
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--brand-primary, #2563eb)',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              Hiện tất cả Cụm
                            </button>
                          )}
                        </div>

                        {(activeDetailSection.by_cluster || []).length === 0 ? (
                          <div
                            style={{
                              padding: '12px',
                              borderRadius: '10px',
                              background: 'var(--bg-tertiary)',
                              color: 'var(--text-secondary)',
                              fontSize: '0.82rem',
                            }}
                          >
                            Không có nhân viên nào đang giữ mặt hàng ở trạng thái này.
                          </div>
                        ) : (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 148px), 1fr))',
                              gap: '8px',
                            }}
                          >
                            {(activeDetailSection.by_cluster || []).map((cl) => {
                              const cid = cl.cluster_id === null ? -1 : cl.cluster_id;
                              const isSelected = detailClusterFilter === cid;
                              return (
                                <button
                                  key={String(cid)}
                                  type="button"
                                  onClick={() => {
                                    setDetailClusterFilter(isSelected ? null : cid);
                                    setDetailTeamFilter('');
                                  }}
                                  style={{
                                    textAlign: 'left',
                                    padding: '9px 11px',
                                    borderRadius: '10px',
                                    cursor: 'pointer',
                                    border: isSelected
                                      ? '1.5px solid #2563eb'
                                      : '1px solid var(--border-color)',
                                    background: isSelected
                                      ? 'rgba(37, 99, 235, 0.12)'
                                      : 'var(--bg-tertiary)',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: cl.is_other ? 'var(--warning-dark, #b45309)' : 'var(--text-primary)',
                                      marginBottom: '4px',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                    }}
                                  >
                                    {cl.ten_cum}
                                  </div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'baseline',
                                      justifyContent: 'space-between',
                                    }}
                                  >
                                    <span style={{ fontSize: '1.06rem', fontWeight: 800, color: 'var(--brand-primary, #2563eb)' }}>
                                      {formatNum(cl.total_qty)}
                                    </span>
                                    <span style={{ fontSize: '0.71rem', color: 'var(--text-secondary)' }}>
                                      {cl.nv_count} NV
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* 3. Chi tiết Nhân viên */}
                      <div>
                        <div
                          style={{
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            color: 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginBottom: '8px',
                          }}
                        >
                          <Users size={15} style={{ color: '#0f766e' }} />
                          Chi tiết Nhân viên ({filteredDetailEmployees.length})
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: detailAvailableTeams.length > 0 ? 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))' : '1fr',
                            gap: '8px',
                            marginBottom: '10px',
                          }}
                        >
                          {detailAvailableTeams.length > 0 && (
                            <select
                              value={detailTeamFilter}
                              onChange={(e) => setDetailTeamFilter(e.target.value)}
                              style={{
                                width: '100%',
                                padding: '8px 10px',
                                fontSize: '0.84rem',
                                borderRadius: '8px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-primary)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <option value="">Tất cả các Đội</option>
                              {detailAvailableTeams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.ten_doi}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            value={detailNvSearch}
                            onChange={(e) => setDetailNvSearch(e.target.value)}
                            placeholder="Lọc tên NV, user, đội..."
                            style={{
                              width: '100%',
                              padding: '8px 10px',
                              fontSize: '16px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              background: 'var(--bg-primary)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        {filteredDetailEmployees.length === 0 ? (
                          <div
                            style={{
                              padding: '16px',
                              textAlign: 'center',
                              borderRadius: '10px',
                              background: 'var(--bg-tertiary)',
                              color: 'var(--text-secondary)',
                              fontSize: '0.82rem',
                            }}
                          >
                            Không có nhân viên nào khớp điều kiện lọc.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {filteredDetailEmployees.map((emp, idx) => (
                              <div
                                key={`${emp.id}-${emp.trang_thai}-${idx}`}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '10px',
                                  padding: '9px 11px',
                                  borderRadius: '10px',
                                  background: 'var(--bg-tertiary)',
                                  border: '1px solid var(--border-color)',
                                }}
                              >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px' }}>
                                    <span style={{ fontWeight: 700, fontSize: '0.87rem', color: 'var(--text-primary)' }}>
                                      {emp.nv_name || emp.nv_raw}
                                    </span>
                                    {emp.nv_username && (
                                      <span
                                        style={{
                                          fontFamily: 'var(--font-mono, monospace)',
                                          fontSize: '0.72rem',
                                          color: 'var(--text-secondary)',
                                        }}
                                      >
                                        @{emp.nv_username}
                                      </span>
                                    )}
                                    {emp.is_leader && (
                                      <span
                                        style={{
                                          fontSize: '0.66rem',
                                          fontWeight: 700,
                                          padding: '1px 6px',
                                          borderRadius: '999px',
                                          background: 'rgba(245, 158, 11, 0.16)',
                                          color: 'var(--warning-dark, #b45309)',
                                        }}
                                      >
                                        Đội trưởng
                                      </span>
                                    )}
                                    {!emp.matched && (
                                      <span
                                        style={{
                                          fontSize: '0.66rem',
                                          fontWeight: 600,
                                          padding: '1px 6px',
                                          borderRadius: '999px',
                                          background: 'rgba(239, 68, 68, 0.14)',
                                          color: 'var(--danger-dark, #b91c1c)',
                                        }}
                                      >
                                        Chưa map CĐBR
                                      </span>
                                    )}
                                    {detailStatusTab === 'ALL' && emp.trang_thai && (
                                      <span
                                        style={{
                                          fontSize: '0.67rem',
                                          fontWeight: 600,
                                          padding: '1px 6px',
                                          borderRadius: '999px',
                                          ...statusBadgeStyle(emp.trang_thai),
                                        }}
                                      >
                                        {emp.trang_thai}
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                    {emp.ten_cum}
                                    {emp.ten_doi ? ` • ${emp.ten_doi}` : ''}
                                  </div>
                                </div>

                                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                  <div style={{ fontSize: '1.04rem', fontWeight: 800, color: '#0f766e' }}>
                                    {formatNum(emp.so_luong_thuc_te)}
                                  </div>
                                  <div style={{ fontSize: '0.69rem', color: 'var(--text-secondary)' }}>
                                    {detailData.item?.don_vi_tinh || ''}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
