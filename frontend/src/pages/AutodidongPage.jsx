import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Send,
  Sparkles,
  Settings,
  History,
  RefreshCw,
  Image as ImageIcon,
  Download,
  Copy,
  Check,
  Plus,
  Trash2,
  Search,
  CheckCircle2,
  AlertTriangle,
  Users,
  MessageSquare,
  FileText,
  Key,
  Bot,
  Eye,
  EyeOff,
  Clock,
  Play,
  Pause,
  Calendar,
  Pencil,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import autodidongApi from '../api/autodidongApi';
import { generateReportImages } from '../utils/tableImageRenderer';

const SCOPE_OPTIONS = [
  { id: 'all_wo_hth', label: 'ALL-WO-HTH' },
  { id: 'codien', label: 'Cơ Điện' },
  { id: 'nhatram', label: 'Nhà Trạm' },
];

const SORT_BY_OPTIONS = [
  { value: 'overdue', label: 'Quá hạn (qh)' },
  { value: 'pending', label: 'Tồn việc' },
  { value: 'completion_rate', label: '% Đóng (Tỷ lệ)' },
  { value: 'total', label: 'Tổng công việc' },
  { value: 'closed_yesterday', label: 'Đóng hôm qua' },
  { value: 'closed_today', label: 'Đóng hôm nay' },
];

const IMAGE_MODE_OPTIONS = [
  { value: 'merged', label: 'Ghép chung 1 ảnh (Cụm + FT)' },
  { value: 'split', label: 'Tách 2 ảnh riêng (Cụm & FT)' },
  { value: 'group_only', label: 'Chỉ cắt ảnh Nhóm / Cụm' },
  { value: 'emp_only', label: 'Chỉ cắt ảnh Nhân viên (FT)' },
  { value: 'none', label: 'Không gửi kèm ảnh' },
];

const GEMINI_MODEL_OPTIONS = [
  { value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Mặc định - Rẻ nhất)' },
  { value: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Rẻ)' },
  { value: 'gemini-2.0-flash-lite', label: 'gemini-2.0-flash-lite (Tiết kiệm)' },
  { value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Cân bằng)' },
  { value: 'gemini-2.0-flash', label: 'gemini-2.0-flash' },
];

