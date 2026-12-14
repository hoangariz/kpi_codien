import api from './client';

export const tonKhoApi = {
  getMeta: async () => {
    const res = await api.get('/ton-kho/meta');
    return res.data;
  },

  getLogs: async () => {
    const res = await api.get('/ton-kho/logs');
    return res.data;
  },

  getItems: async ({ status = 'Hàng mới', loai_hang = null, cluster_id = null, team_id = null, search = null } = {}) => {
    const params = {};
    if (status !== undefined && status !== null) params.status = status;
    if (loai_hang && loai_hang !== 'ALL') params.loai_hang = loai_hang;
    if (cluster_id !== null && cluster_id !== undefined && cluster_id !== '') params.cluster_id = cluster_id;
    if (team_id !== null && team_id !== undefined && team_id !== '') params.team_id = team_id;
    if (search && search.trim()) params.search = search.trim();
    const res = await api.get('/ton-kho/items', { params });
    return res.data;
  },

  getItemDetail: async (maMatHang) => {
    const res = await api.get('/ton-kho/detail', { params: { ma_mat_hang: maMatHang } });
    return res.data;
  },

  getExportUrl: (maMatHang, trangThai = 'ALL') => {
    const base = api.defaults.baseURL || '/api';
    const qs = new URLSearchParams({ ma_mat_hang: maMatHang });
    if (trangThai) qs.set('trang_thai', trangThai);
    return `${base}/ton-kho/export?${qs.toString()}`;
  },

  uploadDonViFile: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/ton-kho/upload/don-vi', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180000,
    });
    return res.data;
  },

  uploadNhanVienFile: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/ton-kho/upload/nhan-vien', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180000,
    });
    return res.data;
  },

  reloadDemo: async () => {
    const res = await api.post('/ton-kho/reload-demo');
    return res.data;
  },

  activateLog: async (logId) => {
    const res = await api.post(`/ton-kho/logs/${logId}/activate`);
    return res.data;
  },

  deleteLog: async (logId) => {
    const res = await api.delete(`/ton-kho/logs/${logId}`);
    return res.data;
  },
};
