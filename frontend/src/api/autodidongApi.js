import api from './client';

export const autodidongApi = {
  getSettings: async () => {
    const res = await api.get('/autodidong/settings');
    return res.data;
  },
  updateSettings: async (payload) => {
    const res = await api.put('/autodidong/settings', payload);
    return res.data;
  },
  getSources: async () => {
    const res = await api.get('/autodidong/sources');
    return res.data;
  },
  getData: async (params) => {
    const res = await api.get('/autodidong/data', { params });
    return res.data;
  },
  generateReport: async (payload) => {
    const res = await api.post('/autodidong/generate', payload);
    return res.data;
  },
  getGroups: async () => {
    const res = await api.get('/autodidong/groups');
    return res.data;
  },
  createGroup: async (payload) => {
    const res = await api.post('/autodidong/groups', payload);
    return res.data;
  },
  updateGroup: async (id, payload) => {
    const res = await api.put(`/autodidong/groups/${id}`, payload);
    return res.data;
  },
  deleteGroup: async (id) => {
    const res = await api.delete(`/autodidong/groups/${id}`);
    return res.data;
  },
  testNetChat: async () => {
    const res = await api.post('/autodidong/netchat/test');
    return res.data;
  },
  getNetChatChannels: async () => {
    const res = await api.get('/autodidong/netchat/channels');
    return res.data;
  },
  searchNetChatUsers: async (term) => {
    const res = await api.post('/autodidong/netchat/search-users', { term });
    return res.data;
  },
  createDirectChannel: async (username) => {
    const res = await api.post('/autodidong/netchat/dm', { username });
    return res.data;
  },
  sendReport: async (formData) => {
    const res = await api.post('/autodidong/send', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
    return res.data;
  },
  getLogs: async (limit = 30) => {
    const res = await api.get('/autodidong/logs', { params: { limit } });
    return res.data;
  },
  getSchedules: async () => {
    const res = await api.get('/autodidong/schedules');
    return res.data;
  },
  createSchedule: async (payload) => {
    const res = await api.post('/autodidong/schedules', payload);
    return res.data;
  },
  updateSchedule: async (id, payload) => {
    const res = await api.put(`/autodidong/schedules/${id}`, payload);
    return res.data;
  },
  deleteSchedule: async (id) => {
    const res = await api.delete(`/autodidong/schedules/${id}`);
    return res.data;
  },
  runScheduleNow: async (id) => {
    const res = await api.post(`/autodidong/schedules/${id}/run-now`, {}, { timeout: 60000 });
    return res.data;
  },
  getScheduleHistory: async (limit = 60) => {
    const res = await api.get('/autodidong/schedules/history', { params: { limit } });
    return res.data;
  },
  restoreScheduleFromHistory: async (historyId) => {
    const res = await api.post(`/autodidong/schedules/history/${historyId}/restore`);
    return res.data;
  },
};

export default autodidongApi;
