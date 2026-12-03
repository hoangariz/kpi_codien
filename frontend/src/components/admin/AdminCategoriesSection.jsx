import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Layers,
  Search,
  Pencil,
  Trash2,
  Plus,
  X,
  Save,
  AlertCircle,
  Check,
} from 'lucide-react';
import { reportCategoryApi } from '../../api/reportCategoryApi';
import { metaApi } from '../../api/metaApi';
import IconTextInput from './IconTextInput';

const VIEW_LABELS = {
  codien: 'Cơ Điện',
  nhatram: 'Nhà Trạm',
  all: 'Cơ Điện & Nhà Trạm',
};

const EMPTY_FORM = {
  id: null,
  name: '',
  icon: '',
  description: '',
  dashboard_view: 'codien',
  sort_order: 0,
  is_priority: false,
  exclude_closed_prior_months: true,
  filter_mode: 'by_loai',
  filter_values: [],
  other_sub_category_name: 'Còn lại / Khác',
};

const EMPTY_SUB_FORM = {
  name: '',
  keyword: '',
  description: '',
  icon: '',
  sort_order: 0,
  is_standalone_table: false,
  dashboard_view: '',
  is_priority: false,
};

export default function AdminCategoriesSection({ selectedMonth }) {
  const queryClient = useQueryClient();

  // List filter state
  const [catSearchFilter, setCatSearchFilter] = useState('');
  const [viewFilter, setViewFilter] = useState('all'); // 'all' | 'codien' | 'nhatram'

  // Unified Create / Edit Category Modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState(EMPTY_FORM);
  const [catTypeSearch, setCatTypeSearch] = useState('');

  // Sub-categories State
  const [selectedCatForSub, setSelectedCatForSub] = useState(null);
  const [newSubForm, setNewSubForm] = useState(EMPTY_SUB_FORM);
  const [subKeywordError, setSubKeywordError] = useState('');
  const [editingSubCategory, setEditingSubCategory] = useState(null);
  const [editingOtherCatId, setEditingOtherCatId] = useState(null);
  const [editingOtherName, setEditingOtherName] = useState('');

  // Fetch report categories
  const { data: reportCategories, isLoading: loadingCategories, refetch: refetchCategories } = useQuery({
    queryKey: ['report-categories', selectedMonth],
    queryFn: () => reportCategoryApi.getCategories(selectedMonth),
  });

  // Fetch filter options
  const { data: filterOptions } = useQuery({
    queryKey: ['meta-filters'],
    queryFn: metaApi.getFilters,
  });
  const taskTypesList = filterOptions?.task_types || [];

  const filteredCategories = (reportCategories || []).filter((c) => {
    if (viewFilter !== 'all') {
      const v = c.dashboard_view || 'codien';
      if (v !== 'all' && v !== viewFilter) return false;
    }
    if (!catSearchFilter.trim()) return true;
    const term = catSearchFilter.trim().toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(term) ||
      (c.loai_cong_viec || '').toLowerCase().includes(term) ||
      (c.description || '').toLowerCase().includes(term) ||
      (c.icon || '').toLowerCase().includes(term)
    );
  });

  // Mutations
  const createCategoryMutation = useMutation({
    mutationFn: (data) => reportCategoryApi.createCategory(data),
    onSuccess: (res) => {
      setCatModalOpen(false);
      setCatForm(EMPTY_FORM);
      setCatTypeSearch('');
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      alert(`Đã tạo thành công bảng báo cáo "${res.name}"!`);
    },
    onError: (err) => {
      alert('Lỗi tạo bảng báo cáo: ' + (err.response?.data?.detail || err.message));
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, data }) => reportCategoryApi.updateCategory(id, data),
    onSuccess: (res) => {
      setCatModalOpen(false);
      setCatForm(EMPTY_FORM);
      setCatTypeSearch('');
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      queryClient.invalidateQueries({ queryKey: ['stats-maintenance-special'] });
      alert(`Đã cập nhật bảng báo cáo "${res.name}" thành công!`);
    },
    onError: (err) => {
      alert('Lỗi cập nhật bảng báo cáo: ' + (err.response?.data?.detail || err.message));
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (id) => reportCategoryApi.deleteCategory(id),
    onSuccess: () => {
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      alert('Đã xoá bảng báo cáo thành công!');
    },
    onError: (err) => {
      alert('Lỗi xoá bảng báo cáo: ' + (err.response?.data?.detail || err.message));
    },
  });

  const createSubCategoryMutation = useMutation({
    mutationFn: ({ categoryId, data }) => reportCategoryApi.createSubCategory(categoryId, data),
    onSuccess: (res) => {
      setNewSubForm(EMPTY_SUB_FORM);
      setSubKeywordError('');
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      queryClient.invalidateQueries({ queryKey: ['stats-maintenance-special'] });
      alert(`Đã thêm thành công đầu việc con "${res.name}" với từ khóa "${res.keyword}"!`);
    },
    onError: (err) => {
      const detail = err.response?.data?.detail || err.message;
      setSubKeywordError(detail);
      alert('Lỗi thêm đầu việc con: ' + detail);
    },
  });

  const updateSubCategoryMutation = useMutation({
    mutationFn: ({ subId, data }) => reportCategoryApi.updateSubCategory(subId, data),
    onSuccess: (res) => {
      setEditingSubCategory(null);
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      queryClient.invalidateQueries({ queryKey: ['stats-maintenance-special'] });
      alert(`Đã cập nhật đầu việc con "${res.name}" thành công!`);
    },
    onError: (err) => {
      const detail = err.response?.data?.detail || err.message;
      alert('Lỗi cập nhật đầu việc con: ' + detail);
    },
  });

  const deleteSubCategoryMutation = useMutation({
    mutationFn: (subId) => reportCategoryApi.deleteSubCategory(subId),
    onSuccess: () => {
      refetchCategories();
      queryClient.invalidateQueries({ queryKey: ['report-categories'] });
      queryClient.invalidateQueries({ queryKey: ['stats-maintenance-special'] });
      alert('Đã xoá đầu việc con thành công!');
    },
    onError: (err) => {
      alert('Lỗi xoá đầu việc con: ' + (err.response?.data?.detail || err.message));
    },
  });

  // Modal Openers
  const handleOpenCreateModal = () => {
    setCatForm({
      ...EMPTY_FORM,
      dashboard_view: viewFilter === 'nhatram' ? 'nhatram' : 'codien',
      sort_order: (reportCategories?.length || 0) * 10,
    });
    setCatTypeSearch('');
    setCatModalOpen(true);
  };

  const handleOpenEditModal = (c) => {
    let parsedVals = [];
    try {
      parsedVals = JSON.parse(c.filter_values || '[]');
    } catch {
      parsedVals = c.loai_cong_viec ? [c.loai_cong_viec] : [];
    }
    if (!Array.isArray(parsedVals) && Array.isArray(c.filter_values)) {
      parsedVals = c.filter_values;
    }

    setCatForm({
      id: c.id,
      name: c.name || '',
      icon: c.icon || '',
      description: c.description || '',
      dashboard_view: c.dashboard_view || 'codien',
      sort_order: c.sort_order ?? 0,
      is_priority: Boolean(c.is_priority),
      exclude_closed_prior_months: c.exclude_closed_prior_months !== false,
      filter_mode: c.filter_mode || 'by_loai',
      filter_values: parsedVals,
      other_sub_category_name: c.other_sub_category_name || 'Còn lại / Khác',
    });
    setCatTypeSearch('');
    setCatModalOpen(true);
  };

  const handleSubmitCategoryModal = (e) => {
    e.preventDefault();
    if (!catForm.name.trim() || catForm.filter_values.length === 0) return;

    const payload = {
      name: catForm.name.trim(),
      icon: catForm.icon.trim(),
      description: catForm.description.trim(),
      dashboard_view: catForm.dashboard_view || 'codien',
      sort_order: Number(catForm.sort_order) || 0,
      is_priority: Boolean(catForm.is_priority),
      is_all_wo: false,
      exclude_closed_prior_months: catForm.exclude_closed_prior_months !== false,
      filter_mode: catForm.filter_mode,
      filter_values: catForm.filter_values,
    };

    if (catForm.id) {
      payload.other_sub_category_name = catForm.other_sub_category_name?.trim() || 'Còn lại / Khác';
      updateCategoryMutation.mutate({ id: catForm.id, data: payload });
    } else {
      payload.loai_cong_viec = '';
      createCategoryMutation.mutate(payload);
    }
  };

  // Sub-category handlers
  const handleAddSubCategory = (cat) => {
    setSubKeywordError('');
    const cleanName = newSubForm.name.trim();
    const cleanKw = newSubForm.keyword.trim();
    if (!cleanName || !cleanKw) {
      alert('Vui lòng nhập đầy đủ tên đầu việc con và từ khóa phân loại!');
      return;
    }

    const existingSubs = cat.sub_categories || [];
    const duplicate = existingSubs.find(
      (s) => (s.keyword || '').trim().toLowerCase() === cleanKw.toLowerCase()
    );
    if (duplicate) {
      const msg = `Lỗi: Từ khóa "${cleanKw}" đã tồn tại ở đầu việc con "${duplicate.name}"! Mỗi đầu việc con phải có từ khóa riêng biệt để phân loại chính xác.`;
      setSubKeywordError(msg);
      alert(msg);
      return;
    }

    createSubCategoryMutation.mutate({
      categoryId: cat.id,
      data: {
        name: cleanName,
        keyword: cleanKw,
        description: newSubForm.description.trim() || undefined,
        icon: newSubForm.icon.trim() || '',
        sort_order: Number(newSubForm.sort_order) || 0,
        is_standalone_table: Boolean(newSubForm.is_standalone_table),
        dashboard_view: newSubForm.is_standalone_table ? (newSubForm.dashboard_view || '') : '',
        is_priority: newSubForm.is_standalone_table ? Boolean(newSubForm.is_priority) : null,
      },
    });
  };

  const handleSaveSubEdit = (cat) => {
    if (!editingSubCategory) return;
    const cleanName = (editingSubCategory.name || '').trim();
    const cleanKw = (editingSubCategory.keyword || '').trim();
    if (!cleanName || !cleanKw) {
      alert('Tên đầu việc con và từ khóa không được để trống!');
      return;
    }
    const existingSubs = (cat.sub_categories || []).filter((s) => s.id !== editingSubCategory.id);
    const duplicate = existingSubs.find(
      (s) => (s.keyword || '').trim().toLowerCase() === cleanKw.toLowerCase()
    );
    if (duplicate) {
      alert(`Lỗi: Từ khóa "${cleanKw}" đã tồn tại ở đầu việc con "${duplicate.name}"!`);
      return;
    }

    const isStandalone = Boolean(editingSubCategory.is_standalone_table);
    updateSubCategoryMutation.mutate({
      subId: editingSubCategory.id,
      data: {
        name: cleanName,
        keyword: cleanKw,
        description: editingSubCategory.description ? editingSubCategory.description.trim() : '',
        icon: (editingSubCategory.icon || '').trim(),
        sort_order: Number(editingSubCategory.sort_order) || 0,
        is_standalone_table: isStandalone,
        dashboard_view: isStandalone ? (editingSubCategory.dashboard_view || '') : '',
        is_priority: isStandalone ? Boolean(editingSubCategory.is_priority) : false,
      },
    });
  };

  const handleSaveOtherSubName = (catId) => {
    const cleanName = editingOtherName.trim();
    if (!cleanName) {
      alert('Tên bảng không được để trống!');
      return;
    }
    updateCategoryMutation.mutate(
      {
        id: catId,
        data: { other_sub_category_name: cleanName },
      },
      {
        onSuccess: () => {
          setEditingOtherCatId(null);
          setEditingOtherName('');
        },
      }
    );
  };

  const renderViewBadge = (view) => {
    if (view === 'nhatram') {
      return (
        <span className="badge badge-warning" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
          Nhà Trạm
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
      <span className="badge badge-info" style={{ fontSize: '0.73rem', fontWeight: 700 }}>
        Cơ Điện
      </span>
    );
  };

  const isMutating = createCategoryMutation.isPending || updateCategoryMutation.isPending;

  return (
    <div
      id="admin-sec-categories"
      className="table-card"
      style={{
        padding: '22px 24px',
        marginBottom: '28px',
        border: '1px solid rgba(2, 132, 199, 0.35)',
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
              background: 'rgba(2, 132, 199, 0.12)',
              color: 'var(--brand-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Layers size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0 }}>
              Quản Lý Danh Mục Loại Báo Cáo
            </h3>
            <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
              Cấu hình bảng báo cáo theo loại công việc hoặc hệ thống, tùy chỉnh icon/nhãn và vị trí từng bảng độc lập trên Dashboard.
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
            boxShadow: '0 2px 8px rgba(2, 132, 199, 0.25)',
          }}
        >
          <Plus size={16} />
          Tạo Bảng Báo Cáo Mới
        </button>
      </div>

      {/* Filter & Search Toolbar */}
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
            Danh sách ({filteredCategories.length}):
          </span>
          <div style={{ display: 'inline-flex', gap: '4px' }}>
            {[
              { id: 'all', label: 'Tất cả' },
              { id: 'codien', label: 'Cơ Điện' },
              { id: 'nhatram', label: 'Nhà Trạm' },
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
            placeholder="Tìm kiếm tên bảng, loại việc, nhãn..."
            value={catSearchFilter}
            onChange={(e) => setCatSearchFilter(e.target.value)}
            style={{ padding: '6px 10px 6px 32px', fontSize: '0.82rem' }}
          />
        </div>
      </div>

      {/* Categories Table */}
      <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
        <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ width: '45px', textAlign: 'center' }}>STT</th>
              <th style={{ width: '65px', textAlign: 'center' }}>Thứ Tự</th>
              <th style={{ minWidth: '200px', textAlign: 'left' }}>Tên Bảng Báo Cáo</th>
              <th style={{ width: '125px', textAlign: 'center' }}>Vị Trí Dashboard</th>
              <th style={{ minWidth: '220px', textAlign: 'left' }}>Quy Tắc Lọc Công Việc</th>
              <th style={{ width: '115px', textAlign: 'center' }}>Tháng Trước</th>
              <th style={{ width: '190px', textAlign: 'center' }}>Đầu Việc Con</th>
              <th style={{ width: '110px', textAlign: 'center' }}>Thao Tác</th>
            </tr>
          </thead>
          <tbody>
            {loadingCategories ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>
                  Đang tải danh mục báo cáo...
                </td>
              </tr>
            ) : filteredCategories.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                  <div style={{ marginBottom: '10px' }}>
                    {catSearchFilter || viewFilter !== 'all'
                      ? 'Không tìm thấy bảng báo cáo nào phù hợp.'
                      : 'Chưa có bảng báo cáo nào.'}
                  </div>
                  <button type="button" className="btn btn-primary" onClick={handleOpenCreateModal} style={{ padding: '6px 14px', fontSize: '0.82rem' }}>
                    <Plus size={14} /> Tạo Bảng Báo Cáo Đầu Tiên
                  </button>
                </td>
              </tr>
            ) : (
              filteredCategories.map((c, idx) => (
                <React.Fragment key={c.id}>
                  <tr
                    className="excel-row"
                    style={{ background: selectedCatForSub === c.id ? 'rgba(2, 132, 199, 0.05)' : undefined }}
                  >
                    <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{idx + 1}</td>
                    <td style={{ textAlign: 'center', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                      {c.sort_order ?? 0}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {c.icon && (
                            <span
                              style={{
                                fontSize: '0.72rem',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-color)',
                                fontWeight: 700,
                              }}
                              title="Icon / Nhãn hiển thị"
                            >
                              {c.icon}
                            </span>
                          )}
                          <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{c.name}</strong>
                          {c.is_priority && (
                            <span className="badge badge-warning" style={{ fontSize: '0.68rem', padding: '1px 6px', fontWeight: 700 }}>
                              Ưu tiên
                            </span>
                          )}
                        </div>
                        {c.description && (
                          <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>{c.description}</span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>{renderViewBadge(c.dashboard_view)}</td>
                    <td>
                      {c.filter_mode === 'by_system' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <span style={{ fontSize: '0.71rem', fontWeight: 700, color: '#8b5cf6' }}>
                            LỌC THEO HỆ THỐNG:
                          </span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                            {(() => {
                              try {
                                const vals = Array.isArray(c.filter_values)
                                  ? c.filter_values
                                  : JSON.parse(c.filter_values || '[]');
                                return vals.map((v) => (
                                  <span key={v} className="badge badge-info" style={{ fontSize: '0.72rem', padding: '1px 7px' }}>
                                    {v}
                                  </span>
                                ));
                              } catch {
                                return <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{c.filter_values || '--'}</span>;
                              }
                            })()}
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {c.filter_values && (Array.isArray(c.filter_values) ? c.filter_values.length > 0 : true) ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                              {(() => {
                                try {
                                  const vals = Array.isArray(c.filter_values)
                                    ? c.filter_values
                                    : JSON.parse(c.filter_values || '[]');
                                  return vals.map((v) => (
                                    <span
                                      key={v}
                                      className="badge badge-neutral"
                                      style={{
                                        fontSize: '0.72rem',
                                        padding: '1px 6px',
                                        maxWidth: '230px',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                      title={v}
                                    >
                                      {v}
                                    </span>
                                  ));
                                } catch {
                                  return <span style={{ fontSize: '0.75rem' }}>{c.loai_cong_viec}</span>;
                                }
                              })()}
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                              {c.loai_cong_viec || '--'}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span
                        className={`badge ${c.exclude_closed_prior_months !== false ? 'badge-success' : 'badge-warning'}`}
                        style={{ fontSize: '0.72rem' }}
                      >
                        {c.exclude_closed_prior_months !== false ? 'Loại bỏ đóng' : 'Giữ tất cả'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <button
                        type="button"
                        className={`btn ${selectedCatForSub === c.id ? 'btn-primary' : 'btn-outline'}`}
                        onClick={() => {
                          setSelectedCatForSub(selectedCatForSub === c.id ? null : c.id);
                          setNewSubForm(EMPTY_SUB_FORM);
                          setSubKeywordError('');
                          setEditingSubCategory(null);
                          setEditingOtherCatId(null);
                        }}
                        style={{ padding: '4px 10px', fontSize: '0.76rem', gap: '5px' }}
                      >
                        {c.sub_categories ? `${c.sub_categories.length} Đầu việc con` : 'Cấu hình'}
                        {c.sub_categories && c.sub_categories.some((s) => s.is_standalone_table) && (
                          <span
                            style={{
                              background: '#10b981',
                              color: '#fff',
                              borderRadius: '8px',
                              padding: '1px 6px',
                              fontSize: '0.66rem',
                              fontWeight: 800,
                            }}
                          >
                            {c.sub_categories.filter((s) => s.is_standalone_table).length} độc lập
                          </span>
                        )}
                      </button>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => handleOpenEditModal(c)}
                          title="Chỉnh sửa bảng này"
                          style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            if (window.confirm(`Bạn có chắc chắn muốn xoá bảng báo cáo "${c.name}"?`)) {
                              deleteCategoryMutation.mutate(c.id);
                            }
                          }}
                          title="Xoá bảng này"
                          style={{ padding: '4px 8px', fontSize: '0.74rem', color: 'var(--danger-dark)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* Panel mở rộng cấu hình Đầu việc con */}
                  {selectedCatForSub === c.id && (
                    <tr style={{ background: 'var(--bg-tertiary)' }}>
                      <td colSpan={8} style={{ padding: '16px 20px', borderBottom: '2px solid var(--border-color)' }}>
                        <div
                          style={{
                            background: 'var(--bg-secondary)',
                            border: '1px solid rgba(2, 132, 199, 0.3)',
                            borderRadius: 'var(--radius-md)',
                            padding: '16px 18px',
                            boxShadow: 'var(--shadow-sm)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginBottom: '12px',
                              flexWrap: 'wrap',
                              gap: '8px',
                            }}
                          >
                            <div>
                              <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>Cấu Hình Đầu Việc Con Cho:</span>
                                <span style={{ color: 'var(--brand-primary)' }}>{c.name}</span>
                              </h4>
                              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '3px 0 0 0' }}>
                                Gom theo từ khóa trong cột <strong>"Nội dung công việc"</strong>. Khi chọn <strong>Hiển thị thành 1 Bảng Độc Lập</strong>, bạn có thể tùy chỉnh riêng <strong>Vị trí hiển thị trên Dashboard</strong>, thứ tự và icon/nhãn cho bảng đó.
                              </p>
                            </div>

                            <button
                              type="button"
                              className="btn btn-outline"
                              onClick={() => {
                                setSelectedCatForSub(null);
                                setEditingSubCategory(null);
                                setEditingOtherCatId(null);
                              }}
                              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                            >
                              Đóng
                            </button>
                          </div>

                          {subKeywordError && (
                            <div
                              style={{
                                background: 'rgba(239, 68, 68, 0.1)',
                                border: '1px solid var(--danger)',
                                color: 'var(--danger-dark)',
                                padding: '8px 12px',
                                borderRadius: '6px',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                marginBottom: '12px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                              }}
                            >
                              <AlertCircle size={16} />
                              <span>{subKeywordError}</span>
                            </div>
                          )}

                          {/* Danh sách đầu việc con hiện có */}
                          <div style={{ marginBottom: '16px' }}>
                            <div style={{ marginBottom: '8px' }}>
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                ĐẦU VIỆC CON ĐÃ CẤU HÌNH ({(c.sub_categories || []).length} theo từ khóa + 1 bảng còn lại/mặc định):
                              </span>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '10px' }}>
                              {(c.sub_categories || []).map((sub) => {
                                const isEditing = editingSubCategory?.id === sub.id;
                                if (isEditing) {
                                  return (
                                    <div
                                      key={sub.id}
                                      style={{
                                        padding: '14px',
                                        background: 'var(--bg-tertiary)',
                                        border: '1.5px solid var(--brand-primary)',
                                        borderRadius: 'var(--radius-sm)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '10px',
                                        boxShadow: '0 2px 8px rgba(2, 132, 199, 0.15)',
                                      }}
                                    >
                                      <strong style={{ fontSize: '0.8rem', color: 'var(--brand-primary)' }}>
                                        SỬA ĐẦU VIỆC CON #{sub.id}
                                      </strong>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '8px' }}>
                                        <div>
                                          <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, marginBottom: '2px', color: 'var(--text-secondary)' }}>
                                            Tên đầu việc con *
                                          </label>
                                          <input
                                            type="text"
                                            className="select-filter"
                                            value={editingSubCategory.name}
                                            onChange={(e) => setEditingSubCategory({ ...editingSubCategory, name: e.target.value })}
                                            placeholder="Tên đầu việc con..."
                                            style={{ width: '100%', padding: '6px 8px', fontSize: '0.82rem' }}
                                          />
                                        </div>
                                        <div>
                                          <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, marginBottom: '2px', color: 'var(--text-secondary)' }}>
                                            Từ khóa *
                                          </label>
                                          <input
                                            type="text"
                                            className="select-filter"
                                            value={editingSubCategory.keyword}
                                            onChange={(e) => setEditingSubCategory({ ...editingSubCategory, keyword: e.target.value })}
                                            placeholder="Từ khóa..."
                                            style={{ width: '100%', padding: '6px 8px', fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}
                                          />
                                        </div>
                                      </div>

                                      <input
                                        type="text"
                                        className="select-filter"
                                        value={editingSubCategory.description || ''}
                                        onChange={(e) => setEditingSubCategory({ ...editingSubCategory, description: e.target.value })}
                                        placeholder="Mô tả bổ sung (tùy chọn)..."
                                        style={{ width: '100%', padding: '6px 8px', fontSize: '0.78rem' }}
                                      />

                                      <IconTextInput
                                        compact
                                        value={editingSubCategory.icon || ''}
                                        onChange={(val) => setEditingSubCategory({ ...editingSubCategory, icon: val })}
                                      />

                                      <label
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          fontSize: '0.8rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                          userSelect: 'none',
                                          background: 'rgba(2, 132, 199, 0.08)',
                                          padding: '6px 10px',
                                          borderRadius: '6px',
                                        }}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={Boolean(editingSubCategory.is_standalone_table)}
                                          onChange={(e) =>
                                            setEditingSubCategory({
                                              ...editingSubCategory,
                                              is_standalone_table: e.target.checked,
                                            })
                                          }
                                          style={{ accentColor: 'var(--brand-primary)', width: '15px', height: '15px' }}
                                        />
                                        <span>Hiển thị thành 1 Bảng Độc Lập riêng ngoài giao diện</span>
                                      </label>

                                      {editingSubCategory.is_standalone_table && (
                                        <div
                                          style={{
                                            padding: '10px',
                                            background: 'var(--bg-secondary)',
                                            border: '1px solid rgba(16, 185, 129, 0.4)',
                                            borderRadius: '6px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '8px',
                                          }}
                                        >
                                          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '8px' }}>
                                            <div>
                                              <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, marginBottom: '3px', color: 'var(--text-secondary)' }}>
                                                VỊ TRÍ HIỂN THỊ TRÊN DASHBOARD
                                              </label>
                                              <select
                                                className="select-filter"
                                                value={editingSubCategory.dashboard_view || ''}
                                                onChange={(e) =>
                                                  setEditingSubCategory({ ...editingSubCategory, dashboard_view: e.target.value })
                                                }
                                                style={{ width: '100%', padding: '5px 8px', fontSize: '0.8rem', fontWeight: 600 }}
                                              >
                                                <option value="">
                                                  Theo đầu việc mẹ ({VIEW_LABELS[c.dashboard_view] || 'Cơ Điện'})
                                                </option>
                                                <option value="codien">2. Báo Cáo Cơ Điện</option>
                                                <option value="nhatram">3. Báo Cáo Nhà Trạm</option>
                                                <option value="all">Cả 2 (Cơ Điện & Nhà Trạm)</option>
                                              </select>
                                            </div>
                                            <div>
                                              <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, marginBottom: '3px', color: 'var(--text-secondary)' }}>
                                                THỨ TỰ CARD
                                              </label>
                                              <input
                                                type="number"
                                                className="select-filter"
                                                value={editingSubCategory.sort_order ?? 0}
                                                onChange={(e) =>
                                                  setEditingSubCategory({ ...editingSubCategory, sort_order: e.target.value })
                                                }
                                                style={{ width: '100%', padding: '5px 8px', fontSize: '0.8rem' }}
                                              />
                                            </div>
                                          </div>

                                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.77rem', fontWeight: 600, cursor: 'pointer' }}>
                                            <input
                                              type="checkbox"
                                              checked={Boolean(editingSubCategory.is_priority)}
                                              onChange={(e) =>
                                                setEditingSubCategory({ ...editingSubCategory, is_priority: e.target.checked })
                                              }
                                              style={{ accentColor: '#f59e0b', width: '14px', height: '14px' }}
                                            />
                                            <span>Đưa vào nhóm Báo Cáo Ưu Tiên trên Dashboard</span>
                                          </label>
                                        </div>
                                      )}

                                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                        <button
                                          type="button"
                                          className="btn btn-outline"
                                          onClick={() => setEditingSubCategory(null)}
                                          style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                                        >
                                          <X size={12} /> Hủy
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-primary"
                                          onClick={() => handleSaveSubEdit(c)}
                                          disabled={updateSubCategoryMutation.isPending || !editingSubCategory.name?.trim() || !editingSubCategory.keyword?.trim()}
                                          style={{ padding: '4px 14px', fontSize: '0.75rem', fontWeight: 700 }}
                                        >
                                          <Save size={12} /> {updateSubCategoryMutation.isPending ? 'Đang lưu...' : 'Lưu'}
                                        </button>
                                      </div>
                                    </div>
                                  );
                                }

                                const effView = sub.dashboard_view || c.dashboard_view || 'codien';
                                return (
                                  <div
                                    key={sub.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      padding: '10px 14px',
                                      background: 'var(--bg-tertiary)',
                                      border: sub.is_standalone_table ? '1.5px solid #10b981' : '1px solid var(--border-color)',
                                      borderRadius: 'var(--radius-sm)',
                                      gap: '8px',
                                    }}
                                  >
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                        {sub.icon && (
                                          <span
                                            style={{
                                              fontSize: '0.72rem',
                                              padding: '1px 6px',
                                              borderRadius: '4px',
                                              background: 'var(--bg-secondary)',
                                              border: '1px solid var(--border-color)',
                                              fontWeight: 700,
                                            }}
                                          >
                                            {sub.icon}
                                          </span>
                                        )}
                                        <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{sub.name}</strong>
                                        {sub.is_standalone_table && (
                                          <span className="badge badge-success" style={{ fontSize: '0.67rem', padding: '1px 6px', fontWeight: 700 }}>
                                            Độc lập • {sub.dashboard_view ? VIEW_LABELS[sub.dashboard_view] || sub.dashboard_view : `Theo mẹ (${VIEW_LABELS[effView] || effView})`}
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Từ khóa:</span>
                                        <span
                                          style={{
                                            padding: '1px 6px',
                                            borderRadius: '4px',
                                            background: 'rgba(2, 132, 199, 0.15)',
                                            color: 'var(--brand-primary)',
                                            fontFamily: 'var(--font-mono)',
                                            fontSize: '0.74rem',
                                            fontWeight: 800,
                                          }}
                                        >
                                          {sub.keyword}
                                        </span>
                                        {sub.is_standalone_table && (
                                          <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                                            • Thứ tự: {sub.sort_order ?? 0}
                                          </span>
                                        )}
                                      </div>
                                      {sub.description && (
                                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                                          {sub.description}
                                        </span>
                                      )}
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                                      <button
                                        type="button"
                                        className="btn btn-outline"
                                        onClick={() =>
                                          setEditingSubCategory({
                                            id: sub.id,
                                            name: sub.name,
                                            keyword: sub.keyword,
                                            description: sub.description || '',
                                            icon: sub.icon || '',
                                            sort_order: sub.sort_order ?? 0,
                                            is_standalone_table: Boolean(sub.is_standalone_table),
                                            dashboard_view: sub.dashboard_view || '',
                                            is_priority: sub.is_priority !== null && sub.is_priority !== undefined ? Boolean(sub.is_priority) : Boolean(c.is_priority),
                                          })
                                        }
                                        title="Sửa đầu việc con này"
                                        style={{ padding: '4px 8px', fontSize: '0.72rem', color: 'var(--brand-primary)', borderColor: 'rgba(2, 132, 199, 0.3)' }}
                                      >
                                        <Pencil size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-outline"
                                        onClick={() => {
                                          if (window.confirm(`Xoá đầu việc con "${sub.name}" (từ khóa: ${sub.keyword})? Các công việc sẽ chuyển về bảng "${c.other_sub_category_name || 'Còn lại / Khác'}".`)) {
                                            deleteSubCategoryMutation.mutate(sub.id);
                                          }
                                        }}
                                        title="Xoá đầu việc con này"
                                        style={{ padding: '4px 8px', fontSize: '0.72rem', color: 'var(--danger-dark)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}

                              {/* Bảng mặc định Còn lại / Khác */}
                              {editingOtherCatId === c.id ? (
                                <div
                                  style={{
                                    padding: '12px 14px',
                                    background: 'rgba(2, 132, 199, 0.06)',
                                    border: '1.5px solid var(--brand-primary)',
                                    borderRadius: 'var(--radius-sm)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '8px',
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--brand-primary)' }}>
                                      ĐỔI TÊN BẢNG GOM VIỆC CÒN LẠI:
                                    </span>
                                    <span className="badge badge-neutral" style={{ fontSize: '0.65rem' }}>Mặc Định</span>
                                  </div>
                                  <input
                                    type="text"
                                    className="select-filter"
                                    value={editingOtherName}
                                    onChange={(e) => setEditingOtherName(e.target.value)}
                                    placeholder="VD: Còn lại / Khác, Công việc khác..."
                                    style={{ width: '100%', padding: '6px 10px', fontSize: '0.82rem' }}
                                    autoFocus
                                  />
                                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                    <button
                                      type="button"
                                      className="btn btn-outline"
                                      onClick={() => { setEditingOtherCatId(null); setEditingOtherName(''); }}
                                      style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                                    >
                                      <X size={12} /> Hủy
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-primary"
                                      onClick={() => handleSaveOtherSubName(c.id)}
                                      disabled={updateCategoryMutation.isPending || !editingOtherName.trim()}
                                      style={{ padding: '3px 12px', fontSize: '0.72rem', fontWeight: 700 }}
                                    >
                                      <Save size={12} /> {updateCategoryMutation.isPending ? 'Đang lưu...' : 'Lưu Tên Mới'}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '10px 14px',
                                    background: 'rgba(2, 132, 199, 0.04)',
                                    border: '1.5px dashed rgba(2, 132, 199, 0.45)',
                                    borderRadius: 'var(--radius-sm)',
                                  }}
                                >
                                  <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                      <strong style={{ fontSize: '0.88rem', color: 'var(--brand-primary)' }}>
                                        {c.other_sub_category_name || 'Còn lại / Khác'}
                                      </strong>
                                      <span className="badge badge-info" style={{ fontSize: '0.65rem', padding: '1px 6px', fontWeight: 700 }}>
                                        MẶC ĐỊNH
                                      </span>
                                    </div>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginTop: '3px' }}>
                                      Tự động gom việc không trùng từ khóa trên
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    onClick={() => {
                                      setEditingOtherCatId(c.id);
                                      setEditingOtherName(c.other_sub_category_name || 'Còn lại / Khác');
                                    }}
                                    style={{ padding: '4px 9px', fontSize: '0.72rem', color: 'var(--brand-primary)', borderColor: 'rgba(2, 132, 199, 0.35)', fontWeight: 700, gap: '4px', whiteSpace: 'nowrap' }}
                                  >
                                    <Pencil size={12} /> Đổi tên
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Form thêm đầu việc con mới */}
                          <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-sm)', border: '1px dashed rgba(2, 132, 199, 0.35)' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--brand-primary)', display: 'block', marginBottom: '10px' }}>
                              + THÊM ĐẦU VIỆC CON MỚI
                            </span>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', marginBottom: '10px' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, marginBottom: '3px', color: 'var(--text-secondary)' }}>
                                  TÊN ĐẦU VIỆC CON <span style={{ color: 'var(--danger)' }}>*</span>
                                </label>
                                <input
                                  type="text"
                                  className="select-filter"
                                  placeholder="VD: Bảo dưỡng điều hòa..."
                                  value={newSubForm.name}
                                  onChange={(e) => setNewSubForm({ ...newSubForm, name: e.target.value })}
                                  style={{ width: '100%', padding: '6px 10px', fontSize: '0.82rem' }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, marginBottom: '3px', color: 'var(--text-secondary)' }}>
                                  TỪ KHÓA TRONG NỘI DUNG <span style={{ color: 'var(--danger)' }}>*</span>
                                </label>
                                <input
                                  type="text"
                                  className="select-filter"
                                  placeholder="VD: CONDITIONER..."
                                  value={newSubForm.keyword}
                                  onChange={(e) => {
                                    setNewSubForm({ ...newSubForm, keyword: e.target.value });
                                    setSubKeywordError('');
                                  }}
                                  style={{ width: '100%', padding: '6px 10px', fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}
                                />
                              </div>

                              <div>
                                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, marginBottom: '3px', color: 'var(--text-secondary)' }}>
                                  MÔ TẢ (TÙY CHỌN)
                                </label>
                                <input
                                  type="text"
                                  className="select-filter"
                                  placeholder="Ghi chú thêm..."
                                  value={newSubForm.description}
                                  onChange={(e) => setNewSubForm({ ...newSubForm, description: e.target.value })}
                                  style={{ width: '100%', padding: '6px 10px', fontSize: '0.82rem' }}
                                />
                              </div>
                            </div>

                            <div style={{ marginBottom: '10px' }}>
                              <IconTextInput
                                compact
                                value={newSubForm.icon}
                                onChange={(val) => setNewSubForm({ ...newSubForm, icon: val })}
                              />
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                                <label
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '7px',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    userSelect: 'none',
                                    background: 'rgba(2, 132, 199, 0.08)',
                                    padding: '6px 12px',
                                    borderRadius: '6px',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={newSubForm.is_standalone_table}
                                    onChange={(e) =>
                                      setNewSubForm({
                                        ...newSubForm,
                                        is_standalone_table: e.target.checked,
                                        is_priority: e.target.checked ? Boolean(c.is_priority) : false,
                                      })
                                    }
                                    style={{ accentColor: 'var(--brand-primary)', width: '15px', height: '15px' }}
                                  />
                                  <span>Hiển thị thành 1 Bảng Độc Lập riêng ngoài giao diện</span>
                                </label>

                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  onClick={() => handleAddSubCategory(c)}
                                  disabled={createSubCategoryMutation.isPending || !newSubForm.name.trim() || !newSubForm.keyword.trim()}
                                  style={{ padding: '7px 18px', fontSize: '0.82rem', gap: '6px', fontWeight: 700, whiteSpace: 'nowrap' }}
                                >
                                  <Plus size={15} />
                                  {createSubCategoryMutation.isPending ? 'Đang thêm...' : 'Thêm Đầu Việc Con'}
                                </button>
                              </div>

                              {newSubForm.is_standalone_table && (
                                <div
                                  style={{
                                    padding: '12px',
                                    background: 'var(--bg-secondary)',
                                    border: '1px solid rgba(16, 185, 129, 0.4)',
                                    borderRadius: '6px',
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                                    gap: '12px',
                                    alignItems: 'center',
                                  }}
                                >
                                  <div>
                                    <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                                      VỊ TRÍ HIỂN THỊ TRÊN DASHBOARD
                                    </label>
                                    <select
                                      className="select-filter"
                                      value={newSubForm.dashboard_view}
                                      onChange={(e) => setNewSubForm({ ...newSubForm, dashboard_view: e.target.value })}
                                      style={{ width: '100%', padding: '7px 10px', fontSize: '0.82rem', fontWeight: 600 }}
                                    >
                                      <option value="">
                                        Theo đầu việc mẹ ({VIEW_LABELS[c.dashboard_view] || 'Cơ Điện'})
                                      </option>
                                      <option value="codien">2. Báo Cáo Cơ Điện</option>
                                      <option value="nhatram">3. Báo Cáo Nhà Trạm</option>
                                      <option value="all">Cả 2 (Cơ Điện & Nhà Trạm)</option>
                                    </select>
                                  </div>

                                  <div>
                                    <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                                      THỨ TỰ SẮP XẾP CARD
                                    </label>
                                    <input
                                      type="number"
                                      className="select-filter"
                                      value={newSubForm.sort_order}
                                      onChange={(e) => setNewSubForm({ ...newSubForm, sort_order: e.target.value })}
                                      style={{ width: '100%', padding: '7px 10px', fontSize: '0.82rem' }}
                                    />
                                  </div>

                                  <div style={{ paddingTop: '16px' }}>
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}>
                                      <input
                                        type="checkbox"
                                        checked={newSubForm.is_priority}
                                        onChange={(e) => setNewSubForm({ ...newSubForm, is_priority: e.target.checked })}
                                        style={{ accentColor: '#f59e0b', width: '15px', height: '15px' }}
                                      />
                                      <span>Báo Cáo Ưu Tiên trên Dashboard</span>
                                    </label>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Tạo / Chỉnh Sửa Bảng Báo Cáo */}
      {catModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setCatModalOpen(false)}
          style={{ zIndex: 10000 }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '660px', width: '95vw', maxHeight: '90vh' }}
          >
            {/* Sticky Header */}
            <div className="modal-header" style={{ padding: '16px 22px' }}>
              <h3 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                {catForm.id ? <Pencil size={18} style={{ color: 'var(--brand-primary)' }} /> : <Plus size={18} style={{ color: 'var(--brand-primary)' }} />}
                {catForm.id ? 'Chỉnh Sửa Bảng Báo Cáo' : 'Tạo Bảng Báo Cáo Mới'}
              </h3>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setCatModalOpen(false)}
                style={{ padding: '5px', borderRadius: '50%' }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitCategoryModal} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              {/* Scrollable Body */}
              <div className="modal-body" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Section 1: Thông tin cơ bản */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--brand-primary)', letterSpacing: '0.04em' }}>
                    1. THÔNG TIN BẢNG BÁO CÁO
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                      TÊN BẢNG BÁO CÁO <span style={{ color: 'var(--danger)' }}>*</span>
                    </label>
                    <input
                      type="text"
                      className="select-filter"
                      placeholder="VD: Báo Hỏng Hạ Tầng Mạng Lưới, Bảo Dưỡng Trạm BTS..."
                      value={catForm.name}
                      onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                      style={{ width: '100%', padding: '9px 12px', fontSize: '0.88rem' }}
                      required
                      autoFocus
                    />
                  </div>

                  <IconTextInput
                    value={catForm.icon}
                    onChange={(val) => setCatForm({ ...catForm, icon: val })}
                  />

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                      MÔ TẢ BÁO CÁO (TÙY CHỌN)
                    </label>
                    <input
                      type="text"
                      className="select-filter"
                      placeholder="Ghi chú ngắn về mục đích của bảng báo cáo..."
                      value={catForm.description}
                      onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.85rem' }}
                    />
                  </div>
                </div>

                {/* Section 2: Vị trí & Thứ tự hiển thị */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--brand-primary)', letterSpacing: '0.04em' }}>
                    2. VỊ TRÍ & HIỂN THỊ TRÊN DASHBOARD
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                        VỊ TRÍ HIỂN THỊ <span style={{ color: 'var(--danger)' }}>*</span>
                      </label>
                      <select
                        className="select-filter"
                        value={catForm.dashboard_view}
                        onChange={(e) => setCatForm({ ...catForm, dashboard_view: e.target.value })}
                        style={{ width: '100%', padding: '8px 12px', fontSize: '0.86rem', fontWeight: 600 }}
                      >
                        <option value="codien">2. Báo Cáo Cơ Điện</option>
                        <option value="nhatram">3. Báo Cáo Nhà Trạm</option>
                        <option value="all">Cả 2 (Cơ Điện & Nhà Trạm)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '5px', color: 'var(--text-secondary)' }}>
                        THỨ TỰ SẮP XẾP CARD
                      </label>
                      <input
                        type="number"
                        className="select-filter"
                        value={catForm.sort_order}
                        onChange={(e) => setCatForm({ ...catForm, sort_order: e.target.value })}
                        style={{ width: '100%', padding: '8px 12px', fontSize: '0.86rem' }}
                      />
                    </div>
                  </div>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.83rem', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(catForm.is_priority)}
                      onChange={(e) => setCatForm({ ...catForm, is_priority: e.target.checked })}
                      style={{ width: '15px', height: '15px', accentColor: '#f59e0b', cursor: 'pointer' }}
                    />
                    <span>Báo Cáo Ưu Tiên (Hiển thị ngay ở nhóm đầu Dashboard)</span>
                  </label>
                </div>

                {/* Section 3: Quy tắc lọc dữ liệu */}
                <div style={{ background: 'var(--bg-tertiary)', padding: '14px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--brand-primary)', letterSpacing: '0.04em' }}>
                      3. NGUỒN DỮ LIỆU & BỘ LỌC <span style={{ color: 'var(--danger)' }}>*</span>
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="badge badge-info" style={{ fontSize: '0.72rem', fontWeight: 700 }}>
                        Đã chọn: {catForm.filter_values.length}
                      </span>
                      {catForm.filter_values.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCatForm({ ...catForm, filter_values: [] })}
                          style={{ background: 'none', border: 'none', color: 'var(--danger)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Bỏ chọn hết
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Mode Switch */}
                  <div style={{ display: 'flex', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', overflow: 'hidden', width: 'fit-content' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setCatForm({ ...catForm, filter_mode: 'by_loai', filter_values: [] });
                        setCatTypeSearch('');
                      }}
                      style={{
                        padding: '6px 14px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        cursor: 'pointer',
                        background: catForm.filter_mode === 'by_loai' ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                        color: catForm.filter_mode === 'by_loai' ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      Theo Loại Công Việc
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCatForm({ ...catForm, filter_mode: 'by_system', filter_values: [] });
                        setCatTypeSearch('');
                      }}
                      style={{
                        padding: '6px 14px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        borderLeft: '1px solid var(--border-color)',
                        cursor: 'pointer',
                        background: catForm.filter_mode === 'by_system' ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                        color: catForm.filter_mode === 'by_system' ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      Theo Hệ Thống
                    </button>
                  </div>

                  {/* Selected Tags */}
                  {catForm.filter_values.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {catForm.filter_values.map((v) => (
                        <span
                          key={v}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            background: 'rgba(2, 132, 199, 0.12)',
                            color: 'var(--brand-primary)',
                            border: '1px solid rgba(2, 132, 199, 0.3)',
                            borderRadius: '999px',
                            padding: '2px 9px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                          }}
                        >
                          {v}
                          <button
                            type="button"
                            onClick={() =>
                              setCatForm({
                                ...catForm,
                                filter_values: catForm.filter_values.filter((x) => x !== v),
                              })
                            }
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, lineHeight: 1, fontWeight: 900, color: 'inherit' }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Search & Picker */}
                  <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', padding: '10px' }}>
                    <div style={{ position: 'relative', marginBottom: '8px' }}>
                      <Search size={13} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                      <input
                        type="text"
                        className="select-filter"
                        placeholder={catForm.filter_mode === 'by_loai' ? 'Tìm loại công việc...' : 'Tìm hệ thống...'}
                        value={catTypeSearch}
                        onChange={(e) => setCatTypeSearch(e.target.value)}
                        style={{ width: '100%', padding: '6px 10px 6px 28px', fontSize: '0.82rem' }}
                      />
                    </div>

                    <div style={{ maxHeight: '165px', overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {catForm.filter_mode === 'by_loai'
                        ? (taskTypesList || [])
                            .filter((tt) => !catTypeSearch || tt.toLowerCase().includes(catTypeSearch.toLowerCase()))
                            .map((tt) => {
                              const sel = catForm.filter_values.includes(tt);
                              return (
                                <button
                                  key={tt}
                                  type="button"
                                  onClick={() =>
                                    setCatForm({
                                      ...catForm,
                                      filter_values: sel
                                        ? catForm.filter_values.filter((x) => x !== tt)
                                        : [...catForm.filter_values, tt],
                                    })
                                  }
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    borderRadius: '999px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    border: sel ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-color)',
                                    background: sel ? 'rgba(2, 132, 199, 0.12)' : 'var(--bg-tertiary)',
                                    color: sel ? 'var(--brand-primary)' : 'var(--text-secondary)',
                                    maxWidth: '280px',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={tt}
                                >
                                  {sel && <Check size={12} />}
                                  <span>{tt}</span>
                                </button>
                              );
                            })
                        : (filterOptions?.systems || [])
                            .filter((s) => !catTypeSearch || s.name.toLowerCase().includes(catTypeSearch.toLowerCase()))
                            .map((s) => {
                              const sel = catForm.filter_values.includes(s.name);
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() =>
                                    setCatForm({
                                      ...catForm,
                                      filter_values: sel
                                        ? catForm.filter_values.filter((x) => x !== s.name)
                                        : [...catForm.filter_values, s.name],
                                    })
                                  }
                                  style={{
                                    padding: '4px 12px',
                                    fontSize: '0.77rem',
                                    fontWeight: 700,
                                    borderRadius: '999px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    border: sel ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-color)',
                                    background: sel ? 'rgba(2, 132, 199, 0.12)' : 'var(--bg-tertiary)',
                                    color: sel ? 'var(--brand-primary)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {sel && <Check size={12} />}
                                  <span>{s.name}</span>
                                </button>
                              );
                            })}
                    </div>

                    {catForm.filter_values.length === 0 && (
                      <p style={{ fontSize: '0.74rem', color: 'var(--danger)', fontWeight: 600, margin: '8px 0 0 0' }}>
                        Vui lòng chọn ít nhất 1 {catForm.filter_mode === 'by_loai' ? 'loại công việc' : 'hệ thống'}!
                      </p>
                    )}
                  </div>

                  {catForm.id && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: '4px', color: 'var(--text-secondary)' }}>
                        TÊN BẢNG GOM VIỆC CÒN LẠI / KHÁC
                      </label>
                      <input
                        type="text"
                        className="select-filter"
                        value={catForm.other_sub_category_name}
                        onChange={(e) => setCatForm({ ...catForm, other_sub_category_name: e.target.value })}
                        placeholder="Còn lại / Khác"
                        style={{ width: '100%', padding: '7px 10px', fontSize: '0.84rem' }}
                      />
                    </div>
                  )}

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', marginTop: '2px' }}>
                    <input
                      type="checkbox"
                      checked={catForm.exclude_closed_prior_months !== false}
                      onChange={(e) => setCatForm({ ...catForm, exclude_closed_prior_months: e.target.checked })}
                      style={{ width: '15px', height: '15px', accentColor: 'var(--brand-primary)' }}
                    />
                    <span>Loại bỏ các công việc đã đóng của tháng trước (Mặc định: BẬT)</span>
                  </label>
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
                  onClick={() => setCatModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isMutating || !catForm.name?.trim() || catForm.filter_values.length === 0}
                  style={{ padding: '8px 22px', gap: '6px', fontWeight: 700 }}
                >
                  <Save size={15} />
                  {isMutating ? 'Đang lưu...' : catForm.id ? 'Lưu Thay Đổi' : 'Tạo Bảng Báo Cáo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
