import React, { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Package,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  Trash2,
  RotateCcw,
  Users,
  Building2,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { tonKhoApi } from '../../../api/tonKhoApi';

export default function TonKhoManager() {
  const queryClient = useQueryClient();

  const [dvFile, setDvFile] = useState(null);
  const [nvFile, setNvFile] = useState(null);
  const [uploadingDv, setUploadingDv] = useState(false);
  const [uploadingNv, setUploadingNv] = useState(false);
  const [reloadingDemo, setReloadingDemo] = useState(false);
  const [notice, setNotice] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [showUnmatched, setShowUnmatched] = useState(false);

  const dvInputRef = useRef(null);
  const nvInputRef = useRef(null);

  const { data: logsData, isLoading, refetch } = useQuery({
    queryKey: ['admin-ton-kho-logs'],
    queryFn: () => tonKhoApi.getLogs(),
  });

  const invalidateTonKho = () => {
    refetch();
    queryClient.invalidateQueries({ queryKey: ['tonKhoMeta'] });
    queryClient.invalidateQueries({ queryKey: ['tonKhoItems'] });
    queryClient.invalidateQueries({ queryKey: ['tonKhoDetail'] });
  };

  const handleUploadDv = async (e) => {
    e.preventDefault();
    if (!dvFile) return;
    setUploadingDv(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await tonKhoApi.uploadDonViFile(dvFile);
      setNotice(res.message);
      setDvFile(null);
      if (dvInputRef.current) dvInputRef.current.value = '';
      invalidateTonKho();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || err.message || 'Lỗi nạp file Tồn Kho Đơn Vị');
    } finally {
      setUploadingDv(false);
    }
  };

  const handleUploadNv = async (e) => {
    e.preventDefault();
    if (!nvFile) return;
    setUploadingNv(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await tonKhoApi.uploadNhanVienFile(nvFile);
      setNotice(res.message);
      setNvFile(null);
      if (nvInputRef.current) nvInputRef.current.value = '';
      invalidateTonKho();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || err.message || 'Lỗi nạp file Tồn Kho Nhân Viên');
    } finally {
      setUploadingNv(false);
    }
  };

  const handleReloadDemo = async () => {
    if (!window.confirm('Nạp lại dữ liệu tồn kho từ 2 file mẫu Demo_Ton_Kho_Don_Vi.xlsx và Demo_Ton_Kho_Nhan_Vien.xlsx?')) return;
    setReloadingDemo(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await tonKhoApi.reloadDemo();
      setNotice(res.message);
      invalidateTonKho();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || err.message);
    } finally {
      setReloadingDemo(false);
    }
  };

  const handleActivateLog = async (log) => {
    if (!window.confirm(`Kích hoạt lại file "${log.file_name}"? Dữ liệu hiện tại của loại này sẽ được thay thế.`)) return;
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await tonKhoApi.activateLog(log.id);
      setNotice(res.message);
      invalidateTonKho();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || err.message);
    }
  };

  const handleDeleteLog = async (log) => {
    const warn = log.is_active === 1
      ? `CẢNH BÁO: "${log.file_name}" đang là file ĐANG SỬ DỤNG! Xóa file này sẽ xóa trống dữ liệu ${log.file_type === 'don_vi' ? 'Kho Đơn Vị' : 'Kho Nhân Viên'}.\n\nTiếp tục?`
      : `Xác nhận xóa vĩnh viễn file "${log.file_name}" khỏi lịch sử?`;
    if (!window.confirm(warn)) return;
    setNotice(null);
    setErrorMsg(null);
    try {
      await tonKhoApi.deleteLog(log.id);
      setNotice(`Đã xóa file "${log.file_name}".`);
      invalidateTonKho();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || err.message);
    }
  };

  const activeDv = logsData?.active_don_vi;
  const activeNv = logsData?.active_nhan_vien;
  const logs = logsData?.logs || [];

  return (
    <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
      {/* Header Banner */}
      <div className="table-card" style={{ padding: '20px 24px', marginBottom: '18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: 'var(--radius-md)', background: 'rgba(14, 165, 233, 0.15)', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Package size={24} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.18rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Quản Lý Nguồn Dữ Liệu Tồn Kho (Đơn Vị &amp; Nhân Viên)
              </h3>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                Nạp đồng thời 2 file Excel Tồn Kho Đơn Vị &amp; Tồn Kho Nhân Viên để phục vụ tra cứu tại <code>/tonkho</code>. Tự động map nhân viên theo danh mục CĐBR.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleReloadDemo}
              disabled={reloadingDemo}
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '7px 12px', gap: '6px' }}
            >
              <RefreshCw size={14} className={reloadingDemo ? 'spin' : ''} /> Nạp 2 File Mẫu
            </button>

            <button
              type="button"
              onClick={() => {
                window.history.pushState({}, '', '/tonkho');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="btn btn-primary"
              style={{ fontSize: '0.82rem', padding: '7px 14px', gap: '6px', background: '#0284c7', borderColor: '#0284c7' }}
            >
              Mở Trang Tra Cứu Tồn Kho <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {/* Notices */}
        {notice && (
          <div style={{ marginTop: '14px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.35)', color: '#059669', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
            <CheckCircle2 size={17} /> {notice}
          </div>
        )}
        {errorMsg && (
          <div style={{ marginTop: '14px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#dc2626', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
            <AlertCircle size={17} /> {errorMsg}
          </div>
        )}

        {/* Unmatched Employees Warning */}
        {logsData && logsData.unmatched_nv_count > 0 && (
          <div style={{ marginTop: '14px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.35)', fontSize: '0.8rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ color: '#d97706', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={15} /> Đã khớp {logsData.matched_nv_count} nhân viên vào Cụm/Đội CĐBR. Còn {logsData.unmatched_nv_count} người chưa có trong danh mục CĐBR (được xếp vào nhóm Ngoài danh sách):
              </span>
              <button
                type="button"
                onClick={() => setShowUnmatched((v) => !v)}
                style={{ background: 'transparent', border: 'none', color: '#2563eb', fontWeight: 700, cursor: 'pointer', fontSize: '0.78rem' }}
              >
                {showUnmatched ? 'Ẩn danh sách' : 'Xem danh sách'}
              </button>
            </div>
            {showUnmatched && (
              <div style={{ marginTop: '8px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {(logsData.unmatched_nv_names || []).join(' • ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2 Upload Cards Side-by-Side */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px', marginBottom: '20px' }}>
        {/* Card 1: Tồn Kho Đơn Vị */}
        <div className="table-card" style={{ padding: '18px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.96rem', color: '#0284c7' }}>
              <Building2 size={18} /> 1. File Tồn Kho Đơn Vị
            </div>
            {activeDv ? (
              <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>Đang dùng</span>
            ) : (
              <span className="badge badge-neutral" style={{ fontSize: '0.72rem' }}>Chưa có dữ liệu</span>
            )}
          </div>

          {activeDv && (
            <div style={{ background: 'var(--bg-tertiary)', padding: '10px 12px', borderRadius: '8px', fontSize: '0.79rem', marginBottom: '14px', lineHeight: 1.55 }}>
              <div><strong>File:</strong> {activeDv.file_name}</div>
              <div><strong>Thời gian lấy BC:</strong> {activeDv.report_time_str || '---'} • <strong>Nạp lúc:</strong> {activeDv.imported_at_vn}</div>
              <div><strong>Số dòng:</strong> {activeDv.row_count} dòng • <strong>Tổng tồn ĐV:</strong> {Number(activeDv.total_qty || 0).toLocaleString('vi-VN')}</div>
            </div>
          )}

          <form onSubmit={handleUploadDv}>
            <div
              onClick={() => dvInputRef.current?.click()}
              style={{
                border: '2px dashed rgba(2, 132, 199, 0.45)',
                borderRadius: '10px',
                padding: '22px 14px',
                textAlign: 'center',
                background: 'rgba(2, 132, 199, 0.04)',
                cursor: 'pointer',
                marginBottom: '12px',
              }}
            >
              <input
                ref={dvInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setDvFile(e.target.files?.[0] || null)}
                style={{ display: 'none' }}
              />
              <UploadCloud size={28} style={{ color: '#0284c7', marginBottom: '6px' }} />
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {dvFile ? dvFile.name : 'Chọn file Tồn Kho Đơn Vị (.xlsx, .xls)'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                {dvFile ? `${(dvFile.size / 1024).toFixed(1)} KB` : 'Demo_Ton_Kho_Don_Vi.xlsx'}
              </div>
            </div>

            <button
              type="submit"
              disabled={!dvFile || uploadingDv}
              className="btn btn-primary"
              style={{ width: '100%', padding: '9px 14px', fontSize: '0.86rem', gap: '6px', background: '#0284c7', borderColor: '#0284c7', justifyContent: 'center' }}
            >
              <RotateCcw size={15} className={uploadingDv ? 'spin' : ''} />
              {uploadingDv ? 'Đang nạp Kho Đơn Vị...' : 'Nạp Dữ Liệu Tồn Kho Đơn Vị'}
            </button>
          </form>
        </div>

        {/* Card 2: Tồn Kho Nhân Viên */}
        <div className="table-card" style={{ padding: '18px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.96rem', color: '#7c3aed' }}>
              <Users size={18} /> 2. File Tồn Kho Nhân Viên
            </div>
            {activeNv ? (
              <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>Đang dùng</span>
            ) : (
              <span className="badge badge-neutral" style={{ fontSize: '0.72rem' }}>Chưa có dữ liệu</span>
            )}
          </div>

          {activeNv && (
            <div style={{ background: 'var(--bg-tertiary)', padding: '10px 12px', borderRadius: '8px', fontSize: '0.79rem', marginBottom: '14px', lineHeight: 1.55 }}>
              <div><strong>File:</strong> {activeNv.file_name}</div>
              <div><strong>Thời gian lấy BC:</strong> {activeNv.report_time_str || '---'} • <strong>Nạp lúc:</strong> {activeNv.imported_at_vn}</div>
              <div>
                <strong>Số dòng:</strong> {activeNv.row_count} dòng • <strong>Tổng thực tế NV:</strong> {Number(activeNv.total_qty || 0).toLocaleString('vi-VN')}
              </div>
            </div>
          )}

          <form onSubmit={handleUploadNv}>
            <div
              onClick={() => nvInputRef.current?.click()}
              style={{
                border: '2px dashed rgba(124, 58, 237, 0.45)',
                borderRadius: '10px',
                padding: '22px 14px',
                textAlign: 'center',
                background: 'rgba(124, 58, 237, 0.04)',
                cursor: 'pointer',
                marginBottom: '12px',
              }}
            >
              <input
                ref={nvInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setNvFile(e.target.files?.[0] || null)}
                style={{ display: 'none' }}
              />
              <UploadCloud size={28} style={{ color: '#7c3aed', marginBottom: '6px' }} />
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {nvFile ? nvFile.name : 'Chọn file Tồn Kho Nhân Viên (.xlsx, .xls)'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                {nvFile ? `${(nvFile.size / 1024).toFixed(1)} KB` : 'Demo_Ton_Kho_Nhan_Vien.xlsx'}
              </div>
            </div>

            <button
              type="submit"
              disabled={!nvFile || uploadingNv}
              className="btn btn-primary"
              style={{ width: '100%', padding: '9px 14px', fontSize: '0.86rem', gap: '6px', background: '#7c3aed', borderColor: '#7c3aed', justifyContent: 'center' }}
            >
              <RotateCcw size={15} className={uploadingNv ? 'spin' : ''} />
              {uploadingNv ? 'Đang nạp Kho Nhân Viên...' : 'Nạp Dữ Liệu Tồn Kho Nhân Viên'}
            </button>
          </form>
        </div>
      </div>

      {/* History Management Table */}
      <div className="table-card" style={{ padding: '18px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '7px' }}>
              <Clock size={17} /> Lịch Sử Quản Lý File Tồn Kho ({logs.length})
            </h4>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              Tự động lưu tối đa <strong>5 file</strong> cho mỗi mục (Kho Đơn Vị / Kho Nhân Viên); khi nạp file mới, file cũ nhất ở cuối sẽ tự động bị xóa.
            </div>
          </div>
        </div>

        {isLoading ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>Đang tải lịch sử...</div>
        ) : logs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>Chưa có file nào được nạp.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'center', width: '40px' }}>TT</th>
                  <th style={{ textAlign: 'left' }}>Loại file</th>
                  <th style={{ textAlign: 'left' }}>Tên file</th>
                  <th style={{ textAlign: 'center' }}>Thời gian lấy BC</th>
                  <th style={{ textAlign: 'right' }}>Số dòng</th>
                  <th style={{ textAlign: 'right' }}>Tổng SL</th>
                  <th style={{ textAlign: 'center' }}>Thời điểm nạp</th>
                  <th style={{ textAlign: 'center' }}>Trạng thái</th>
                  <th style={{ textAlign: 'center' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log, idx) => (
                  <tr key={log.id} className="excel-row">
                    <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                    <td>
                      <span
                        className="badge"
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          background: log.file_type === 'don_vi' ? 'rgba(2, 132, 199, 0.12)' : 'rgba(124, 58, 237, 0.12)',
                          color: log.file_type === 'don_vi' ? '#0284c7' : '#7c3aed',
                        }}
                      >
                        {log.file_type === 'don_vi' ? 'Kho Đơn Vị' : 'Kho Nhân Viên'}
                      </span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{log.file_name}</td>
                    <td style={{ textAlign: 'center' }}>{log.report_time_str || '--'}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{log.row_count}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                      {Number(log.total_qty || 0).toLocaleString('vi-VN')}
                    </td>
                    <td style={{ textAlign: 'center' }}>{log.imported_at_vn || '--'}</td>
                    <td style={{ textAlign: 'center' }}>
                      {log.is_active === 1 ? (
                        <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>Đang dùng</span>
                      ) : (
                        <span className="badge badge-neutral" style={{ fontSize: '0.72rem' }}>Lưu trữ</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }}>
                        {log.is_active !== 1 && log.has_stored_file && (
                          <button
                            type="button"
                            onClick={() => handleActivateLog(log)}
                            className="btn btn-outline"
                            style={{ padding: '3px 8px', fontSize: '0.72rem', gap: '4px' }}
                            title="Nạp lại file này làm dữ liệu chính"
                          >
                            <RotateCcw size={12} /> Dùng lại
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log)}
                          className="btn btn-outline"
                          style={{ padding: '3px 8px', fontSize: '0.72rem', color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                          title="Xóa file khỏi lịch sử"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