export default function AutodidongPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('compose'); // 'compose' | 'settings' | 'logs'

  // Compose & Send state
  const [scope, setScope] = useState('codien');
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const [sortBy, setSortBy] = useState('overdue');
  const [sortOrder, setSortOrder] = useState('desc');
  const [onlyNoProgressYesterday, setOnlyNoProgressYesterday] = useState(false);
  const [excludeTuChoi, setExcludeTuChoi] = useState(true);
  const [maxGroups, setMaxGroups] = useState(5);
  const [maxEmployees, setMaxEmployees] = useState(12);
  const [customInstruction, setCustomInstruction] = useState('');

  // Image options
  const [imageMode, setImageMode] = useState('merged');
  const [maxEmpRowsImg, setMaxEmpRowsImg] = useState(25);
  const [generatedImages, setGeneratedImages] = useState([]);

  // Generated report output
  const [dataset, setDataset] = useState(null);
  const [reportText, setReportText] = useState('');
  const [genNotice, setGenNotice] = useState('');
  const [copiedText, setCopiedText] = useState(false);

  // Send target state
  const [sendTargetMode, setSendTargetMode] = useState('group'); // 'group' | 'dm'
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [dmUsername, setDmUsername] = useState('');
  const [rootPostId, setRootPostId] = useState('');
  const [sendStatusMsg, setSendStatusMsg] = useState(null);

  // Schedule state (Lịch hẹn gửi tự động)
  const [showQuickSchedBox, setShowQuickSchedBox] = useState(false);
  const [schedTime, setSchedTime] = useState('08:30');
  const [schedFrequency, setSchedFrequency] = useState('daily'); // daily | weekdays | custom_days | once
  const [schedDays, setSchedDays] = useState(['0', '1', '2', '3', '4']);
  const [schedRunDate, setSchedRunDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedName, setSchedName] = useState('');
  const [schedUseGemini, setSchedUseGemini] = useState(true);
  const [runningSchedId, setRunningSchedId] = useState(null);
  const [editingSchedId, setEditingSchedId] = useState(null);
  const [editSchedForm, setEditSchedForm] = useState({});

  // Compact Logs state
  const [expandedLogIds, setExpandedLogIds] = useState({});
  const [historySectionFilter, setHistorySectionFilter] = useState('all'); // 'all' | 'sent' | 'schedule'

  // Settings Tab State
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiModelInput, setGeminiModelInput] = useState('gemini-3.5-flash-lite');
  const [netchatBaseUrlInput, setNetchatBaseUrlInput] = useState('https://bot-netchat.viettel.vn');
  const [netchatTokenInput, setNetchatTokenInput] = useState('');
  const [showNetchatToken, setShowNetchatToken] = useState(false);
  const [netchatBotUserIdInput, setNetchatBotUserIdInput] = useState('');
  const [netchatSslVerify, setNetchatSslVerify] = useState(false);
  const [netchatIgnoreProxy, setNetchatIgnoreProxy] = useState(true);
  const [clusterLeadersInput, setClusterLeadersInput] = useState({});
  const [newClusterCode, setNewClusterCode] = useState('');
  const [newClusterLeader, setNewClusterLeader] = useState('');
  const [usernameAliasesInput, setUsernameAliasesInput] = useState({});
  const [newAliasSource, setNewAliasSource] = useState('');
  const [newAliasTarget, setNewAliasTarget] = useState('');
  const [promptTemplateInput, setPromptTemplateInput] = useState('');

  // NetChat utility states
  const [botTestResult, setBotTestResult] = useState(null);
  const [botChannels, setBotChannels] = useState([]);
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [userSearchResults, setUserSearchResults] = useState([]);

  // Add NetChat Group form
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupChannelId, setNewGroupChannelId] = useState('');
  const [newGroupScope, setNewGroupScope] = useState('all');
  const [newGroupDesc, setNewGroupDesc] = useState('');

  // Queries
  const { data: sourcesData } = useQuery({
    queryKey: ['autodidong-sources'],
    queryFn: autodidongApi.getSources,
  });

  const { data: settingsData, refetch: refetchSettings } = useQuery({
    queryKey: ['autodidong-settings'],
    queryFn: autodidongApi.getSettings,
  });

  const { data: groupsData, refetch: refetchGroups } = useQuery({
    queryKey: ['autodidong-groups'],
    queryFn: autodidongApi.getGroups,
  });

  const { data: logsData, refetch: refetchLogs } = useQuery({
    queryKey: ['autodidong-logs'],
    queryFn: () => autodidongApi.getLogs(40),
    enabled: activeTab === 'logs',
  });

  const { data: schedulesResp, refetch: refetchSchedules } = useQuery({
    queryKey: ['autodidong-schedules'],
    queryFn: autodidongApi.getSchedules,
  });
  const schedulesList = schedulesResp?.items || [];
  const activeSchedulesCount = schedulesList.filter((s) => s.is_active).length;

  const { data: scheduleHistoryData, refetch: refetchScheduleHistory } = useQuery({
    queryKey: ['autodidong-schedule-history'],
    queryFn: () => autodidongApi.getScheduleHistory(60),
    enabled: activeTab === 'logs',
  });

  // Sync settings into local form states
  useEffect(() => {
    if (settingsData) {
      setGeminiModelInput(settingsData.gemini_model || 'gemini-3.5-flash-lite');
      setNetchatBaseUrlInput(settingsData.netchat_base_url || 'https://bot-netchat.viettel.vn');
      setNetchatBotUserIdInput(settingsData.netchat_bot_user_id || '');
      setNetchatSslVerify(Boolean(settingsData.netchat_ssl_verify));
      setNetchatIgnoreProxy(settingsData.netchat_ignore_proxy !== false);
      setClusterLeadersInput(settingsData.cluster_leaders || {});
      setUsernameAliasesInput(settingsData.username_aliases || {});
      setPromptTemplateInput(settingsData.prompt_template || '');
    }
  }, [settingsData]);

  // Sources & lookup (includes parent tables, child sub-tables, standalone tables, and fixed WO tags)
  const currentScopeSources =
    scope === 'all_wo_hth'
      ? sourcesData?.overview || (sourcesData?.all_wo_hth ? [sourcesData.all_wo_hth] : [])
      : scope === 'codien'
        ? sourcesData?.codien || []
        : scope === 'nhatram'
          ? sourcesData?.nhatram || []
          : [];

  const flatSourceLookup = {};
  currentScopeSources.forEach((src) => {
    if (src?.key) flatSourceLookup[src.key] = src;
    (src?.sub_categories || []).forEach((sub) => {
      if (sub?.key) flatSourceLookup[sub.key] = sub;
    });
  });

  useEffect(() => {
    if (currentScopeSources.length > 0 && !flatSourceLookup[selectedSourceKey]) {
      setSelectedSourceKey(currentScopeSources[0].key);
    }
  }, [scope, sourcesData]);

  // Auto-select default group matching scope
  useEffect(() => {
    if (groupsData && groupsData.length > 0) {
      const matching =
        groupsData.find((g) => g.is_active && g.default_scope === scope) ||
        groupsData.find((g) => g.is_active);
      if (matching && !selectedGroupId) {
        setSelectedGroupId(String(matching.id));
      }
    }
  }, [groupsData, scope]);

  // Re-render preview images when imageMode, maxEmpRowsImg, or dataset changes
  useEffect(() => {
    let active = true;
    if (!dataset) {
      setGeneratedImages([]);
      return;
    }
    generateReportImages(dataset, { imageMode, maxEmpRows: maxEmpRowsImg }).then((imgs) => {
      if (active) setGeneratedImages(imgs);
    });
    return () => {
      active = false;
    };
  }, [dataset, imageMode, maxEmpRowsImg]);

  const activeSourceObj = flatSourceLookup[selectedSourceKey] || currentScopeSources[0] || null;
  const activeParentGroup =
    currentScopeSources.find(
      (s) =>
        (s.sub_categories || []).length > 0 &&
        (s.key === activeSourceObj?.key || (s.sub_categories || []).some((sub) => sub.key === activeSourceObj?.key))
    ) || null;
  const subCategoryOptions = activeParentGroup?.sub_categories || [];

  // Generate Report Mutation
  const generateMutation = useMutation({
    mutationFn: (useGemini) => {
      const target = activeSourceObj;
      return autodidongApi.generateReport({
        scope,
        source_type: target?.source_type || (scope === 'all_wo_hth' ? 'fixed_wo' : null),
        source_id: target?.source_id ?? null,
        sub_id: target?.sub_id ?? null,
        tag: target?.tag || null,
        exclude_tu_choi: excludeTuChoi,
        sort_by: sortBy,
        sort_order: sortOrder,
        only_no_progress_yesterday: onlyNoProgressYesterday,
        max_groups: Number(maxGroups) || 5,
        max_employees: Number(maxEmployees) || 12,
        use_gemini: useGemini,
        custom_instruction: customInstruction,
      });
    },
    onSuccess: (res) => {
      setDataset(res.dataset);
      setReportText(res.text || '');
      setGenNotice(res.notice || '');
      setSendStatusMsg(null);
      if (window.innerWidth <= 960) {
        setTimeout(() => {
          const el = document.getElementById('autodidong-preview-box');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    },
    onError: (err) => {
      alert('Lỗi tạo báo cáo: ' + (err.response?.data?.detail || err.message));
    },
  });

  // Send to NetChat Mutation
  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!reportText.trim()) {
        throw new Error('Nội dung tin nhắn đang trống!');
      }

      let targetChannelId = '';
      let targetChannelName = '';

      if (sendTargetMode === 'dm') {
        if (!dmUsername.trim()) {
          throw new Error('Vui lòng nhập username người nhận test DM!');
        }
        const dmRes = await autodidongApi.createDirectChannel(dmUsername.trim());
        targetChannelId = dmRes.channel_id;
        targetChannelName = `DM @${dmRes.target_username}`;
      } else {
        const grp = (groupsData || []).find((g) => String(g.id) === String(selectedGroupId));
        if (!grp) {
          throw new Error('Vui lòng chọn nhóm NetChat để gửi (hoặc tạo nhóm trong tab Thiết Lập)!');
        }
        targetChannelId = grp.channel_id;
        targetChannelName = grp.name;
      }

      const formData = new FormData();
      formData.append('channel_id', targetChannelId);
      formData.append('channel_name', targetChannelName);
      formData.append('scope', scope);
      formData.append('report_name', dataset?.report_title || scope);
      formData.append('message', reportText);
      if (rootPostId.trim()) {
        formData.append('root_id', rootPostId.trim());
      }
      for (const img of generatedImages) {
        if (img.blob) {
          formData.append('files', img.blob, img.filename);
        }
      }

      return autodidongApi.sendReport(formData);
    },
    onSuccess: (res) => {
      setSendStatusMsg({
        type: 'success',
        text: `${res.message} (Post ID: ${res.post_id || '--'}, Đã đính kèm ${res.image_count} ảnh)`,
      });
      queryClient.invalidateQueries({ queryKey: ['autodidong-logs'] });
    },
    onError: (err) => {
      setSendStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || err.message || 'Gửi lên NetChat thất bại!',
      });
    },
  });

  // Settings Mutations
  const saveSettingsMutation = useMutation({
    mutationFn: (payload) => autodidongApi.updateSettings(payload),
    onSuccess: () => {
      setGeminiApiKeyInput('');
      setNetchatTokenInput('');
      refetchSettings();
      alert('Đã lưu thiết lập thành công!');
    },
    onError: (err) => {
      alert('Lỗi lưu thiết lập: ' + (err.response?.data?.detail || err.message));
    },
  });

  const testBotMutation = useMutation({
    mutationFn: autodidongApi.testNetChat,
    onSuccess: (res) => {
      setBotTestResult({ ok: true, data: res });
      if (res.bot_id) setNetchatBotUserIdInput(res.bot_id);
      refetchSettings();
    },
    onError: (err) => {
      setBotTestResult({ ok: false, error: err.response?.data?.detail || err.message });
    },
  });

  const loadChannelsMutation = useMutation({
    mutationFn: autodidongApi.getNetChatChannels,
    onSuccess: (list) => setBotChannels(list || []),
    onError: (err) => alert('Lỗi lấy danh sách kênh: ' + (err.response?.data?.detail || err.message)),
  });

  const searchUsersMutation = useMutation({
    mutationFn: (term) => autodidongApi.searchNetChatUsers(term),
    onSuccess: (list) => setUserSearchResults(list || []),
    onError: (err) => alert('Lỗi tìm user NetChat: ' + (err.response?.data?.detail || err.message)),
  });

  const createGroupMutation = useMutation({
    mutationFn: autodidongApi.createGroup,
    onSuccess: () => {
      setNewGroupName('');
      setNewGroupChannelId('');
      setNewGroupDesc('');
      refetchGroups();
      alert('Đã thêm nhóm gửi NetChat thành công!');
    },
    onError: (err) => alert('Lỗi thêm nhóm: ' + (err.response?.data?.detail || err.message)),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: autodidongApi.deleteGroup,
    onSuccess: () => refetchGroups(),
    onError: (err) => alert('Lỗi xóa nhóm: ' + (err.response?.data?.detail || err.message)),
  });

  // Schedule Mutations
  const createScheduleMutation = useMutation({
    mutationFn: () => {
      const target = activeSourceObj;
      if (sendTargetMode === 'group' && !selectedGroupId) {
        throw new Error('Vui lòng chọn Nhóm NetChat nhận báo cáo trước khi hẹn giờ!');
      }
      if (sendTargetMode === 'dm' && !dmUsername.trim()) {
        throw new Error('Vui lòng nhập username người nhận DM trước khi hẹn giờ!');
      }
      return autodidongApi.createSchedule({
        name: schedName.trim() || undefined,
        is_active: true,
        schedule_time: schedTime,
        frequency: schedFrequency,
        days_of_week: schedFrequency === 'custom_days' ? schedDays.join(',') : undefined,
        run_date: schedFrequency === 'once' ? schedRunDate : undefined,
        scope,
        source_type: target?.source_type || (scope === 'all_wo_hth' ? 'fixed_wo' : null),
        source_id: target?.source_id ?? null,
        sub_id: target?.sub_id ?? null,
        tag: target?.tag || null,
        report_title_hint: target?.name || dataset?.report_title || scope,
        exclude_tu_choi: excludeTuChoi,
        sort_by: sortBy,
        sort_order: sortOrder,
        only_no_progress_yesterday: onlyNoProgressYesterday,
        max_groups: Number(maxGroups) || 5,
        max_employees: Number(maxEmployees) || 12,
        use_gemini: schedUseGemini,
        custom_instruction: customInstruction,
        image_mode: imageMode,
        max_emp_rows_img: Number(maxEmpRowsImg),
        target_type: sendTargetMode,
        netchat_group_id: sendTargetMode === 'group' ? Number(selectedGroupId) : null,
        dm_username: sendTargetMode === 'dm' ? dmUsername.trim() : null,
        root_id: rootPostId.trim() || undefined,
      });
    },
    onSuccess: (created) => {
      setSchedName('');
      setShowQuickSchedBox(false);
      refetchSchedules();
      refetchScheduleHistory();
      alert(`Đã tạo lịch hẹn "${created.name}" (${created.next_run_display})!\nKhi đến giờ, hệ thống tự lấy số liệu mới, tạo text & ảnh và gửi lên NetChat.`);
    },
    onError: (err) => alert('Lỗi tạo lịch hẹn: ' + (err.response?.data?.detail || err.message)),
  });

  const toggleScheduleMutation = useMutation({
    mutationFn: ({ id, is_active }) => autodidongApi.updateSchedule(id, { is_active }),
    onSuccess: () => {
      refetchSchedules();
      refetchScheduleHistory();
    },
    onError: (err) => alert('Lỗi cập nhật lịch: ' + (err.response?.data?.detail || err.message)),
  });

  const updateScheduleMutation = useMutation({
    mutationFn: ({ id, payload }) => autodidongApi.updateSchedule(id, payload),
    onSuccess: () => {
      setEditingSchedId(null);
      setEditSchedForm({});
      refetchSchedules();
      refetchScheduleHistory();
    },
    onError: (err) => alert('Lỗi cập nhật giờ/lịch: ' + (err.response?.data?.detail || err.message)),
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: autodidongApi.deleteSchedule,
    onSuccess: () => {
      refetchSchedules();
      refetchScheduleHistory();
    },
    onError: (err) => alert('Lỗi xóa lịch: ' + (err.response?.data?.detail || err.message)),
  });

  const restoreScheduleMutation = useMutation({
    mutationFn: autodidongApi.restoreScheduleFromHistory,
    onSuccess: (restored) => {
      refetchSchedules();
      refetchScheduleHistory();
      alert(`Đã khôi phục lịch "${restored.name}" (${restored.next_run_display})!`);
    },
    onError: (err) => alert('Lỗi khôi phục lịch: ' + (err.response?.data?.detail || err.message)),
  });

  const runNowScheduleMutation = useMutation({
    mutationFn: (id) => {
      setRunningSchedId(id);
      return autodidongApi.runScheduleNow(id);
    },
    onSuccess: (res) => {
      setRunningSchedId(null);
      refetchSchedules();
      refetchScheduleHistory();
      queryClient.invalidateQueries({ queryKey: ['autodidong-logs'] });
      alert(res.message || 'Đã chạy thử lịch hẹn thành công!');
    },
    onError: (err) => {
      setRunningSchedId(null);
      refetchSchedules();
      refetchScheduleHistory();
      alert('Chạy thử thất bại: ' + (err.response?.data?.detail || err.message));
    },
  });

  const handleDownloadImage = (img) => {
    const a = document.createElement('a');
    a.href = img.dataUrl;
    a.download = img.filename;
    a.click();
  };

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(reportText).then(() => {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
    });
  };

  const renderScopeAndTableSelector = () => (
    <>
      <div>
        <label className="auto-label">1. PHẠM VI BÁO CÁO</label>
        <div className="auto-scope-grid">
          {SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setScope(opt.id)}
              className={`auto-scope-btn ${scope === opt.id ? 'active' : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {currentScopeSources.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div>
            <label className="auto-label">2. CHỌN BẢNG BÁO CÁO (MẸ / CON / ĐỘC LẬP)</label>
            <select
              className="select-filter auto-input"
              value={activeSourceObj?.key || ''}
              onChange={(e) => setSelectedSourceKey(e.target.value)}
              style={{ fontWeight: 600 }}
            >
              {currentScopeSources.map((src) =>
                (src.sub_categories || []).length > 0 ? (
                  <optgroup key={src.key} label={src.name}>
                    <option value={src.key}>
                      Toàn bộ: {src.name}
                    </option>
                    {src.sub_categories.map((sub) => (
                      <option key={sub.key} value={sub.key}>
                        {'\u00A0\u00A0↳ '} {sub.name}
                        {sub.keyword ? ` (${sub.keyword})` : ''}
                        {sub.count != null ? ` (${sub.count} WO)` : ''}
                      </option>
                    ))}
                  </optgroup>
                ) : (
                  <option key={src.key} value={src.key}>
                    {src.name}
                  </option>
                )
              )}
            </select>
          </div>

          {activeParentGroup && subCategoryOptions.length > 0 && (
            <div>
              <label className="auto-label">CHỌN NHANH BẢNG MẸ / BẢNG CON</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setSelectedSourceKey(activeParentGroup.key)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    borderRadius: '14px',
                    cursor: 'pointer',
                    border:
                      activeSourceObj?.key === activeParentGroup.key
                        ? '1.5px solid var(--brand-primary)'
                        : '1px solid var(--border-color)',
                    background:
                      activeSourceObj?.key === activeParentGroup.key
                        ? 'var(--brand-primary)'
                        : 'var(--bg-tertiary)',
                    color:
                      activeSourceObj?.key === activeParentGroup.key ? '#ffffff' : 'var(--text-primary)',
                  }}
                >
                  Tổng hợp ({activeParentGroup.name})
                </button>
                {subCategoryOptions.map((sub) => {
                  const isPicked = activeSourceObj?.key === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => setSelectedSourceKey(sub.key)}
                      style={{
                        padding: '5px 10px',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        borderRadius: '14px',
                        cursor: 'pointer',
                        border: isPicked
                          ? '1.5px solid var(--brand-primary)'
                          : '1px solid var(--border-color)',
                        background: isPicked ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                        color: isPicked ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      {sub.name}
                      {sub.count != null ? ` (${sub.count})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="autodidong-wrapper">
      {/* Top Page Header & Sub-Tabs */}
      <div className="table-card auto-top-bar">
        <div className="auto-top-title-box">
          <h2 className="auto-page-title">
            <Bot size={20} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
            <span>Báo Cáo Tự Động (/autodidong)</span>
          </h2>
          <p className="auto-page-desc">
            Tổng hợp ALL-WO-HTH, Cơ Điện, Nhà Trạm bằng Gemini AI, cắt/ghép ảnh bảng và gửi qua Bot NetChat.
          </p>
        </div>

        <div className="auto-subnav">
          <button
            type="button"
            className={`auto-subnav-btn ${activeTab === 'compose' ? 'active' : ''}`}
            onClick={() => setActiveTab('compose')}
          >
            <Send size={15} />
            <span>Tạo & Gửi</span>
          </button>
          <button
            type="button"
            className={`auto-subnav-btn ${activeTab === 'schedules' ? 'active' : ''}`}
            onClick={() => setActiveTab('schedules')}
          >
            <Clock size={15} />
            <span>Hẹn Giờ{activeSchedulesCount > 0 ? ` (${activeSchedulesCount})` : ''}</span>
          </button>
          <button
            type="button"
            className={`auto-subnav-btn ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={15} />
            <span>Thiết Lập</span>
          </button>
          <button
            type="button"
            className={`auto-subnav-btn ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => setActiveTab('logs')}
          >
            <History size={15} />
            <span>Lịch Sử</span>
          </button>
        </div>
      </div>

      {/* ================= TAB 1: COMPOSE & SEND ================= */}
      {activeTab === 'compose' && (
        <div className="autodidong-grid">
          {/* Left Panel: Data Source & Sort/Image Controls */}
          <div className="table-card auto-panel-card">
            {renderScopeAndTableSelector()}

            {/* Step 3: Custom Sort & Filter */}
            <div className="auto-section-box">
              <label className="auto-label" style={{ margin: 0, color: 'var(--brand-primary)' }}>
                3. SẮP XẾP & LỌC DỮ LIỆU KHI GỬI
              </label>

              <div className="auto-form-grid-2">
                <div>
                  <span className="auto-sublabel">Sắp xếp theo</span>
                  <select
                    className="select-filter auto-input"
                    value={sortBy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSortBy(val);
                      if (val === 'completion_rate') setSortOrder('asc');
                      else setSortOrder('desc');
                    }}
                    style={{ fontWeight: 600 }}
                  >
                    {SORT_BY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="auto-sublabel">Thứ tự</span>
                  <select
                    className="select-filter auto-input"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    style={{ fontWeight: 600 }}
                  >
                    <option value="desc">Giảm dần</option>
                    <option value="asc">Tăng dần</option>
                  </select>
                </div>
              </div>

              <div className="auto-form-grid-even">
                <div>
                  <span className="auto-sublabel">Top Cụm (Text)</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    className="select-filter auto-input"
                    value={maxGroups}
                    onChange={(e) => setMaxGroups(e.target.value)}
                  />
                </div>
                <div>
                  <span className="auto-sublabel">Top FT (Text)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="select-filter auto-input"
                    value={maxEmployees}
                    onChange={(e) => setMaxEmployees(e.target.value)}
                  />
                </div>
              </div>

              <label className="auto-checkbox-row">
                <input
                  type="checkbox"
                  checked={onlyNoProgressYesterday}
                  onChange={(e) => setOnlyNoProgressYesterday(e.target.checked)}
                  style={{ accentColor: 'var(--brand-primary)' }}
                />
                <span>Chỉ lọc cụm/FT hôm qua chưa đóng việc (= 0)</span>
              </label>

              <label className="auto-checkbox-row">
                <input
                  type="checkbox"
                  checked={excludeTuChoi}
                  onChange={(e) => setExcludeTuChoi(e.target.checked)}
                  style={{ accentColor: '#e11d48' }}
                />
                <span>Ẩn các WO FT từ chối / CĐ từ chối</span>
              </label>
            </div>

            {/* Step 4: Image Cut / Merge Options */}
            <div className="auto-section-box">
              <label className="auto-label" style={{ margin: 0, color: 'var(--brand-primary)' }}>
                4. CẮT & GHÉP ẢNH BẢNG SỐ LIỆU
              </label>

              <div className="auto-form-grid-2">
                <div>
                  <span className="auto-sublabel">Chế độ ảnh</span>
                  <select
                    className="select-filter auto-input"
                    value={imageMode}
                    onChange={(e) => setImageMode(e.target.value)}
                    style={{ fontWeight: 600 }}
                  >
                    {IMAGE_MODE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="auto-sublabel">Số dòng FT trong ảnh</span>
                  <select
                    className="select-filter auto-input"
                    value={maxEmpRowsImg}
                    onChange={(e) => setMaxEmpRowsImg(Number(e.target.value))}
                    style={{ fontWeight: 600 }}
                  >
                    <option value={15}>Top 15 FT</option>
                    <option value={25}>Top 25 FT</option>
                    <option value={40}>Top 40 FT</option>
                    <option value={0}>Tất cả FT</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Step 5: Custom Prompt & Generate Buttons */}
            <div>
              <label className="auto-label">5. HƯỚNG PHÂN TÍCH CHO GEMINI (TÙY CHỌN)</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '7px' }}>
                {[
                  {
                    label: '🎯 Nên làm gì trước',
                    text: 'Phân tích kỹ cụm nào và FT nào nên ưu tiên xử lý trước để giảm nhanh quá hạn và kéo tỷ lệ hoàn thành.',
                  },
                  {
                    label: '🔥 Nhắc gắt điểm nóng',
                    text: 'Nhấn mạnh các cụm và FT có tồn/quá hạn cao hoặc đứng yên chưa đóng việc hôm qua/hôm nay, giọng văn đôn đốc quyết liệt.',
                  },
                  {
                    label: '📈 So sánh tốc độ 7 ngày',
                    text: 'So sánh tốc độ xử lý 7 ngày qua giữa cụm làm tốt nhất và cụm chậm nhất, chỉ ra chỗ cần cải thiện.',
                  },
                  {
                    label: '⚡ Ngắn gọn cho lãnh đạo',
                    text: 'Viết cô đọng tối đa 12-15 dòng, đi thẳng vào cụm nóng, FT tồn nhiều nhất và 2 hành động cần làm ngay.',
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setCustomInstruction(preset.text)}
                    style={{
                      padding: '4px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '12px',
                      cursor: 'pointer',
                      border: customInstruction === preset.text ? '1px solid var(--brand-primary)' : '1px solid var(--border-color)',
                      background: customInstruction === preset.text ? 'var(--brand-light)' : 'var(--bg-secondary)',
                      color: customInstruction === preset.text ? 'var(--brand-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                className="select-filter auto-input"
                placeholder="VD: Nhấn mạnh cụm nào tồn nhiều quá hạn nhiều cần làm trước..."
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                style={{ resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-primary auto-full-btn"
                onClick={() => generateMutation.mutate(true)}
                disabled={generateMutation.isPending}
                style={{ padding: '11px 16px', fontSize: '0.88rem', fontWeight: 700, gap: '8px', justifyContent: 'center' }}
              >
                <Sparkles size={16} />
                {generateMutation.isPending ? 'Đang phân tích & tạo...' : 'Phân Tích & Gen (Gemini AI + Ảnh)'}
              </button>

              <button
                type="button"
                className="btn btn-outline auto-full-btn"
                onClick={() => generateMutation.mutate(false)}
                disabled={generateMutation.isPending}
                style={{ padding: '9px 14px', fontSize: '0.82rem', fontWeight: 700, gap: '6px', justifyContent: 'center' }}
              >
                <FileText size={15} />
                Tạo Nhanh Theo Mẫu Chuẩn
              </button>

              {!settingsData?.has_gemini_api_key && (
                <div style={{ fontSize: '0.75rem', color: '#d97706', background: 'rgba(245, 158, 11, 0.1)', padding: '7px 10px', borderRadius: '6px', border: '1px solid rgba(245, 158, 11, 0.3)' }}>
                  Chưa có Gemini API Key — vào tab <strong>Thiết Lập</strong> để thêm, hoặc dùng nút "Tạo Nhanh Theo Mẫu Chuẩn" ngay!
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Preview Message + Cut Images + Send to NetChat */}
          <div id="autodidong-preview-box" style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            {/* Message Preview & Edit Card */}
            <div className="table-card auto-panel-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <MessageSquare size={18} style={{ color: 'var(--brand-primary)' }} />
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 800, margin: 0 }}>
                    Tin Nhắn Gửi NetChat
                  </h3>
                  {dataset && (
                    <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                      {dataset.report_title}
                    </span>
                  )}
                </div>

                {reportText && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleCopyMessage}
                    style={{ padding: '5px 10px', fontSize: '0.76rem', gap: '5px' }}
                  >
                    {copiedText ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                    {copiedText ? 'Đã copy' : 'Copy'}
                  </button>
                )}
              </div>

              {genNotice && (
                <div style={{ fontSize: '0.78rem', color: 'var(--brand-primary)', background: 'var(--brand-light)', padding: '7px 10px', borderRadius: '6px', fontWeight: 600 }}>
                  {genNotice}
                </div>
              )}

              <textarea
                rows={12}
                className="select-filter auto-input"
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder="Bấm 'Phân Tích & Gen' để tạo nội dung và cắt ảnh bảng..."
                style={{
                  fontFamily: 'var(--font-mono)',
                  lineHeight: 1.55,
                  resize: 'vertical',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-muted)', flexWrap: 'wrap', gap: '4px' }}>
                <span>Có thể sửa trực tiếp trước khi bấm Gửi.</span>
                <span>{reportText.length} ký tự</span>
              </div>
            </div>

            {/* Cut/Merged Images Preview */}
            <div className="table-card auto-panel-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ImageIcon size={18} style={{ color: 'var(--brand-primary)' }} />
                <h3 style={{ fontSize: '0.96rem', fontWeight: 800, margin: 0 }}>
                  Ảnh Bảng Đính Kèm ({generatedImages.length})
                </h3>
              </div>

              {generatedImages.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px 12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                  {imageMode === 'none'
                    ? 'Đang ở chế độ "Không gửi kèm ảnh".'
                    : 'Chưa có ảnh — bấm tạo báo cáo để hệ thống tự cắt/ghép ảnh bảng.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {generatedImages.map((img) => (
                    <div
                      key={img.filename}
                      style={{
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-md)',
                        overflow: 'hidden',
                        background: '#ffffff',
                      }}
                    >
                      <div
                        style={{
                          padding: '8px 10px',
                          background: 'var(--bg-tertiary)',
                          borderBottom: '1px solid var(--border-color)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {img.label} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({img.width}×{img.height}px)</span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => handleDownloadImage(img)}
                          style={{ padding: '4px 9px', fontSize: '0.74rem', gap: '4px' }}
                        >
                          <Download size={13} /> Tải ảnh
                        </button>
                      </div>
                      <div style={{ padding: '6px', overflowX: 'auto', maxHeight: '380px', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
                        <img
                          src={img.dataUrl}
                          alt={img.label}
                          style={{ maxWidth: '100%', height: 'auto', display: 'block', margin: '0 auto', borderRadius: '4px' }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Destination NetChat Channel & Send Box */}
            <div className="table-card auto-panel-card" style={{ border: '1.5px solid rgba(2, 132, 199, 0.35)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ fontSize: '0.96rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Send size={17} style={{ color: 'var(--brand-primary)' }} />
                  <span>Gửi Lên NetChat</span>
                </h3>

                <div style={{ display: 'inline-flex', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setSendTargetMode('group')}
                    style={{
                      padding: '5px 11px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: sendTargetMode === 'group' ? 'var(--brand-primary)' : 'var(--bg-tertiary)',
                      color: sendTargetMode === 'group' ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    Vào Nhóm
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendTargetMode('dm')}
                    style={{
                      padding: '5px 11px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      border: 'none',
                      borderLeft: '1px solid var(--border-color)',
                      cursor: 'pointer',
                      background: sendTargetMode === 'dm' ? 'var(--brand-primary)' : 'var(--bg-tertiary)',
                      color: sendTargetMode === 'dm' ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    Test DM User
                  </button>
                </div>
              </div>

              <div className="auto-form-grid-2">
                {sendTargetMode === 'group' ? (
                  <div>
                    <span className="auto-sublabel">Nhóm NetChat đã lưu</span>
                    <select
                      className="select-filter auto-input"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      style={{ fontWeight: 600 }}
                    >
                      <option value="">-- Chọn nhóm nhận --</option>
                      {(groupsData || [])
                        .filter((g) => g.is_active)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.channel_id})
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <span className="auto-sublabel">Username nhận tin test DM</span>
                    <input
                      type="text"
                      className="select-filter auto-input"
                      placeholder="Nhập username NetChat..."
                      value={dmUsername}
                      onChange={(e) => setDmUsername(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <span className="auto-sublabel">Root Post ID (reply thread - tùy chọn)</span>
                  <input
                    type="text"
                    className="select-filter auto-input"
                    placeholder="Để trống để gửi mới"
                    value={rootPostId}
                    onChange={(e) => setRootPostId(e.target.value)}
                  />
                </div>
              </div>

              {!settingsData?.has_netchat_bot_token && (
                <div style={{ fontSize: '0.78rem', color: '#dc2626', background: 'rgba(239, 68, 68, 0.08)', padding: '8px 10px', borderRadius: '6px', border: '1px solid rgba(239, 68, 68, 0.25)' }}>
                  Chưa cấu hình <strong>BOT_TOKEN</strong> của NetChat! Vào tab <strong>Thiết Lập</strong> để nhập token.
                </div>
              )}

              {sendStatusMsg && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: sendStatusMsg.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                    color: sendStatusMsg.type === 'success' ? 'var(--success-dark)' : 'var(--danger-dark)',
                    border: `1px solid ${sendStatusMsg.type === 'success' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.35)'}`,
                  }}
                >
                  {sendStatusMsg.type === 'success' ? <CheckCircle2 size={16} style={{ flexShrink: 0 }} /> : <AlertTriangle size={16} style={{ flexShrink: 0 }} />}
                  <span style={{ wordBreak: 'break-word' }}>{sendStatusMsg.text}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-outline auto-full-btn-sm"
                  onClick={() => setShowQuickSchedBox((p) => !p)}
                  style={{ padding: '10px 16px', fontSize: '0.84rem', fontWeight: 700, gap: '6px', justifyContent: 'center' }}
                >
                  <Clock size={15} />
                  {showQuickSchedBox ? 'Đóng Hẹn Giờ' : 'Hẹn Giờ Gửi Tự Động'}
                </button>

                <button
                  type="button"
                  className="btn btn-primary auto-full-btn"
                  onClick={() => sendMutation.mutate()}
                  disabled={sendMutation.isPending || !reportText.trim()}
                  style={{ padding: '11px 22px', fontSize: '0.9rem', fontWeight: 700, gap: '8px', justifyContent: 'center', background: '#059669', borderColor: '#059669' }}
                >
                  <Send size={16} />
                  {sendMutation.isPending ? 'Đang upload & gửi lên NetChat...' : 'Gửi Báo Cáo Lên NetChat'}
                </button>
              </div>

              {showQuickSchedBox && (
                <div className="auto-section-box" style={{ marginTop: '4px', borderColor: 'var(--brand-primary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <span className="auto-label" style={{ margin: 0, color: 'var(--brand-primary)' }}>
                      LÊN LỊCH HẸN GỬI TỰ ĐỘNG CHO CẤU HÌNH ĐANG CHỌN
                    </span>
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      Bảng: <strong>{activeSourceObj?.name || scope}</strong>
                    </span>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Đến giờ hẹn, hệ thống tự truy vấn số liệu mới nhất tại thời điểm đó, tự tạo text + ảnh và gửi thẳng lên NetChat.
                  </div>

                  <div className="auto-form-grid-2">
                    <div>
                      <span className="auto-sublabel">Giờ gửi (giờ VN) *</span>
                      <input
                        type="time"
                        className="select-filter auto-input"
                        value={schedTime}
                        onChange={(e) => setSchedTime(e.target.value)}
                        style={{ fontWeight: 700 }}
                      />
                    </div>
                    <div>
                      <span className="auto-sublabel">Tần suất lặp</span>
                      <select
                        className="select-filter auto-input"
                        value={schedFrequency}
                        onChange={(e) => setSchedFrequency(e.target.value)}
                        style={{ fontWeight: 600 }}
                      >
                        <option value="daily">Hằng ngày</option>
                        <option value="weekdays">Thứ 2 - Thứ 6</option>
                        <option value="custom_days">Chọn thứ trong tuần</option>
                        <option value="once">Gửi 1 lần duy nhất</option>
                      </select>
                    </div>
                  </div>

                  {schedFrequency === 'custom_days' && (
                    <div>
                      <span className="auto-sublabel">Chọn các thứ sẽ gửi</span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {[
                          { v: '0', l: 'T2' },
                          { v: '1', l: 'T3' },
                          { v: '2', l: 'T4' },
                          { v: '3', l: 'T5' },
                          { v: '4', l: 'T6' },
                          { v: '5', l: 'T7' },
                          { v: '6', l: 'CN' },
                        ].map((d) => {
                          const on = schedDays.includes(d.v);
                          return (
                            <button
                              key={d.v}
                              type="button"
                              onClick={() =>
                                setSchedDays((prev) =>
                                  prev.includes(d.v) ? prev.filter((x) => x !== d.v) : [...prev, d.v].sort()
                                )
                              }
                              style={{
                                padding: '4px 10px',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: on ? '1px solid var(--brand-primary)' : '1px solid var(--border-color)',
                                background: on ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                                color: on ? '#fff' : 'var(--text-secondary)',
                              }}
                            >
                              {d.l}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {schedFrequency === 'once' && (
                    <div>
                      <span className="auto-sublabel">Ngày gửi</span>
                      <input
                        type="date"
                        className="select-filter auto-input"
                        value={schedRunDate}
                        onChange={(e) => setSchedRunDate(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="auto-form-grid-2">
                    <div>
                      <span className="auto-sublabel">Tên lịch hẹn (tùy chọn)</span>
                      <input
                        type="text"
                        className="select-filter auto-input"
                        placeholder={`VD: ${schedTime} - ${activeSourceObj?.name || scope}`}
                        value={schedName}
                        onChange={(e) => setSchedName(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                      <label className="auto-checkbox-row" style={{ height: '36px' }}>
                        <input
                          type="checkbox"
                          checked={schedUseGemini}
                          onChange={(e) => setSchedUseGemini(e.target.checked)}
                          style={{ accentColor: 'var(--brand-primary)' }}
                        />
                        <span>Dùng Gemini AI phân tích (bỏ tích = Mẫu chuẩn)</span>
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setActiveTab('schedules')}
                      style={{ padding: '7px 12px', fontSize: '0.78rem' }}
                    >
                      Xem tất cả lịch ({schedulesList.length})
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => createScheduleMutation.mutate()}
                      disabled={createScheduleMutation.isPending}
                      style={{ padding: '8px 16px', fontSize: '0.82rem', fontWeight: 700, gap: '6px' }}
                    >
                      <Clock size={14} />
                      {createScheduleMutation.isPending ? 'Đang lưu lịch...' : 'Lưu Lịch Hẹn Gửi'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB: SCHEDULED AUTO REPORTS ================= */}
      {activeTab === 'schedules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="table-card auto-panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Clock size={18} style={{ color: 'var(--brand-primary)' }} />
                  <span>Lịch Hẹn Gửi Báo Cáo Tự Động</span>
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '3px 0 0 0' }}>
                  Khi đến giờ hẹn, server tự lấy số liệu mới nhất tại thời điểm chạy, tự tạo nội dung + cắt ảnh PNG và gửi lên NetChat.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {schedulesResp?.server_time_vn && (
                  <span className="badge badge-info" style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)' }}>
                    Giờ server VN: {schedulesResp.server_time_vn}
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setActiveTab('logs')}
                  style={{ padding: '6px 12px', fontSize: '0.78rem', gap: '5px' }}
                >
                  <History size={13} /> Lịch sử & Khôi phục
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => refetchSchedules()}
                  style={{ padding: '6px 12px', fontSize: '0.78rem', gap: '5px' }}
                >
                  <RefreshCw size={13} /> Làm mới
                </button>
              </div>
            </div>

            {/* Create Schedule Card (Direct report, filter, image, time & target controls) */}
            <div className="auto-section-box" style={{ borderColor: 'rgba(2, 132, 199, 0.35)' }}>
              <span className="auto-label" style={{ margin: 0, color: 'var(--brand-primary)' }}>
                + TẠO LỊCH HẸN GỬI MỚI
              </span>

              {renderScopeAndTableSelector()}

              <div className="auto-form-grid-2">
                <div>
                  <span className="auto-sublabel">Sắp xếp theo</span>
                  <select
                    className="select-filter auto-input"
                    value={sortBy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSortBy(val);
                      if (val === 'completion_rate') setSortOrder('asc');
                      else setSortOrder('desc');
                    }}
                    style={{ fontWeight: 600 }}
                  >
                    {SORT_BY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="auto-sublabel">Thứ tự & Chế độ ảnh</span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '6px' }}>
                    <select
                      className="select-filter auto-input"
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value)}
                    >
                      <option value="desc">Giảm dần</option>
                      <option value="asc">Tăng dần</option>
                    </select>
                    <select
                      className="select-filter auto-input"
                      value={imageMode}
                      onChange={(e) => setImageMode(e.target.value)}
                    >
                      {IMAGE_MODE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="auto-group-form">
                <div>
                  <span className="auto-sublabel">Giờ hẹn (VN) *</span>
                  <input
                    type="time"
                    className="select-filter auto-input"
                    value={schedTime}
                    onChange={(e) => setSchedTime(e.target.value)}
                    style={{ fontWeight: 700 }}
                  />
                </div>
                <div>
                  <span className="auto-sublabel">Tần suất</span>
                  <select
                    className="select-filter auto-input"
                    value={schedFrequency}
                    onChange={(e) => setSchedFrequency(e.target.value)}
                  >
                    <option value="daily">Hằng ngày</option>
                    <option value="weekdays">Thứ 2 - Thứ 6</option>
                    <option value="custom_days">Chọn thứ trong tuần</option>
                    <option value="once">1 lần duy nhất</option>
                  </select>
                </div>
                <div>
                  <span className="auto-sublabel">Nhóm nhận NetChat</span>
                  <select
                    className="select-filter auto-input"
                    value={sendTargetMode === 'group' ? selectedGroupId : '__dm__'}
                    onChange={(e) => {
                      if (e.target.value === '__dm__') {
                        setSendTargetMode('dm');
                      } else {
                        setSendTargetMode('group');
                        setSelectedGroupId(e.target.value);
                      }
                    }}
                  >
                    <option value="">-- Chọn nhóm nhận --</option>
                    {(groupsData || [])
                      .filter((g) => g.is_active)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    <option value="__dm__">Gửi DM theo username...</option>
                  </select>
                </div>
                <div>
                  <span className="auto-sublabel">
                    {sendTargetMode === 'dm' ? 'Username DM *' : 'Tên lịch hẹn (tùy chọn)'}
                  </span>
                  {sendTargetMode === 'dm' ? (
                    <input
                      type="text"
                      className="select-filter auto-input"
                      placeholder="VD: ngannq1"
                      value={dmUsername}
                      onChange={(e) => setDmUsername(e.target.value)}
                    />
                  ) : (
                    <input
                      type="text"
                      className="select-filter auto-input"
                      placeholder={`VD: ${schedTime} - ${activeSourceObj?.name || scope}`}
                      value={schedName}
                      onChange={(e) => setSchedName(e.target.value)}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-primary auto-full-btn-sm"
                  onClick={() => createScheduleMutation.mutate()}
                  disabled={createScheduleMutation.isPending}
                  style={{ padding: '8px 16px', fontSize: '0.82rem', fontWeight: 700, gap: '5px', justifyContent: 'center' }}
                >
                  <Plus size={15} /> Lưu Lịch
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <label className="auto-checkbox-row">
                  <input
                    type="checkbox"
                    checked={schedUseGemini}
                    onChange={(e) => setSchedUseGemini(e.target.checked)}
                    style={{ accentColor: 'var(--brand-primary)' }}
                  />
                  <span>Dùng Gemini AI phân tích (bỏ tích = Mẫu chuẩn)</span>
                </label>

                <label className="auto-checkbox-row">
                  <input
                    type="checkbox"
                    checked={excludeTuChoi}
                    onChange={(e) => setExcludeTuChoi(e.target.checked)}
                    style={{ accentColor: '#e11d48' }}
                  />
                  <span>Ẩn WO FT/CĐ từ chối</span>
                </label>

                {schedFrequency === 'once' && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>Ngày chạy:</span>
                    <input
                      type="date"
                      className="select-filter auto-input"
                      value={schedRunDate}
                      onChange={(e) => setSchedRunDate(e.target.value)}
                      style={{ width: 'auto' }}
                    />
                  </div>
                )}

                {schedFrequency === 'custom_days' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {[
                      { v: '0', l: 'T2' },
                      { v: '1', l: 'T3' },
                      { v: '2', l: 'T4' },
                      { v: '3', l: 'T5' },
                      { v: '4', l: 'T6' },
                      { v: '5', l: 'T7' },
                      { v: '6', l: 'CN' },
                    ].map((d) => {
                      const on = schedDays.includes(d.v);
                      return (
                        <button
                          key={d.v}
                          type="button"
                          onClick={() =>
                            setSchedDays((prev) =>
                              prev.includes(d.v) ? prev.filter((x) => x !== d.v) : [...prev, d.v].sort()
                            )
                          }
                          style={{
                            padding: '3px 9px',
                            borderRadius: '10px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: on ? '1px solid var(--brand-primary)' : '1px solid var(--border-color)',
                            background: on ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                            color: on ? '#fff' : 'var(--text-secondary)',
                          }}
                        >
                          {d.l}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Saved Schedules List */}
            {schedulesList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px', color: 'var(--text-muted)', fontSize: '0.86rem', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
                Chưa có lịch hẹn gửi tự động nào. Hãy chọn bảng ở tab <strong>Tạo & Gửi</strong> hoặc tạo ngay ở khung trên!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {schedulesList.map((sch) => {
                  const freqLabel =
                    sch.frequency === 'daily'
                      ? 'Hằng ngày'
                      : sch.frequency === 'weekdays'
                        ? 'Thứ 2 - Thứ 6'
                        : sch.frequency === 'once'
                          ? `1 lần (${sch.run_date || '--'})`
                          : `Thứ: ${(sch.days_of_week || '').split(',').filter(Boolean).map((d) => ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'][Number(d)] || d).join(', ')}`;
                  const isRunningThis = runningSchedId === sch.id;
                  const isEditingThis = editingSchedId === sch.id;
                  const openEditForm = () => {
                    setEditingSchedId(sch.id);
                    setEditSchedForm({
                      name: sch.name || '',
                      schedule_time: sch.schedule_time || '08:30',
                      frequency: sch.frequency || 'daily',
                      days_of_week: (sch.days_of_week || '0,1,2,3,4').split(',').filter(Boolean),
                      run_date: sch.run_date || new Date().toISOString().slice(0, 10),
                      use_gemini: Boolean(sch.use_gemini),
                      image_mode: sch.image_mode || 'merged',
                      exclude_tu_choi: Boolean(sch.exclude_tu_choi),
                      target_type: sch.target_type || 'group',
                      netchat_group_id: sch.netchat_group_id ? String(sch.netchat_group_id) : '',
                      dm_username: sch.dm_username || '',
                    });
                  };
                  return (
                    <div
                      key={sch.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: isEditingThis
                          ? '1.5px solid var(--brand-primary)'
                          : sch.is_active
                            ? '1.5px solid rgba(2, 132, 199, 0.35)'
                            : '1px solid var(--border-color)',
                        background: sch.is_active ? 'var(--bg-secondary)' : 'var(--bg-tertiary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 800, fontSize: '0.94rem', color: 'var(--brand-primary)', fontFamily: 'var(--font-mono)' }}>
                              {sch.schedule_time}
                            </span>
                            <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{sch.name}</span>
                            <span className={`badge ${sch.is_active ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: '0.7rem' }}>
                              {sch.is_active ? 'Đang bật' : 'Tạm dừng'}
                            </span>
                            <span className="badge badge-info" style={{ fontSize: '0.7rem' }}>
                              {freqLabel}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                            <span>Bảng: <strong>{sch.report_title_hint || sch.scope}</strong></span>
                            <span>Nhận: <strong>{sch.channel_name || sch.channel_id || sch.dm_username}</strong></span>
                            <span>{sch.use_gemini ? '✨ Gemini AI' : '📄 Mẫu chuẩn'} • Ảnh: {sch.image_mode}</span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => (isEditingThis ? setEditingSchedId(null) : openEditForm())}
                            style={{
                              padding: '5px 10px',
                              fontSize: '0.76rem',
                              gap: '4px',
                              borderColor: isEditingThis ? 'var(--brand-primary)' : undefined,
                              color: isEditingThis ? 'var(--brand-primary)' : undefined,
                            }}
                          >
                            <Pencil size={13} />
                            {isEditingThis ? 'Đóng sửa' : 'Sửa giờ / lịch'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => toggleScheduleMutation.mutate({ id: sch.id, is_active: !sch.is_active })}
                            style={{ padding: '5px 10px', fontSize: '0.76rem', gap: '4px' }}
                          >
                            {sch.is_active ? <Pause size={13} /> : <Play size={13} />}
                            {sch.is_active ? 'Tạm dừng' : 'Bật lại'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={isRunningThis}
                            onClick={() => runNowScheduleMutation.mutate(sch.id)}
                            style={{ padding: '5px 11px', fontSize: '0.76rem', gap: '4px' }}
                          >
                            <Play size={13} />
                            {isRunningThis ? 'Đang chạy...' : 'Chạy Thử Ngay'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => {
                              if (window.confirm(`Xóa lịch hẹn "${sch.name}"?`)) {
                                deleteScheduleMutation.mutate(sch.id);
                              }
                            }}
                            style={{ padding: '5px 9px', fontSize: '0.76rem', color: 'var(--danger)' }}
                            title="Xóa lịch hẹn"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div
                          style={{
                            padding: '10px 12px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-tertiary)',
                            border: '1px solid var(--brand-primary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                          }}
                        >
                          <div className="auto-group-form">
                            <div>
                              <span className="auto-sublabel">Giờ gửi (VN) *</span>
                              <input
                                type="time"
                                className="select-filter auto-input"
                                value={editSchedForm.schedule_time || '08:30'}
                                onChange={(e) => setEditSchedForm((f) => ({ ...f, schedule_time: e.target.value }))}
                                style={{ fontWeight: 700 }}
                              />
                            </div>
                            <div>
                              <span className="auto-sublabel">Tần suất</span>
                              <select
                                className="select-filter auto-input"
                                value={editSchedForm.frequency || 'daily'}
                                onChange={(e) => setEditSchedForm((f) => ({ ...f, frequency: e.target.value }))}
                              >
                                <option value="daily">Hằng ngày</option>
                                <option value="weekdays">Thứ 2 - Thứ 6</option>
                                <option value="custom_days">Chọn thứ trong tuần</option>
                                <option value="once">1 lần duy nhất</option>
                              </select>
                            </div>
                            <div>
                              <span className="auto-sublabel">Nhận tin NetChat</span>
                              <select
                                className="select-filter auto-input"
                                value={editSchedForm.target_type === 'dm' ? '__dm__' : (editSchedForm.netchat_group_id || '')}
                                onChange={(e) => {
                                  if (e.target.value === '__dm__') {
                                    setEditSchedForm((f) => ({ ...f, target_type: 'dm' }));
                                  } else {
                                    setEditSchedForm((f) => ({ ...f, target_type: 'group', netchat_group_id: e.target.value }));
                                  }
                                }}
                              >
                                <option value="">-- Chọn nhóm --</option>
                                {(groupsData || [])
                                  .filter((g) => g.is_active)
                                  .map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.name}
                                    </option>
                                  ))}
                                <option value="__dm__">Gửi DM theo username...</option>
                              </select>
                            </div>
                            <div>
                              <span className="auto-sublabel">
                                {editSchedForm.target_type === 'dm' ? 'Username DM *' : 'Tên lịch hẹn'}
                              </span>
                              {editSchedForm.target_type === 'dm' ? (
                                <input
                                  type="text"
                                  className="select-filter auto-input"
                                  value={editSchedForm.dm_username || ''}
                                  onChange={(e) => setEditSchedForm((f) => ({ ...f, dm_username: e.target.value }))}
                                />
                              ) : (
                                <input
                                  type="text"
                                  className="select-filter auto-input"
                                  value={editSchedForm.name || ''}
                                  onChange={(e) => setEditSchedForm((f) => ({ ...f, name: e.target.value }))}
                                />
                              )}
                            </div>
                            <div>
                              <span className="auto-sublabel">Chế độ ảnh</span>
                              <select
                                className="select-filter auto-input"
                                value={editSchedForm.image_mode || 'merged'}
                                onChange={(e) => setEditSchedForm((f) => ({ ...f, image_mode: e.target.value }))}
                              >
                                {IMAGE_MODE_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                              <label className="auto-checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={Boolean(editSchedForm.use_gemini)}
                                  onChange={(e) => setEditSchedForm((f) => ({ ...f, use_gemini: e.target.checked }))}
                                  style={{ accentColor: 'var(--brand-primary)' }}
                                />
                                <span>Dùng Gemini AI</span>
                              </label>
                              <label className="auto-checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={Boolean(editSchedForm.exclude_tu_choi)}
                                  onChange={(e) => setEditSchedForm((f) => ({ ...f, exclude_tu_choi: e.target.checked }))}
                                  style={{ accentColor: '#e11d48' }}
                                />
                                <span>Ẩn WO từ chối</span>
                              </label>

                              {editSchedForm.frequency === 'once' && (
                                <input
                                  type="date"
                                  className="select-filter auto-input"
                                  value={editSchedForm.run_date || ''}
                                  onChange={(e) => setEditSchedForm((f) => ({ ...f, run_date: e.target.value }))}
                                  style={{ width: 'auto' }}
                                />
                              )}

                              {editSchedForm.frequency === 'custom_days' && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                  {[
                                    { v: '0', l: 'T2' },
                                    { v: '1', l: 'T3' },
                                    { v: '2', l: 'T4' },
                                    { v: '3', l: 'T5' },
                                    { v: '4', l: 'T6' },
                                    { v: '5', l: 'T7' },
                                    { v: '6', l: 'CN' },
                                  ].map((d) => {
                                    const arr = editSchedForm.days_of_week || [];
                                    const on = arr.includes(d.v);
                                    return (
                                      <button
                                        key={d.v}
                                        type="button"
                                        onClick={() =>
                                          setEditSchedForm((f) => {
                                            const cur = f.days_of_week || [];
                                            return {
                                              ...f,
                                              days_of_week: cur.includes(d.v) ? cur.filter((x) => x !== d.v) : [...cur, d.v].sort(),
                                            };
                                          })
                                        }
                                        style={{
                                          padding: '3px 8px',
                                          borderRadius: '10px',
                                          fontSize: '0.73rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                          border: on ? '1px solid var(--brand-primary)' : '1px solid var(--border-color)',
                                          background: on ? 'var(--brand-primary)' : 'var(--bg-secondary)',
                                          color: on ? '#fff' : 'var(--text-secondary)',
                                        }}
                                      >
                                        {d.l}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                type="button"
                                className="btn btn-outline"
                                onClick={() => setEditingSchedId(null)}
                                style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                              >
                                Hủy
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={updateScheduleMutation.isPending}
                                onClick={() => {
                                  updateScheduleMutation.mutate({
                                    id: sch.id,
                                    payload: {
                                      name: (editSchedForm.name || '').trim() || sch.name,
                                      schedule_time: editSchedForm.schedule_time,
                                      frequency: editSchedForm.frequency,
                                      days_of_week:
                                        editSchedForm.frequency === 'custom_days'
                                          ? (editSchedForm.days_of_week || []).join(',')
                                          : undefined,
                                      run_date: editSchedForm.frequency === 'once' ? editSchedForm.run_date : undefined,
                                      use_gemini: Boolean(editSchedForm.use_gemini),
                                      image_mode: editSchedForm.image_mode,
                                      exclude_tu_choi: Boolean(editSchedForm.exclude_tu_choi),
                                      target_type: editSchedForm.target_type,
                                      netchat_group_id:
                                        editSchedForm.target_type === 'group' && editSchedForm.netchat_group_id
                                          ? Number(editSchedForm.netchat_group_id)
                                          : null,
                                      dm_username: editSchedForm.target_type === 'dm' ? editSchedForm.dm_username : null,
                                    },
                                  });
                                }}
                                style={{ padding: '6px 14px', fontSize: '0.78rem', fontWeight: 700 }}
                              >
                                {updateScheduleMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.74rem', color: 'var(--text-muted)', borderTop: '1px dashed var(--border-color)', paddingTop: '6px' }}>
                        <span>
                          Lần chạy tới: <strong style={{ color: 'var(--brand-primary)' }}>{sch.next_run_display}</strong>
                        </span>
                        <span>
                          {sch.last_run_at ? (
                            <>
                              Chạy gần nhất: <strong>{sch.last_run_at}</strong> —{' '}
                              <span style={{ color: sch.last_status === 'SENT' ? 'var(--success-dark)' : 'var(--danger-dark)', fontWeight: 700 }}>
                                {sch.last_status === 'SENT' ? 'Đã gửi thành công' : sch.last_status || '--'}
                              </span>
                            </>
                          ) : (
                            'Chưa chạy lần nào'
                          )}
                        </span>
                      </div>
                      {sch.last_error && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--danger-dark)', fontWeight: 600 }}>
                          Lỗi gần nhất: {sch.last_error}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: SETTINGS (GEMINI, NETCHAT, GROUPS, CLUSTER LEADERS) ================= */}
      {activeTab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Row 1: Gemini AI + NetChat Bot Token */}
          <div className="auto-settings-grid">
            {/* Gemini Card */}
            <div className="table-card auto-panel-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sparkles size={18} style={{ color: 'var(--brand-primary)' }} />
                  <span>Cấu Hình Gemini AI</span>
                </h3>
                <span className={`badge ${settingsData?.has_gemini_api_key ? 'badge-success' : 'badge-warning'}`} style={{ fontSize: '0.72rem' }}>
                  {settingsData?.has_gemini_api_key ? `Đã lưu (${settingsData.gemini_api_key_masked})` : 'Chưa có Key'}
                </span>
              </div>

              <div>
                <label className="auto-label">GOOGLE GEMINI API KEY</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showGeminiKey ? 'text' : 'password'}
                    className="select-filter auto-input"
                    placeholder={settingsData?.has_gemini_api_key ? 'Nhập key mới để thay thế...' : 'Dán Gemini API Key (AIza...) vào đây'}
                    value={geminiApiKeyInput}
                    onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                    style={{ paddingRight: '34px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowGeminiKey((p) => !p)}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                  >
                    {showGeminiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="auto-label">MODEL GEMINI (KHUYÊN DÙNG BẢN LITE)</label>
                <select
                  className="select-filter auto-input"
                  value={GEMINI_MODEL_OPTIONS.some((m) => m.value === geminiModelInput) ? geminiModelInput : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setGeminiModelInput(e.target.value);
                  }}
                  style={{ fontWeight: 600 }}
                >
                  {GEMINI_MODEL_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                  <option value="custom">Tùy chỉnh tên model khác...</option>
                </select>
                <input
                  type="text"
                  className="select-filter auto-input"
                  value={geminiModelInput}
                  onChange={(e) => setGeminiModelInput(e.target.value)}
                  placeholder="Tên model Gemini..."
                  style={{ marginTop: '6px', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                  <label className="auto-label" style={{ margin: 0 }}>PROMPT MẪU CHO GEMINI</label>
                  <button
                    type="button"
                    onClick={() => saveSettingsMutation.mutate({ prompt_template: '' })}
                    disabled={saveSettingsMutation.isPending}
                    style={{ background: 'none', border: 'none', color: 'var(--brand-primary)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                  >
                    Khôi phục mặc định
                  </button>
                </div>
                <textarea
                  rows={5}
                  className="select-filter auto-input"
                  value={promptTemplateInput}
                  onChange={(e) => setPromptTemplateInput(e.target.value)}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn btn-primary auto-full-btn"
                  onClick={() =>
                    saveSettingsMutation.mutate({
                      gemini_api_key: geminiApiKeyInput || undefined,
                      gemini_model: geminiModelInput,
                      prompt_template: promptTemplateInput,
                    })
                  }
                  disabled={saveSettingsMutation.isPending}
                  style={{ padding: '9px 18px', fontSize: '0.82rem', fontWeight: 700, gap: '6px', justifyContent: 'center' }}
                >
                  <Key size={14} /> Lưu Cấu Hình Gemini
                </button>
              </div>
            </div>

            {/* NetChat Bot Card */}
            <div className="table-card auto-panel-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Bot size={18} style={{ color: '#059669' }} />
                  <span>Kết Nối NetChat Bot (Mattermost v4)</span>
                </h3>
                <span className={`badge ${settingsData?.has_netchat_bot_token ? 'badge-success' : 'badge-warning'}`} style={{ fontSize: '0.72rem' }}>
                  {settingsData?.has_netchat_bot_token ? `Đã lưu (${settingsData.netchat_bot_token_masked})` : 'Chưa có Token'}
                </span>
              </div>

              <div>
                <label className="auto-label">REST API BASE URL (QUA BMS)</label>
                <input
                  type="text"
                  className="select-filter auto-input"
                  value={netchatBaseUrlInput}
                  onChange={(e) => setNetchatBaseUrlInput(e.target.value)}
                  placeholder="https://bot-netchat.viettel.vn"
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
              </div>

              <div>
                <label className="auto-label">BOT_TOKEN (BEARER TOKEN)</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNetchatToken ? 'text' : 'password'}
                    className="select-filter auto-input"
                    placeholder={settingsData?.has_netchat_bot_token ? 'Nhập token mới để thay thế...' : 'Dán BOT_TOKEN từ BMS NetChat'}
                    value={netchatTokenInput}
                    onChange={(e) => setNetchatTokenInput(e.target.value)}
                    style={{ paddingRight: '34px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNetchatToken((p) => !p)}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                  >
                    {showNetchatToken ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="auto-label">BOT_USER_ID (TỰ ĐỘNG LẤY KHI KIỂM TRA)</label>
                <input
                  type="text"
                  className="select-filter auto-input"
                  value={netchatBotUserIdInput}
                  onChange={(e) => setNetchatBotUserIdInput(e.target.value)}
                  placeholder="Tự động điền khi bấm Kiểm tra kết nối..."
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 10px', background: 'var(--bg-tertiary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <label className="auto-checkbox-row">
                  <input
                    type="checkbox"
                    checked={!netchatSslVerify}
                    onChange={(e) => setNetchatSslVerify(!e.target.checked)}
                    style={{ accentColor: '#059669' }}
                  />
                  <span>Bỏ qua lỗi SSL nội bộ (Khuyên bật cho Viettel BMS)</span>
                </label>
                <label className="auto-checkbox-row">
                  <input
                    type="checkbox"
                    checked={netchatIgnoreProxy}
                    onChange={(e) => setNetchatIgnoreProxy(e.target.checked)}
                    style={{ accentColor: '#059669' }}
                  />
                  <span>Bỏ qua Proxy hệ thống (Ignore system proxy)</span>
                </label>
              </div>

              {botTestResult && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: '6px',
                    fontSize: '0.79rem',
                    fontWeight: 600,
                    wordBreak: 'break-word',
                    background: botTestResult.ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                    color: botTestResult.ok ? 'var(--success-dark)' : 'var(--danger-dark)',
                  }}
                >
                  {botTestResult.ok
                    ? `Kết nối thành công! Bot: @${botTestResult.data.username} (ID: ${botTestResult.data.bot_id})`
                    : `Lỗi kết nối: ${botTestResult.error}`}
                </div>
              )}

              <div className="auto-btn-pair" style={{ marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => testBotMutation.mutate()}
                  disabled={testBotMutation.isPending}
                  style={{ padding: '9px 14px', fontSize: '0.82rem', fontWeight: 700, justifyContent: 'center' }}
                >
                  {testBotMutation.isPending ? 'Đang kiểm tra...' : 'Kiểm Tra Kết Nối'}
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    saveSettingsMutation.mutate({
                      netchat_base_url: netchatBaseUrlInput,
                      netchat_bot_token: netchatTokenInput || undefined,
                      netchat_bot_user_id: netchatBotUserIdInput,
                      netchat_ssl_verify: netchatSslVerify,
                      netchat_ignore_proxy: netchatIgnoreProxy,
                    })
                  }
                  disabled={saveSettingsMutation.isPending}
                  style={{ padding: '9px 18px', fontSize: '0.82rem', fontWeight: 700, justifyContent: 'center' }}
                >
                  Lưu Cấu Hình NetChat
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Manage NetChat Groups */}
          <div className="table-card auto-panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MessageSquare size={18} style={{ color: 'var(--brand-primary)' }} />
                  <span>Thiết Lập Nhóm Gửi NetChat</span>
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                  Thêm Channel ID thủ công hoặc tải danh sách kênh của Bot.
                </p>
              </div>

              <button
                type="button"
                className="btn btn-outline auto-full-btn-sm"
                onClick={() => loadChannelsMutation.mutate()}
                disabled={loadChannelsMutation.isPending}
                style={{ padding: '7px 14px', fontSize: '0.8rem', fontWeight: 700, gap: '6px', justifyContent: 'center' }}
              >
                <RefreshCw size={14} className={loadChannelsMutation.isPending ? 'spin' : ''} />
                Tải Kênh Của Bot
              </button>
            </div>

            {botChannels.length > 0 && (
              <div style={{ padding: '10px 12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.77rem', fontWeight: 800, color: 'var(--brand-primary)', marginBottom: '8px' }}>
                  Kênh tìm thấy ({botChannels.length}) — bấm để điền nhanh:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                  {botChannels.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setNewGroupName(ch.display_name || ch.name || ch.id);
                        setNewGroupChannelId(ch.id);
                      }}
                      style={{ padding: '4px 10px', fontSize: '0.75rem', background: 'var(--bg-secondary)' }}
                    >
                      + {ch.display_name || ch.name} ({ch.type})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Add Group Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newGroupName.trim() || !newGroupChannelId.trim()) return;
                createGroupMutation.mutate({
                  name: newGroupName.trim(),
                  channel_id: newGroupChannelId.trim(),
                  default_scope: newGroupScope,
                  description: newGroupDesc.trim(),
                });
              }}
              className="auto-group-form"
            >
              <div>
                <span className="auto-sublabel">Tên nhóm hiển thị *</span>
                <input
                  type="text"
                  required
                  className="select-filter auto-input"
                  placeholder="VD: Nhóm Cơ Điện"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                />
              </div>
              <div>
                <span className="auto-sublabel">Channel ID NetChat *</span>
                <input
                  type="text"
                  required
                  className="select-filter auto-input"
                  placeholder="26 ký tự channel_id..."
                  value={newGroupChannelId}
                  onChange={(e) => setNewGroupChannelId(e.target.value)}
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
              </div>
              <div>
                <span className="auto-sublabel">Phạm vi mặc định</span>
                <select
                  className="select-filter auto-input"
                  value={newGroupScope}
                  onChange={(e) => setNewGroupScope(e.target.value)}
                >
                  <option value="all">Tất cả</option>
                  <option value="all_wo_hth">ALL-WO-HTH</option>
                  <option value="codien">Cơ Điện</option>
                  <option value="nhatram">Nhà Trạm</option>
                </select>
              </div>
              <div>
                <span className="auto-sublabel">Ghi chú</span>
                <input
                  type="text"
                  className="select-filter auto-input"
                  placeholder="Mô tả..."
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary auto-full-btn-sm"
                disabled={createGroupMutation.isPending}
                style={{ padding: '8px 16px', fontSize: '0.82rem', fontWeight: 700, gap: '5px', justifyContent: 'center' }}
              >
                <Plus size={15} /> Thêm Nhóm
              </button>
            </form>

            {/* Desktop table + Mobile card list for Groups */}
            <div className="auto-desktop-only" style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }}>
              <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ width: '45px', textAlign: 'center' }}>#</th>
                    <th style={{ textAlign: 'left' }}>Tên Nhóm</th>
                    <th style={{ textAlign: 'left' }}>Channel ID</th>
                    <th style={{ width: '130px', textAlign: 'center' }}>Phạm Vi</th>
                    <th style={{ textAlign: 'left' }}>Ghi Chú</th>
                    <th style={{ width: '70px', textAlign: 'center' }}>Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {!groupsData || groupsData.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>
                        Chưa có nhóm NetChat nào được lưu.
                      </td>
                    </tr>
                  ) : (
                    groupsData.map((g, i) => (
                      <tr key={g.id} className="excel-row">
                        <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{i + 1}</td>
                        <td style={{ fontWeight: 700 }}>{g.name}</td>
                        <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--brand-primary)' }}>{g.channel_id}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>{g.default_scope}</span>
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{g.description || '--'}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => {
                              if (window.confirm(`Xóa nhóm "${g.name}"?`)) deleteGroupMutation.mutate(g.id);
                            }}
                            style={{ padding: '4px 8px', color: 'var(--danger-dark)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="auto-mobile-only">
              {!groupsData || groupsData.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                  Chưa có nhóm NetChat nào được lưu.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {groupsData.map((g) => (
                    <div
                      key={g.id}
                      style={{
                        padding: '10px 12px',
                        background: 'var(--bg-tertiary)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.86rem' }}>{g.name}</strong>
                          <span className="badge badge-info" style={{ fontSize: '0.68rem' }}>{g.default_scope}</span>
                        </div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: 'var(--brand-primary)', wordBreak: 'break-all', marginTop: '2px' }}>
                          {g.channel_id}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                          if (window.confirm(`Xóa nhóm "${g.name}"?`)) deleteGroupMutation.mutate(g.id);
                        }}
                        style={{ padding: '6px 8px', color: 'var(--danger-dark)', flexShrink: 0 }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Cluster Leaders Mapping + NetChat User Search */}
          <div className="table-card auto-panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Users size={18} style={{ color: 'var(--brand-primary)' }} />
                  <span>Username Cụm Trưởng ("a @username")</span>
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                  Gắn username NetChat cho từng cụm (STI → lamnt16, CXN → trunghh, CLC → tuanpb3...).
                </p>
              </div>

              <button
                type="button"
                className="btn btn-primary auto-full-btn-sm"
                onClick={() => saveSettingsMutation.mutate({ cluster_leaders: clusterLeadersInput })}
                disabled={saveSettingsMutation.isPending}
                style={{ padding: '8px 18px', fontSize: '0.82rem', fontWeight: 700, justifyContent: 'center' }}
              >
                Lưu Danh Sách Cụm Trưởng
              </button>
            </div>

            <div className="auto-clusters-grid">
              {Object.entries(clusterLeadersInput).map(([code, uname]) => (
                <div
                  key={code}
                  style={{
                    padding: '9px 10px',
                    background: 'var(--bg-tertiary)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--brand-primary)' }}>{code}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...clusterLeadersInput };
                        delete copy[code];
                        setClusterLeadersInput(copy);
                      }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0 4px' }}
                      title="Xóa mã cụm này"
                    >
                      ×
                    </button>
                  </div>
                  <input
                    type="text"
                    className="select-filter auto-input"
                    placeholder="username"
                    value={uname || ''}
                    onChange={(e) =>
                      setClusterLeadersInput({
                        ...clusterLeadersInput,
                        [code]: e.target.value.replace(/^@/, ''),
                      })
                    }
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
                  />
                </div>
              ))}
            </div>

            {/* Add new cluster mapping */}
            <div className="auto-add-cluster-row">
              <input
                type="text"
                className="select-filter auto-input"
                placeholder="Mã cụm mới (VD: NOC, 003_THA)..."
                value={newClusterCode}
                onChange={(e) => setNewClusterCode(e.target.value)}
              />
              <input
                type="text"
                className="select-filter auto-input"
                placeholder="Username cụm trưởng..."
                value={newClusterLeader}
                onChange={(e) => setNewClusterLeader(e.target.value)}
                style={{ fontFamily: 'var(--font-mono)' }}
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  if (!newClusterCode.trim()) return;
                  setClusterLeadersInput({
                    ...clusterLeadersInput,
                    [newClusterCode.trim()]: newClusterLeader.trim().replace(/^@/, ''),
                  });
                  setNewClusterCode('');
                  setNewClusterLeader('');
                }}
                style={{ padding: '8px 14px', fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap' }}
              >
                + Thêm Cụm
              </button>
            </div>

            {/* Search NetChat users utility */}
            <div style={{ padding: '12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-color)' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '8px', color: 'var(--text-secondary)' }}>
                Tra cứu Username trên NetChat:
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="select-filter auto-input"
                  placeholder="Nhập tên hoặc username..."
                  value={userSearchTerm}
                  onChange={(e) => setUserSearchTerm(e.target.value)}
                  style={{ flex: 1, minWidth: '180px' }}
                />
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => searchUsersMutation.mutate(userSearchTerm)}
                  disabled={searchUsersMutation.isPending || !userSearchTerm.trim()}
                  style={{ padding: '7px 14px', fontSize: '0.8rem', fontWeight: 700, gap: '5px' }}
                >
                  <Search size={13} /> Tìm User
                </button>
              </div>
              {userSearchResults.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                  {userSearchResults.map((u) => (
                    <span key={u.id} className="badge badge-neutral" style={{ padding: '3px 8px', fontSize: '0.76rem' }}>
                      <strong>@{u.username}</strong> — {u.full_name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 4: Special NetChat Username Aliases */}
          <div className="table-card auto-panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Users size={18} style={{ color: 'var(--brand-primary)' }} />
                  <span>Quy Đổi Username Đặc Biệt (@Mã NV → @NetChat)</span>
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                  Tự động đổi các mã trong dữ liệu sang đúng username NetChat khi gửi báo cáo (VD: @d00202612 → @ngannq1, @d00170598 → @congnv23).
                </p>
              </div>

              <button
                type="button"
                className="btn btn-primary auto-full-btn-sm"
                onClick={() => saveSettingsMutation.mutate({ username_aliases: usernameAliasesInput })}
                disabled={saveSettingsMutation.isPending}
                style={{ padding: '8px 18px', fontSize: '0.82rem', fontWeight: 700, justifyContent: 'center' }}
              >
                Lưu Quy Đổi Username
              </button>
            </div>

            <div className="auto-clusters-grid">
              {Object.entries(usernameAliasesInput).map(([src, tgt]) => (
                <div
                  key={src}
                  style={{
                    padding: '9px 10px',
                    background: 'var(--bg-tertiary)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--brand-primary)', fontFamily: 'var(--font-mono)' }}>@{src}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...usernameAliasesInput };
                        delete copy[src];
                        setUsernameAliasesInput(copy);
                      }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.8rem', padding: '0 4px' }}
                      title="Xóa quy đổi này"
                    >
                      ×
                    </button>
                  </div>
                  <input
                    type="text"
                    className="select-filter auto-input"
                    placeholder="username NetChat"
                    value={tgt || ''}
                    onChange={(e) =>
                      setUsernameAliasesInput({
                        ...usernameAliasesInput,
                        [src]: e.target.value.replace(/^@/, ''),
                      })
                    }
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
                  />
                </div>
              ))}
            </div>

            <div className="auto-add-cluster-row">
              <input
                type="text"
                className="select-filter auto-input"
                placeholder="Mã gốc trong file (VD: d00202612)..."
                value={newAliasSource}
                onChange={(e) => setNewAliasSource(e.target.value)}
                style={{ fontFamily: 'var(--font-mono)' }}
              />
              <input
                type="text"
                className="select-filter auto-input"
                placeholder="Username NetChat (VD: ngannq1)..."
                value={newAliasTarget}
                onChange={(e) => setNewAliasTarget(e.target.value)}
                style={{ fontFamily: 'var(--font-mono)' }}
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const cleanSrc = newAliasSource.trim().replace(/^@/, '').toLowerCase();
                  if (!cleanSrc) return;
                  setUsernameAliasesInput({
                    ...usernameAliasesInput,
                    [cleanSrc]: newAliasTarget.trim().replace(/^@/, ''),
                  });
                  setNewAliasSource('');
                  setNewAliasTarget('');
                }}
                style={{ padding: '8px 14px', fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap' }}
              >
                + Thêm Quy Đổi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: HISTORY LOGS (COMPACT SENT LOGS + SCHEDULE HISTORY) ================= */}
      {activeTab === 'logs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Sub-filter bar */}
          <div className="table-card" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: 'Tất cả lịch sử' },
                { id: 'sent', label: `Tin đã gửi (${logsData?.length || 0})` },
                { id: 'schedule', label: `Thao tác lịch hẹn (${scheduleHistoryData?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setHistorySectionFilter(t.id)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '16px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: historySectionFilter === t.id ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-color)',
                    background: historySectionFilter === t.id ? 'var(--brand-primary)' : 'var(--bg-tertiary)',
                    color: historySectionFilter === t.id ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                refetchLogs();
                refetchScheduleHistory();
              }}
              style={{ padding: '5px 11px', fontSize: '0.78rem', gap: '5px' }}
            >
              <RefreshCw size={13} /> Làm mới
            </button>
          </div>

          {/* 1. Compact Sent Reports Log */}
          {(historySectionFilter === 'all' || historySectionFilter === 'sent') && (
            <div className="table-card auto-panel-card" style={{ gap: '10px' }}>
              <h3 style={{ fontSize: '0.94rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '7px' }}>
                <History size={16} style={{ color: 'var(--brand-primary)' }} />
                <span>Lịch Sử Tin Đã Gửi</span>
              </h3>

              <div className="auto-desktop-only" style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }}>
                <table className="excel-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '132px', textAlign: 'left' }}>Thời Gian</th>
                      <th style={{ minWidth: '170px', textAlign: 'left' }}>Bảng Báo Cáo</th>
                      <th style={{ width: '150px', textAlign: 'left' }}>Nhóm Nhận</th>
                      <th style={{ width: '56px', textAlign: 'center' }}>Ảnh</th>
                      <th style={{ width: '78px', textAlign: 'center' }}>Trạng Thái</th>
                      <th style={{ minWidth: '240px', textAlign: 'left' }}>Nội Dung (Gọn)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!logsData || logsData.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '18px', color: 'var(--text-muted)' }}>
                          Chưa có lịch sử gửi báo cáo nào.
                        </td>
                      </tr>
                    ) : (
                      logsData.map((l) => {
                        const isExpanded = Boolean(expandedLogIds[l.id]);
                        const singleLine = String(l.message_text || '').replace(/\s+/g, ' ').trim();
                        return (
                          <tr key={l.id} className="excel-row">
                            <td style={{ fontSize: '0.74rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', padding: '6px 8px' }}>
                              {l.created_at ? new Date(l.created_at + 'Z').toLocaleString('vi-VN') : '--'}
                            </td>
                            <td style={{ fontWeight: 700, fontSize: '0.79rem', padding: '6px 8px' }}>{l.report_name}</td>
                            <td style={{ fontSize: '0.76rem', padding: '6px 8px' }}>{l.channel_name || l.channel_id}</td>
                            <td style={{ textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.76rem', padding: '6px 8px' }}>{l.image_count}</td>
                            <td style={{ textAlign: 'center', padding: '6px 8px' }}>
                              <span className={`badge ${l.status === 'SENT' ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                                {l.status === 'SENT' ? 'Đã gửi' : 'Lỗi'}
                              </span>
                            </td>
                            <td style={{ fontSize: '0.76rem', padding: '6px 8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                <span
                                  style={{
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    maxWidth: '340px',
                                    color: 'var(--text-secondary)',
                                    fontFamily: 'var(--font-mono)',
                                  }}
                                  title={singleLine}
                                >
                                  {singleLine}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setExpandedLogIds((prev) => ({ ...prev, [l.id]: !prev[l.id] }))}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    color: 'var(--brand-primary)',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    flexShrink: 0,
                                    padding: 0,
                                  }}
                                >
                                  {isExpanded ? <><ChevronUp size={12} /> Ẩn</> : <><ChevronDown size={12} /> Xem</>}
                                </button>
                              </div>
                              {isExpanded && (
                                <pre style={{ margin: '6px 0 0 0', whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: '0.74rem', background: 'var(--bg-tertiary)', padding: '6px 8px', borderRadius: '4px', maxHeight: '180px', overflowY: 'auto' }}>
                                  {l.message_text}
                                </pre>
                              )}
                              {l.error_detail && (
                                <div style={{ color: 'var(--danger-dark)', marginTop: '3px', fontWeight: 600, fontSize: '0.72rem' }}>
                                  Lỗi: {l.error_detail}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Compact Mobile Logs */}
              <div className="auto-mobile-only">
                {!logsData || logsData.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                    Chưa có lịch sử gửi báo cáo nào.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {logsData.map((l) => {
                      const isExpanded = Boolean(expandedLogIds[l.id]);
                      return (
                        <div
                          key={l.id}
                          style={{
                            padding: '8px 10px',
                            background: 'var(--bg-tertiary)',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-color)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '4px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                              {l.created_at ? new Date(l.created_at + 'Z').toLocaleString('vi-VN') : '--'}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span className={`badge ${l.status === 'SENT' ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.67rem', padding: '1px 6px' }}>
                                {l.status === 'SENT' ? 'Đã gửi' : 'Lỗi'} • {l.image_count} ảnh
                              </span>
                              <button
                                type="button"
                                onClick={() => setExpandedLogIds((prev) => ({ ...prev, [l.id]: !prev[l.id] }))}
                                style={{ background: 'none', border: 'none', color: 'var(--brand-primary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                              >
                                {isExpanded ? 'Ẩn' : 'Xem'}
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: '0.78rem' }}>
                            <strong>{l.report_name}</strong> → <span style={{ color: 'var(--text-secondary)' }}>{l.channel_name || l.channel_id}</span>
                          </div>
                          {isExpanded && (
                            <pre style={{ margin: '2px 0 0 0', whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: '0.73rem', background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px', maxHeight: '150px', overflowY: 'auto' }}>
                              {l.message_text}
                            </pre>
                          )}
                          {l.error_detail && (
                            <div style={{ color: 'var(--danger-dark)', fontSize: '0.72rem', fontWeight: 600 }}>
                              Lỗi: {l.error_detail}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. Compact Schedule Lifecycle & Run History (with Restore for Deleted Schedules!) */}
          {(historySectionFilter === 'all' || historySectionFilter === 'schedule') && (
            <div className="table-card auto-panel-card" style={{ gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '0.94rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Clock size={16} style={{ color: 'var(--brand-primary)' }} />
                  <span>Lịch Sử Hẹn Giờ (Tạo / Sửa / Tạm dừng / Bật lại / Chạy / Đã Xóa)</span>
                </h3>
                <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                  Lưu lại toàn bộ thay đổi và các lịch đã xóa — bấm "Khôi Phục" để lấy lại lịch xóa nhầm.
                </p>
              </div>

              {!scheduleHistoryData || scheduleHistoryData.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.82rem', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)' }}>
                  Chưa có nhật ký lịch hẹn nào.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {scheduleHistoryData.map((h) => {
                    const actionMeta = {
                      CREATED: { label: 'Tạo mới', cls: 'badge-info' },
                      UPDATED: { label: 'Sửa lịch', cls: 'badge-info' },
                      PAUSED: { label: 'Tạm dừng', cls: 'badge-warning' },
                      RESUMED: { label: 'Bật lại', cls: 'badge-success' },
                      DELETED: { label: 'Đã xóa', cls: 'badge-danger' },
                      RESTORED: { label: 'Khôi phục', cls: 'badge-success' },
                      RUN_AUTO: { label: 'Chạy tự động', cls: h.status === 'SENT' ? 'badge-success' : 'badge-danger' },
                      RUN_MANUAL: { label: 'Chạy thử', cls: h.status === 'SENT' ? 'badge-success' : 'badge-danger' },
                    }[h.action] || { label: h.action, cls: 'badge-neutral' };

                    return (
                      <div
                        key={h.id}
                        style={{
                          padding: '7px 10px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-color)',
                          background: h.action === 'DELETED' ? 'rgba(239, 68, 68, 0.04)' : 'var(--bg-tertiary)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 260px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className={`badge ${actionMeta.cls}`} style={{ fontSize: '0.67rem', padding: '1px 6px' }}>
                              {actionMeta.label}
                            </span>
                            <strong style={{ fontSize: '0.8rem' }}>{h.schedule_name}</strong>
                            {h.schedule_time && (
                              <span style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--brand-primary)', fontWeight: 700 }}>
                                {h.schedule_time}
                              </span>
                            )}
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                              {h.created_at || '--'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                            {h.report_name ? <>Bảng: <strong>{h.report_name}</strong> • </> : null}
                            {h.channel_name ? <>Nhận: <strong>{h.channel_name}</strong> • </> : null}
                            <span>{h.detail}</span>
                          </div>
                        </div>

                        {h.can_restore && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={restoreScheduleMutation.isPending}
                            onClick={() => restoreScheduleMutation.mutate(h.id)}
                            style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, gap: '4px', background: 'var(--bg-secondary)' }}
                          >
                            <RefreshCw size={12} /> Khôi Phục
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <style>{`
        .autodidong-wrapper {
          max-width: 1380px;
          margin: 0 auto;
          padding: 10px 14px 48px;
          box-sizing: border-box;
          width: 100%;
        }

        .auto-top-bar {
          padding: 16px 20px;
          margin-bottom: 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          background: var(--bg-secondary);
        }

        .auto-page-title {
          font-size: 1.2rem;
          font-weight: 800;
          margin: 0;
          display: flex;
          align-items: center;
          gap: 8px;
          color: var(--text-primary);
        }

        .auto-page-desc {
          font-size: 0.8rem;
          color: var(--text-muted);
          margin: 3px 0 0 0;
        }

        .auto-subnav {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }

        .auto-subnav-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 8px 14px;
          font-size: 0.82rem;
          font-weight: 700;
          border-radius: var(--radius-sm);
          border: 1px solid var(--border-color);
          background: var(--bg-tertiary);
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .auto-subnav-btn.active {
          background: var(--brand-primary);
          border-color: var(--brand-primary);
          color: #ffffff;
        }

        .autodidong-grid {
          display: grid;
          grid-template-columns: 390px minmax(0, 1fr);
          gap: 16px;
          align-items: start;
        }

        .auto-panel-card {
          padding: 18px 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
          background: var(--bg-secondary);
          min-width: 0;
        }

        .auto-scope-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 6px;
        }

        .auto-scope-btn {
          padding: 8px 6px;
          font-size: 0.78rem;
          font-weight: 700;
          border-radius: var(--radius-sm);
          cursor: pointer;
          border: 1px solid var(--border-color);
          background: var(--bg-tertiary);
          color: var(--text-secondary);
          transition: all 0.12s ease;
          text-align: center;
          white-space: nowrap;
        }

        .auto-scope-btn.active {
          border: 1.5px solid var(--brand-primary);
          background: var(--brand-light);
          color: var(--brand-primary);
        }

        .auto-section-box {
          padding: 12px 14px;
          background: var(--bg-tertiary);
          border-radius: var(--radius-md);
          border: 1px solid var(--border-color);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .auto-input {
          width: 100%;
          max-width: 100%;
          box-sizing: border-box;
          padding: 8px 10px;
          font-size: 0.84rem;
        }

        .auto-form-grid-2 {
          display: grid;
          grid-template-columns: 1.3fr 1fr;
          gap: 8px;
        }

        .auto-form-grid-even {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .auto-checkbox-row {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.8rem;
          font-weight: 600;
          cursor: pointer;
          line-height: 1.35;
        }

        .auto-checkbox-row input {
          width: 16px;
          height: 16px;
          flex-shrink: 0;
        }

        .auto-settings-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }

        .auto-btn-pair {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }

        .auto-group-form {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
          gap: 10px;
          align-items: end;
          padding: 12px 14px;
          background: var(--bg-tertiary);
          border-radius: var(--radius-md);
        }

        .auto-clusters-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
          gap: 10px;
        }

        .auto-add-cluster-row {
          display: grid;
          grid-template-columns: 1fr 1fr auto;
          gap: 8px;
          align-items: center;
        }

        .auto-label {
          display: block;
          font-size: 0.74rem;
          font-weight: 800;
          color: var(--text-secondary);
          letter-spacing: 0.04em;
          margin-bottom: 6px;
        }

        .auto-sublabel {
          display: block;
          font-size: 0.72rem;
          font-weight: 600;
          color: var(--text-muted);
          margin-bottom: 3px;
        }

        .auto-mobile-only {
          display: none;
        }

        @media (max-width: 960px) {
          .autodidong-grid {
            grid-template-columns: 1fr;
          }
          .auto-settings-grid {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 768px) {
          .autodidong-wrapper {
            padding: 2px 0 18px;
          }
          .auto-top-bar {
            padding: 12px !important;
            margin-bottom: 12px;
          }
          .auto-page-title {
            font-size: 1.04rem;
          }
          .auto-page-desc {
            font-size: 0.75rem;
          }
          .auto-subnav {
            width: 100%;
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 4px;
            background: var(--bg-tertiary);
            padding: 4px;
            border-radius: var(--radius-md);
          }
          .auto-subnav-btn {
            padding: 8px 4px;
            font-size: 0.78rem;
            border: none;
            background: transparent;
          }
          .auto-subnav-btn.active {
            background: var(--brand-primary);
            color: #ffffff;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
          }
          .auto-panel-card {
            padding: 14px 12px !important;
            gap: 12px;
          }
          .auto-input {
            font-size: 15px !important;
            padding: 9px 10px !important;
          }
          .auto-form-grid-2,
          .auto-group-form,
          .auto-add-cluster-row {
            grid-template-columns: 1fr;
          }
          .auto-btn-pair {
            display: grid;
            grid-template-columns: 1fr 1fr;
          }
          .auto-full-btn,
          .auto-full-btn-sm {
            width: 100%;
            min-height: 42px;
          }
          .auto-desktop-only {
            display: none !important;
          }
          .auto-mobile-only {
            display: block !important;
          }
          .auto-clusters-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 400px) {
          .auto-scope-btn {
            font-size: 0.72rem;
            padding: 8px 3px;
          }
          .auto-btn-pair,
          .auto-clusters-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
