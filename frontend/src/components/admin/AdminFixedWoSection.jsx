import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileSpreadsheet,
  Search,
  Plus,
  Eye,
  Pencil,
  Trash2,
  Save,
  X,
  ClipboardPaste,
} from 'lucide-react';
import { fixedWoApi } from '../../api/fixedWoApi';
import { formatDate } from '../../utils/dateFormat';
import IconTextInput from './IconTextInput';

const EMPTY_FIXED_FORM = {
  id: null,
  name: '',
  icon: '',
  description: '',
  dashboard_view: 'nhatram',
  sort_order: 0,
  is_priority: false,
  mode: 'replace', // for edit: 'keep' | 'append' | 'replace'
  wo_codes_text: '',
  total_wos: 0,
};

export default function AdminFixedWoSection() {
  const queryClient = useQueryClient();

  // Filter state
  const [searchFilter, setSearchFilter] = useState('');
  const [viewFilter, setViewFilter] = useState('all'); // 'all' | 'nhatram' | 'codien'

  // Unified Create / Edit Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [fixedForm, setFixedForm] = useState(EMPTY_FIXED_FORM);

  // Viewing WOs Modal
  const [viewingFixedWo, setViewingFixedWo] = useState(null);
  const [viewWoSearch, setViewWoSearch] = useState('');
  const [viewWoFilter, setViewWoFilter] = useState('all'); // 'all' | 'matched' | 'unmatched'

  const { data: fixedWoReports, isLoading: loadingFixedWo, refetch: refetchFixedWo } = useQuery({
    queryKey: ['admin-fixed-wo-reports'],
    queryFn: fixedWoApi.getReports,
  });

  const { data: viewingWoData, isLoading: loadingViewingWo } = useQuery({
    queryKey: ['fixed-wo-codes', viewingFixedWo?.id, viewWoSearch, viewWoFilter],
    queryFn: () =>
      fixedWoApi.listWoCodes(viewingFixedWo.id, {
        search: viewWoSearch.trim() || undefined,
        matched_only: viewWoFilter === 'matched' ? true : viewWoFilter === 'unmatched' ? false : undefined,
      }),
    enabled: Boolean(viewingFixedWo?.id),
  });

  const parseTaskCodes = (text) => {
    if (!text) return [];
    return Array.from(
      new Set(
        text
          .split(/[\n,;\t\s]+/)
          .map((c) => c.trim())
          .filter((c) => c.length > 0)
      )
    );
  };

  const createFixedWoMutation = useMutation({
    mutationFn: (data) => fixedWoApi.createReport(data),
    onSuccess: (res) => {
      setFormModalOpen(false);
      setFixedForm(EMPTY_FIXED_FORM);
      refetchFixedWo();
      queryClient.invalidateQueries({ queryKey: ['admin-fixed-wo-reports'] });
      queryClient.invalidateQueries({ queryKey: ['fixed-wo-reports'] });
      alert(`Đã tạo thành công danh mục báo cáo cố định "${res.name}" với ${res.total_wos} mã WO!`);
    },
    onError: (err) => {
      alert('Lỗi tạo danh mục báo cáo cố định: ' + (err.response?.data?.detail || err.message));
    },
  });

  const updateFixedWoMutation = useMutation({
    mutationFn: ({ id, data }) => fixedWoApi.updateReport(id, data),
    onSuccess: (res) => {
      setFormModalOpen(false);
      setFixedForm(EMPTY_FIXED_FORM);
      refetchFixedWo();
      queryClient.invalidateQueries({ queryKey: ['admin-fixed-wo-reports'] });
      queryClient.invalidateQueries({ queryKey: ['fixed-wo-reports'] });
      queryClient.invalidateQueries({ queryKey: ['fixed-wo-stats'] });
      alert(`Đã cập nhật báo cáo cố định "${res.name}" thành công!`);
    },
    onError: (err) => {
      alert('Lỗi cập nhật báo cáo cố định: ' + (err.response?.data?.detail || err.message));
    },
  });

  const deleteFixedWoMutation = useMutation({
    mutationFn: (id) => fixedWoApi.deleteReport(id),
    onSuccess: () => {
      refetchFixedWo();
      queryClient.invalidateQueries({ queryKey: ['admin-fixed-wo-reports'] });
      queryClient.invalidateQueries({ queryKey: ['fixed-wo-reports'] });
      alert('Đã xóa báo cáo cố định thành công!');
    },
    onError: (err) => {
      alert('Lỗi xóa báo cáo cố định: ' + (err.response?.data?.detail || err.message));
    },
  });

  const standardReports = (fixedWoReports || []).filter(
    (rep) => rep.report_type !== 'all_wo_hth' && rep.name !== 'All-Wo-HTH'
  );

  const filteredReports = standardReports.filter((rep) => {
    if (viewFilter !== 'all') {
      const v = rep.dashboard_view || 'nhatram';
      if (v !== 'all' && v !== viewFilter) return false;
    }
    if (!searchFilter.trim()) return true;
    const term = searchFilter.trim().toLowerCase();
    return (
      (rep.name || '').toLowerCase().includes(term) ||
      (rep.description || '').toLowerCase().includes(term) ||
      (rep.icon || '').toLowerCase().includes(term)
    );
  });

  const handleOpenCreateModal = () => {
    setFixedForm({
      ...EMPTY_FIXED_FORM,
      dashboard_view: viewFilter === 'codien' ? 'codien' : 'nhatram',
      sort_order: standardReports.length * 10,
      mode: 'replace',
    });
    setFormModalOpen(true);
  };

  const handleOpenEditModal = (rep) => {
    setFixedForm({
      id: rep.id,
      name: rep.name || '',
      icon: rep.icon || '',
      description: rep.description || '',
      dashboard_view: rep.dashboard_view || 'nhatram',
      sort_order: rep.sort_order ?? 0,
      is_priority: Boolean(rep.is_priority),
      mode: 'keep',
      wo_codes_text: '',
      total_wos: rep.total_wos || 0,
    });
    setFormModalOpen(true);
  };

  const handleSubmitForm = (e) => {
    e.preventDefault();
    const cleanName = fixedForm.name.trim();
    if (!cleanName) {
      alert('Vui lòng nhập tên bảng báo cáo cố định!');
      return;
    }

    if (fixedForm.id) {
      const extraCodes = fixedForm.mode !== 'keep' ? parseTaskCodes(fixedForm.wo_codes_text) : [];
      if (fixedForm.mode !== 'keep' && extraCodes.length === 0) {
        alert('Vui lòng nhập mã WO nếu chọn cập nhật danh sách mã!');
        return;
      }
      updateFixedWoMutation.mutate({
        id: fixedForm.id,
        data: {
          name: cleanName,
          icon: fixedForm.icon.trim(),
          description: fixedForm.description.trim() || '',
          dashboard_view: fixedForm.dashboard_view || 'nhatram',
          sort_order: Number(fixedForm.sort_order) || 0,
          is_priority: Boolean(fixedForm.is_priority),
          is_all_wo: false,
          mode: fixedForm.mode,
          wo_codes: extraCodes,
        },
      });
    } else {
      const codes = parseTaskCodes(fixedForm.wo_codes_text);
      if (codes.length === 0) {
        alert('Vui lòng nhập hoặc dán ít nhất 1 mã WO vào ô import!');
        return;
      }
      createFixedWoMutation.mutate({
        name: cleanName,
        icon: fixedForm.icon.trim(),
        description: fixedForm.description.trim() || undefined,
        dashboard_view: fixedForm.dashboard_view || 'nhatram',
        sort_order: Number(fixedForm.sort_order) || 0,
        is_priority: Boolean(fixedForm.is_priority),
        is_all_wo: false,
        wo_codes: codes,
      });
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setFixedForm((prev) => ({
          ...prev,
          wo_codes_text: prev.wo_codes_text ? prev.wo_codes_text + '\n' + text : text,
        }));
      }
    } catch {
      alert('Trình duyệt chưa cấp quyền đọc clipboard. Vui lòng bấm Ctrl + V vào ô bên dưới để dán.');
    }
  };

  const renderViewBadge = (view) => {
    if (view === 'codien') {
      return (
        <span className="badge badge-info" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
          Cơ Điện
        </span>
      );
    }
    if (view === 'all') {
      return (
        <span className="badge badge-primary" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
          Cả 2 mục
        </span>
      );
    }
    return (
      <span className="badge badge-warning" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
        Nhà Trạm
      </span>
    );
  };

  const parsedCount = parseTaskCodes(fixedForm.wo_codes_text).length;
  const isMutating = createFixedWoMutation.isPending || updateFixedWoMutation.isPending;

  return (
    <div
      id="admin-sec-fixed-wo"
      className="table-card"
      style={{
        padding: '22px 24px',
        marginBottom: '28px',
        border: '1px solid rgba(245, 158, 11, 0.4)',
        background: 'var(--bg-secondary)',
      }}
    >
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '18px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(245, 158, 11, 0.14)',
              color: '#f59e0b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FileSpreadsheet size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0 }}>
              Quản Lý Báo Cáo Cố Định WO
            </h3>
            <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
              Tạo bảng báo cáo theo danh sách mã WO cố định được import, tự động đối soát với dữ liệu log theo Cụm và Nhân viên.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleOpenCreateModal}
          style={{
            padding: '9px 18px',
            fontSize: '0.86rem',
            fontWeight: 700,
            gap: '6px',
            background: '#f59e0b',
            borderColor: '#f59e0b',
            color: '#ffffff',
            boxShadow: '0 2px 8px rgba(245, 158, 11, 0.25)',
          }}
        >
          <Plus size={16} />
          Tạo Báo Cáo Cố Định Mới
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '14px',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '10px 14px',
          background: 'var(--bg-tertiary)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-color)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Danh sách ({filteredReports.length}):
          </span>
          <div style={{ display: 'inline-flex', gap: '4px' }}>
            {[
              { id: 'all', label: 'Tất cả' },
              { id: 'nhatram', label: 'Nhà Trạm' },
              { id: 'codien', label: 'Cơ Điện' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewFilter(tab.id)}
                className={`btn ${viewFilter === tab.id ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 12px', fontSize: '0.76rem', fontWeight: 700 }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="search-input-box" style={{ width: '280px' }}>
          <Search size={14} className="search-icon" />
          <input
            type="text"
            placeholder="Tìm kiếm tên báo cáo, mô tả, nhãn..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            style={{ padding: '6px 10px 6px 32px', fontSize: '0.82rem' }}
          />
        </div>
      </div>

      {/* Bảng danh sách các báo cáo cố định WO */}
      <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
        <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ width: '45px', textAlign: 'center' }}>STT</th>
              <th style={{ width: '60px', textAlign: 'center' }}>Thứ Tự</th>
              <th style={{ minWidth: '200px', textAlign: 'left' }}>Tên Báo Cáo Cố Định WO</th>
              <th style={{ width: '125px', textAlign: 'center' }}>Vị Trí Dashboard</th>
              <th style={{ width: '120px', textAlign: 'center' }}>Tổng WO Nạp</th>
              <th style={{ width: '140px', textAlign: 'center' }}>Khớp Trong Log</th>
              <th style={{ width: '100px', textAlign: 'center' }}>Tỉ Lệ Đóng</th>
              <th style={{ width: '130px', textAlign: 'center' }}>Đã / Tồn / Quá</th>
              <th style={{ width: '115px', textAlign: 'center' }}>Ngày Tạo</th>
              <th style={{ width: '175px', textAlign: 'center' }}>Thao Tác</th>
            </tr>
          </thead>
          <tbody>
            {loadingFixedWo ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                  Đang tải danh sách báo cáo cố định...
                </td>
              </tr>
            ) : filteredReports.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                  <div style={{ marginBottom: '10px' }}>
                    {searchFilter || viewFilter !== 'all'
                      ? 'Không tìm thấy báo cáo cố định nào phù hợp.'
                      : 'Chưa có danh mục báo cáo cố định WO nào.'}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleOpenCreateModal}
                    style={{ padding: '6px 14px', fontSize: '0.82rem', background: '#f59e0b', borderColor: '#f59e0b' }}
                  >
                    <Plus size={14} /> Tạo Báo Cáo Cố Định Đầu Tiên
                  </button>
                </td>
              </tr>
            ) : (
              filteredReports.map((rep, idx) => {
                const matched = rep.matched_wos || 0;
                const totalWos = rep.total_wos || 0;
                const unmatched = Math.max(0, totalWos - matched);
                const smm = rep.summary || { total: 0, closed: 0, pending: 0, overdue: 0, completion_rate: 0 };
                return (
                  <tr key={rep.id} className="excel-row">
                    <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{idx + 1}</td>
                    <td style={{ textAlign: 'center', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{rep.sort_order ?? 0}</td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {rep.icon && (
                            <span
                              style={{
                                fontSize: '0.72rem',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-color)',
                                fontWeight: 700,
                              }}
                            >
                              {rep.icon}
                            </span>
                          )}
                          <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{rep.name}</strong>
                          {rep.is_priority && (
                            <span className="badge badge-warning" style={{ fontSize: '0.68rem', padding: '1px 6px', fontWeight: 700 }}>
                              Ưu tiên
                            </span>
                          )}
                        </div>
                        {rep.description && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{rep.description}</span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>{renderViewBadge(rep.dashboard_view)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '0.8rem' }}>
                        {totalWos.toLocaleString()} WO
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                        <span className="badge badge-success" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: '0.76rem' }}>
                          {matched.toLocaleString()} khớp log
                        </span>
                        {unmatched > 0 && (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            ({unmatched.toLocaleString()} chưa có trong log)
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span
                        style={{
                          fontWeight: 800,
                          fontFamily: 'var(--font-mono)',
                          color: smm.completion_rate >= 80 ? 'var(--success-dark)' : 'var(--brand-primary)',
                        }}
                      >
                        {smm.completion_rate}%
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontFamily: 'var(--font-mono)' }}>
                        <span style={{ color: 'var(--success-dark)', fontWeight: 700 }} title="Đã hoàn thành đóng">
                          {smm.closed.toLocaleString()}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>/</span>
                        <span style={{ color: 'var(--warning-dark)', fontWeight: 700 }} title="Đang tồn">
                          {smm.pending.toLocaleString()}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>/</span>
                        <span style={{ color: 'var(--danger-dark)', fontWeight: 700 }} title="Quá hạn">
                          {smm.overdue.toLocaleString()}
                        </span>
                      </div>
                    </td>
                    <td style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {formatDate(rep.created_at)}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            setViewingFixedWo(rep);
                            setViewWoSearch('');
                            setViewWoFilter('all');
                          }}
                          title="Xem danh sách mã WO"
                          style={{ padding: '4px 8px', fontSize: '0.74rem', gap: '4px' }}
                        >
                          <Eye size={13} /> Xem WO
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => handleOpenEditModal(rep)}
                          title="Chỉnh sửa báo cáo"
                          style={{ padding: '4px 8px', fontSize: '0.74rem', gap: '4px' }}
                        >
                          <Pencil size={13} /> Sửa
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            if (window.confirm(`Bạn có chắc chắn muốn xóa danh mục báo cáo cố định "${rep.name}"?`)) {
                              deleteFixedWoMutation.mutate(rep.id);
                            }
                          }}
                          title="Xóa danh mục báo cáo cố định"
                          style={{ padding: '4px 8px', fontSize: '0.74rem', color: 'var(--danger-dark)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Xem Danh Sách Mã WO của Báo Cáo Cố Định */}
      {viewingFixedWo && (
        <div
          className="modal-overlay"
          onClick={() => setViewingFixedWo(null)}
          style={{ zIndex: 100 }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '850px',
              width: '94vw',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
              borderRadius: 'var(--radius-xl)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '16px 22px',
                background: 'var(--bg-secondary)',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="badge badge-warning" style={{ fontSize: '0.8rem', fontWeight: 800, padding: '4px 10px', gap: '5px' }}>
                  <FileSpreadsheet size={14} /> Danh Sách Mã WO
                </span>
                <strong style={{ fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                  {viewingFixedWo.name}
                </strong>
              </div>

              <button
                type="button"
                className="btn btn-outline btn-icon"
                onClick={() => setViewingFixedWo(null)}
                style={{ width: '30px', height: '30px', borderRadius: '50%' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '14px 22px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                <div style={{ background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', fontWeight: 600 }}>TỔNG MÃ WO NẠP</span>
                  <strong style={{ fontSize: '1.15rem', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                    {(viewingWoData?.total_wos ?? viewingFixedWo.total_wos ?? 0).toLocaleString()}
                  </strong>
                </div>

                <div style={{ background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--success-dark)', display: 'block', fontWeight: 600 }}>KHỚP TRONG LOG HIỆN TẠI</span>
                  <strong style={{ fontSize: '1.15rem', color: 'var(--success-dark)', fontFamily: 'var(--font-mono)' }}>
                    {(viewingWoData?.matched_count ?? viewingFixedWo.matched_wos ?? 0).toLocaleString()}
                  </strong>
                </div>

                <div style={{ background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--warning-dark)', display: 'block', fontWeight: 600 }}>CHƯA THẤY TRONG LOG</span>
                  <strong style={{ fontSize: '1.15rem', color: 'var(--warning-dark)', fontFamily: 'var(--font-mono)' }}>
                    {(viewingWoData?.unmatched_count ?? Math.max(0, (viewingFixedWo.total_wos || 0) - (viewingFixedWo.matched_wos || 0))).toLocaleString()}
                  </strong>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: '220px', maxWidth: '360px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    className="select-filter"
                    placeholder="Tìm mã WO..."
                    value={viewWoSearch}
                    onChange={(e) => setViewWoSearch(e.target.value)}
                    style={{ width: '100%', padding: '6px 12px 6px 32px', fontSize: '0.82rem' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    className={`btn ${viewWoFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setViewWoFilter('all')}
                    style={{ padding: '5px 12px', fontSize: '0.76rem' }}
                  >
                    Tất cả
                  </button>
                  <button
                    type="button"
                    className={`btn ${viewWoFilter === 'matched' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setViewWoFilter('matched')}
                    style={{ padding: '5px 12px', fontSize: '0.76rem', color: viewWoFilter === 'matched' ? '#fff' : 'var(--success-dark)' }}
                  >
                    Đã khớp log
                  </button>
                  <button
                    type="button"
                    className={`btn ${viewWoFilter === 'unmatched' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setViewWoFilter('unmatched')}
                    style={{ padding: '5px 12px', fontSize: '0.76rem', color: viewWoFilter === 'unmatched' ? '#fff' : 'var(--warning-dark)' }}
                  >
                    Chưa khớp
                  </button>
                </div>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 22px' }}>
              {loadingViewingWo ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                  Đang tải danh sách mã WO...
                </div>
              ) : !viewingWoData?.items || viewingWoData.items.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                  Không tìm thấy mã WO nào phù hợp bộ lọc.
                </div>
              ) : (
                <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '50px', textAlign: 'center' }}>STT</th>
                      <th style={{ textAlign: 'left' }}>Mã Công Việc (WO Code)</th>
                      <th style={{ width: '180px', textAlign: 'center' }}>Đối Soát Trong Log</th>
                      <th style={{ width: '130px', textAlign: 'center' }}>Trạng Thái</th>
                      <th style={{ width: '150px', textAlign: 'left' }}>Ghi Chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewingWoData.items.map((it, idx) => (
                      <tr key={it.ma_cong_viec} className="excel-row">
                        <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem' }}>{idx + 1}</td>
                        <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--brand-primary)', fontSize: '0.86rem' }}>
                          {it.ma_cong_viec}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {it.is_matched ? (
                            <span className="badge badge-success" style={{ fontSize: '0.74rem', padding: '2px 8px' }}>
                              Đã có trong log
                            </span>
                          ) : (
                            <span className="badge badge-neutral" style={{ fontSize: '0.74rem', padding: '2px 8px', color: 'var(--text-muted)' }}>
                              Không có trong log
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {it.is_matched ? (
                            <span
                              className={`badge ${['Đóng', 'FT hoàn thành', 'FT Hoàn thành', 'FT Hoàn Thành'].includes(it.trang_thai) ? 'badge-success' : 'badge-warning'}`}
                              style={{ fontSize: '0.75rem', padding: '2px 8px' }}
                            >
                              {it.trang_thai || 'Đóng'}
                            </span>
                          ) : (
                            <span className="badge badge-warning" style={{ fontSize: '0.75rem', padding: '2px 8px', fontWeight: 700 }}>
                              Đã giao FT
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.82rem', color: !it.is_matched ? 'var(--brand-primary)' : 'var(--text-secondary)', fontWeight: !it.is_matched ? 700 : 400 }}>
                          {it.ghi_chu || (!it.is_matched ? '(IS KL)' : '--')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ padding: '12px 22px', background: 'var(--bg-secondary)', borderTop: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Hiển thị tối đa 1,000 mã WO trên trang xem nhanh
              </span>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setViewingFixedWo(null)}
                style={{ padding: '6px 16px', fontSize: '0.82rem' }}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tạo / Chỉnh Sửa Báo Cáo Cố Định WO */}
      {formModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setFormModalOpen(false)}
          style={{ zIndex: 10000 }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '640px', width: '95vw', maxHeight: '90vh' }}
          >
            {/* Sticky Header */}
            <div className="modal-header" style={{ padding: '16px 22px' }}>
              <h3 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                {fixedForm.id ? <Pencil size={18} style={{ color: '#f59e0b' }} /> : <Plus size={18} style={{ color: '#f59e0b' }} />}
                {fixedForm.id ? 'Chỉnh Sửa Báo Cáo Cố Định WO' : 'Tạo Báo Cáo Cố Định WO Mới'}
              </h3>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setFormModalOpen(false)}
                style={{ padding: '5px', borderRadius: '50%' }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div className="modal-body" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Section 1: Thông tin cơ bản */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#d97706', letterSpacing: '0.04em' }}>
                    1. THÔNG TIN BÁO CÁO
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                      TÊN BẢNG BÁO CÁO CỐ ĐỊNH <span style={{ color: 'var(--danger)' }}>*</span>
                    </label>
                    <input
                      type="text"
                      className="select-filter"
                      placeholder="VD: All-WO-KH313, Danh Mục WO Tồn..."
                      value={fixedForm.name}
                      onChange={(e) => setFixedForm({ ...fixedForm, name: e.target.value })}
                      style={{ width: '100%', padding: '9px 12px', fontSize: '0.88rem' }}
                      required
                      autoFocus
                    />
                  </div>

                  <IconTextInput
                    value={fixedForm.icon}
                    onChange={(val) => setFixedForm({ ...fixedForm, icon: val })}
                  />

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                      MÔ TẢ / GHI CHÚ (TÙY CHỌN)
                    </label>
                    <input
                      type="text"
                      className="select-filter"
                      placeholder="Ghi chú mục đích của danh mục báo cáo này..."
                      value={fixedForm.description}
                      onChange={(e) => setFixedForm({ ...fixedForm, description: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.85rem' }}
                    />
                  </div>
                </div>

                {/* Section 2: Vị trí Dashboard */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#d97706', letterSpacing: '0.04em' }}>
                    2. VỊ TRÍ & HIỂN THỊ TRÊN DASHBOARD
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                        VỊ TRÍ HIỂN THỊ <span style={{ color: 'var(--danger)' }}>*</span>
                      </label>
                      <select
                        className="select-filter"
                        value={fixedForm.dashboard_view}
                        onChange={(e) => setFixedForm({ ...fixedForm, dashboard_view: e.target.value })}
                        style={{ width: '100%', padding: '8px 12px', fontSize: '0.86rem', fontWeight: 600 }}
                      >
                        <option value="nhatram">3. Báo Cáo Nhà Trạm</option>
                        <option value="codien">2. Báo Cáo Cơ Điện</option>
                        <option value="all">Cả 2 (Nhà Trạm & Cơ Điện)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                        THỨ TỰ SẮP XẾP CARD
                      </label>
                      <input
                        type="number"
                        className="select-filter"
                        value={fixedForm.sort_order}
                        onChange={(e) => setFixedForm({ ...fixedForm, sort_order: e.target.value })}
                        style={{ width: '100%', padding: '8px 12px', fontSize: '0.86rem' }}
                      />
                    </div>
                  </div>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.83rem', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(fixedForm.is_priority)}
                      onChange={(e) => setFixedForm({ ...fixedForm, is_priority: e.target.checked })}
                      style={{ width: '15px', height: '15px', accentColor: '#f59e0b', cursor: 'pointer' }}
                    />
                    <span>Báo Cáo Ưu Tiên (Hiển thị ngay ở nhóm đầu Dashboard)</span>
                  </label>
                </div>

                {/* Section 3: Danh sách mã WO */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#d97706', letterSpacing: '0.04em' }}>
                      3. DANH SÁCH MÃ WO {fixedForm.id ? `(HIỆN CÓ ${fixedForm.total_wos.toLocaleString()} WO)` : '*'}
                    </span>

                    {(fixedForm.id ? fixedForm.mode !== 'keep' : true) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {parsedCount > 0 && (
                          <span className="badge badge-info" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
                            {parsedCount.toLocaleString()} mã WO
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={handlePasteClipboard}
                          style={{ padding: '3px 9px', fontSize: '0.74rem', gap: '4px' }}
                        >
                          <ClipboardPaste size={13} /> Dán clipboard
                        </button>
                        {fixedForm.wo_codes_text && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => setFixedForm({ ...fixedForm, wo_codes_text: '' })}
                            style={{ padding: '3px 9px', fontSize: '0.74rem', color: 'var(--danger-dark)' }}
                          >
                            Xóa trắng
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {fixedForm.id && (
                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                      {[
                        { val: 'keep', label: 'Giữ nguyên danh sách mã cũ' },
                        { val: 'append', label: 'Nạp thêm mã mới vào' },
                        { val: 'replace', label: 'Thay thế toàn bộ' },
                      ].map((opt) => (
                        <label key={opt.val} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                          <input
                            type="radio"
                            name="fixedWoMode"
                            value={opt.val}
                            checked={fixedForm.mode === opt.val}
                            onChange={() => setFixedForm({ ...fixedForm, mode: opt.val })}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  {(fixedForm.id ? fixedForm.mode !== 'keep' : true) && (
                    <>
                      <textarea
                        className="select-filter"
                        rows={6}
                        value={fixedForm.wo_codes_text}
                        onChange={(e) => setFixedForm({ ...fixedForm, wo_codes_text: e.target.value })}
                        placeholder="Dán danh sách mã WO vào đây (copy trực tiếp từ cột Excel, phân cách bởi xuống dòng, dấu phẩy, chấm phẩy hoặc khoảng trắng)..."
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          fontSize: '0.83rem',
                          fontFamily: 'var(--font-mono)',
                          resize: 'vertical',
                          lineHeight: 1.5,
                        }}
                      />
                      <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        Mã trùng lặp và khoảng trắng sẽ tự động được lọc sạch.
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Sticky Footer */}
              <div
                style={{
                  padding: '12px 22px',
                  borderTop: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: '10px',
                }}
              >
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setFormModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    isMutating ||
                    !fixedForm.name.trim() ||
                    (!fixedForm.id && parsedCount === 0) ||
                    (fixedForm.id && fixedForm.mode !== 'keep' && parsedCount === 0)
                  }
                  style={{ padding: '8px 22px', gap: '6px', fontWeight: 700, background: '#f59e0b', borderColor: '#f59e0b', color: '#fff' }}
                >
                  <Save size={15} />
                  {isMutating
                    ? 'Đang lưu...'
                    : fixedForm.id
                      ? 'Lưu Thay Đổi'
                      : `Tạo Báo Cáo (${parsedCount.toLocaleString()} WO)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
