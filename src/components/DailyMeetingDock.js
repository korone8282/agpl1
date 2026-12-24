import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import {
  Check,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  X,
  StickyNote,
  SlidersHorizontal,
  History,
  ListChecks,
  CheckCircle2,
  RotateCcw
} from 'lucide-react';
import { apiConnector } from '../redux/Utils/apiConnector';
import { DATA_URL } from '../redux/Utils/constants';
import { getUserRole } from '../utils/roles';

export const MEETING_STEPS = [
  { key: 'verify-data', label: 'Verify Data', shortLabel: 'Verify Data', path: '/admin/Verify-Data' },
  { key: 'pouch-stock', label: 'Pouch Stock', shortLabel: 'Pouch Stock', path: '/admin/Pouch' },
  { key: 'pouch-match', label: 'Pouch Match', shortLabel: 'Pouch Match', path: '/admin/Pouch-Match' },
  { key: 'fg-stock', label: 'FG Stock', shortLabel: 'FG Stock', path: '/admin/FG-Stock' },
  { key: 'export-data', label: 'Export Data', shortLabel: 'Export Data', path: '/admin/Container-List' },
  { key: 'container-analytics', label: 'Container Analytics', shortLabel: 'Analytics', path: '/admin/Container-Analytics' },
  { key: 'purchase-planner', label: 'Purchase Planner', shortLabel: 'MRP Planner', path: '/admin/Purchase-Planner' }
];

const DISMISSED_STORAGE_KEY = 'agpl_daily_meeting_dismissed_date';

const getNowIst = () => {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return {
    dateKey: ist.toISOString().slice(0, 10),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes()
  };
};

const formatDateLabel = (dateKey) => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const buildDefaultSteps = () =>
  MEETING_STEPS.map((s) => ({
    key: s.key,
    status: 'pending',
    hidden: false,
    updatedAt: null
  }));

const DailyMeetingDock = ({ mode, setMode, onStatusChange }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userinfo } = useSelector((state) => state.auth);

  const role = getUserRole(userinfo);
  const isEligible = Boolean(userinfo?.token) && (role === 'Admin' || role === 'Manager');

  const [meeting, setMeeting] = useState(() => ({
    exists: false,
    dateKey: getNowIst().dateKey,
    steps: buildDefaultSteps(),
    notes: '',
    status: 'in_progress'
  }));
  const [activeKey, setActiveKey] = useState(MEETING_STEPS[0].key);
  const [activePanel, setActivePanel] = useState(null); // null | 'notes' | 'agenda' | 'history'

  // Notes auto-save state
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSavedTick, setNotesSavedTick] = useState(false);
  const notesTimerRef = useRef(null);
  const pendingNotesRef = useRef(null);
  const committedNotesRef = useRef('');

  // History state
  const [historyList, setHistoryList] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDateFilter, setHistoryDateFilter] = useState('');
  const [expandedHistoryDate, setExpandedHistoryDate] = useState(null);

  const autoPromptCheckedRef = useRef('');
  const onStatusChangeRef = useRef(onStatusChange);
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const persistNotesNow = useCallback(
    async (dateKey, rawText) => {
      if (!isEligible || !dateKey) return;
      const nextVal = String(rawText ?? '').trim();
      const lastCommitted = String(committedNotesRef.current ?? '').trim();
      pendingNotesRef.current = null;
      if (nextVal === lastCommitted) return;

      committedNotesRef.current = nextVal;
      try {
        const res = await apiConnector(
          `${DATA_URL}/daily-meeting/${dateKey}`,
          'PUT',
          { notes: nextVal },
          { Authorization: `Bearer ${userinfo.token}` }
        );
        if (res.data?.success && res.data.data) {
          const saved = res.data.data;
          committedNotesRef.current = saved.notes || '';
          setMeeting((prev) => ({ ...prev, exists: true, notes: saved.notes || '' }));
          setNotesSavedTick(true);
          setTimeout(() => setNotesSavedTick(false), 1500);
        }
      } catch (err) {
        committedNotesRef.current = lastCommitted;
        toast.error('Failed to save meeting notes');
      }
    },
    [isEligible, userinfo?.token]
  );

  const flushPendingNotes = useCallback(() => {
    if (notesTimerRef.current) {
      clearTimeout(notesTimerRef.current);
      notesTimerRef.current = null;
    }
    if (pendingNotesRef.current !== null) {
      persistNotesNow(meeting.dateKey, pendingNotesRef.current);
    }
  }, [meeting.dateKey, persistNotesNow]);

  const fetchTodayMeeting = useCallback(async () => {
    if (!isEligible) return null;
    try {
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/today?_t=${Date.now()}`,
        'GET',
        null,
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setMeeting(d);
        setNotesDraft(d.notes || '');
        committedNotesRef.current = d.notes || '';
        if (typeof onStatusChangeRef.current === 'function') {
          onStatusChangeRef.current(d.status, d.exists);
        }
        return d;
      }
    } catch (err) {
      console.error('Failed to load daily meeting:', err);
    }
    return null;
  }, [isEligible, userinfo?.token]);

  // Initial load + 11:00 AM IST auto-popup check (once per day if not dismissed or completed)
  useEffect(() => {
    if (!isEligible) return;

    const evaluateAutoPopup = async () => {
      const nowIst = getNowIst();
      const todayData = await fetchTodayMeeting();
      if (!todayData) return;

      const dismissedDate = localStorage.getItem(DISMISSED_STORAGE_KEY);
      if (
        nowIst.hour >= 11 &&
        dismissedDate !== nowIst.dateKey &&
        todayData.status !== 'completed' &&
        autoPromptCheckedRef.current !== nowIst.dateKey
      ) {
        autoPromptCheckedRef.current = nowIst.dateKey;
        setMode((curr) => (curr === 'closed' ? 'prompt' : curr));
      }
    };

    evaluateAutoPopup();

    const interval = setInterval(() => {
      const nowIst = getNowIst();
      const dismissedDate = localStorage.getItem(DISMISSED_STORAGE_KEY);
      if (
        nowIst.hour >= 11 &&
        dismissedDate !== nowIst.dateKey &&
        autoPromptCheckedRef.current !== nowIst.dateKey
      ) {
        evaluateAutoPopup();
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [isEligible, fetchTodayMeeting, setMode]);

  // Refetch today's state when opened manually from header
  useEffect(() => {
    if (mode === 'expanded' && isEligible) {
      fetchTodayMeeting();
    }
  }, [mode, isEligible, fetchTodayMeeting]);

  // Flush pending notes on unmount
  useEffect(() => {
    return () => {
      flushPendingNotes();
    };
  }, [flushPendingNotes]);

  const stepStateByKey = useMemo(() => {
    const map = {};
    (meeting.steps || []).forEach((s) => {
      map[s.key] = s;
    });
    return map;
  }, [meeting.steps]);

  const visibleSteps = useMemo(
    () => MEETING_STEPS.filter((s) => !stepStateByKey[s.key]?.hidden),
    [stepStateByKey]
  );

  // Keep activeKey synced with current route when navigating among meeting pages
  useEffect(() => {
    const curPath = location.pathname.toLowerCase();
    const matched = visibleSteps.find((s) => curPath === s.path.toLowerCase());
    if (matched) {
      setActiveKey(matched.key);
    }
  }, [location.pathname, visibleSteps]);

  // Ensure activeKey always points to a visible step
  useEffect(() => {
    if (visibleSteps.length > 0 && !visibleSteps.some((s) => s.key === activeKey)) {
      setActiveKey(visibleSteps[0].key);
    }
  }, [visibleSteps, activeKey]);

  const activeIdx = Math.max(
    0,
    visibleSteps.findIndex((s) => s.key === activeKey)
  );
  const currentStep = visibleSteps[activeIdx] || visibleSteps[0] || MEETING_STEPS[0];

  const completedCount = useMemo(
    () => visibleSteps.filter((s) => stepStateByKey[s.key]?.status === 'done').length,
    [visibleSteps, stepStateByKey]
  );

  const loadHistory = useCallback(
    async (dateFilter = '') => {
      if (!isEligible) return;
      try {
        setHistoryLoading(true);
        const q = dateFilter
          ? `date=${encodeURIComponent(dateFilter)}&_t=${Date.now()}`
          : `days=5&_t=${Date.now()}`;
        const res = await apiConnector(
          `${DATA_URL}/daily-meeting/history?${q}`,
          'GET',
          null,
          { Authorization: `Bearer ${userinfo.token}` }
        );
        if (res.data?.success) {
          setHistoryList(Array.isArray(res.data.data) ? res.data.data : []);
        }
      } catch (err) {
        toast.error('Failed to load meeting history');
      } finally {
        setHistoryLoading(false);
      }
    },
    [isEligible, userinfo?.token]
  );

  const handleTogglePanel = (panelName) => {
    if (activePanel === 'notes' && panelName !== 'notes') {
      flushPendingNotes();
    }
    const next = activePanel === panelName ? null : panelName;
    setActivePanel(next);
    if (next === 'history') {
      loadHistory(historyDateFilter);
    }
  };

  const handleStartMeeting = async () => {
    const firstPending =
      visibleSteps.find((s) => stepStateByKey[s.key]?.status === 'pending') ||
      visibleSteps[0] ||
      MEETING_STEPS[0];

    setActiveKey(firstPending.key);
    setMode('expanded');
    navigate(firstPending.path);

    try {
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/${meeting.dateKey}`,
        'PUT',
        { startMeeting: true },
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        setMeeting(res.data.data);
        if (typeof onStatusChange === 'function') {
          onStatusChange(res.data.data.status, true);
        }
      }
    } catch (err) {
      console.error('Failed to initialize daily meeting:', err);
    }
  };

  const handleDismissPrompt = () => {
    localStorage.setItem(DISMISSED_STORAGE_KEY, meeting.dateKey || getNowIst().dateKey);
    setMode('closed');
  };

  const handleJumpStep = (step) => {
    if (!step) return;
    setActiveKey(step.key);
    navigate(step.path);
  };

  const updateStepStatusAndAdvance = async (newStatus, advance = true) => {
    if (!currentStep) return;
    const targetKey = currentStep.key;

    // Optimistic update
    setMeeting((prev) => ({
      ...prev,
      exists: true,
      steps: (prev.steps || buildDefaultSteps()).map((s) =>
        s.key === targetKey ? { ...s, status: newStatus } : s
      )
    }));

    const isLastStep = activeIdx >= visibleSteps.length - 1;
    if (advance && !isLastStep) {
      const nextStep = visibleSteps[activeIdx + 1];
      setActiveKey(nextStep.key);
      navigate(nextStep.path);
    }

    try {
      const payload = { stepKey: targetKey, stepStatus: newStatus };
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/${meeting.dateKey}`,
        'PUT',
        payload,
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setMeeting((prev) => ({ ...prev, ...d, notes: prev.notes }));
        if (typeof onStatusChange === 'function') {
          onStatusChange(d.status, true);
        }
      }
    } catch (err) {
      toast.error('Failed to update step status');
      fetchTodayMeeting();
    }
  };

  const handleFinishMeeting = async () => {
    flushPendingNotes();
    const targetKey = currentStep?.key;
    const isAlreadyDoneOrSkipped =
      stepStateByKey[targetKey]?.status === 'done' || stepStateByKey[targetKey]?.status === 'skipped';

    const payload = {
      status: 'completed',
      ...(targetKey && !isAlreadyDoneOrSkipped ? { stepKey: targetKey, stepStatus: 'done' } : {})
    };

    try {
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/${meeting.dateKey}`,
        'PUT',
        payload,
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        setMeeting(res.data.data);
        if (typeof onStatusChange === 'function') {
          onStatusChange('completed', true);
        }
        toast.success('Daily meeting completed');
        setActivePanel(null);
        setMode('closed');
      }
    } catch (err) {
      toast.error('Failed to complete meeting');
    }
  };

  const handleReopenMeeting = async () => {
    try {
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/${meeting.dateKey}`,
        'PUT',
        { status: 'in_progress' },
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        setMeeting(res.data.data);
        if (typeof onStatusChange === 'function') {
          onStatusChange('in_progress', true);
        }
      }
    } catch (err) {
      toast.error('Failed to reopen meeting');
    }
  };

  const handleToggleStepVisibility = async (stepKey) => {
    const currentlyHidden = Boolean(stepStateByKey[stepKey]?.hidden);
    const nextHiddenKeys = MEETING_STEPS.filter((s) => {
      if (s.key === stepKey) return !currentlyHidden;
      return Boolean(stepStateByKey[s.key]?.hidden);
    }).map((s) => s.key);

    // Keep at least 1 visible step
    if (nextHiddenKeys.length >= MEETING_STEPS.length) return;

    setMeeting((prev) => ({
      ...prev,
      steps: (prev.steps || buildDefaultSteps()).map((s) => ({
        ...s,
        hidden: nextHiddenKeys.includes(s.key)
      }))
    }));

    try {
      const res = await apiConnector(
        `${DATA_URL}/daily-meeting/${meeting.dateKey}`,
        'PUT',
        { hiddenSteps: nextHiddenKeys },
        { Authorization: `Bearer ${userinfo.token}` }
      );
      if (res.data?.success && res.data.data) {
        setMeeting((prev) => ({ ...prev, ...res.data.data, notes: prev.notes }));
      }
    } catch (err) {
      toast.error('Failed to update agenda');
      fetchTodayMeeting();
    }
  };

  const handleNotesChange = (val) => {
    setNotesDraft(val);
    pendingNotesRef.current = val;
    if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
    notesTimerRef.current = setTimeout(() => {
      notesTimerRef.current = null;
      persistNotesNow(meeting.dateKey, val);
    }, 400);
  };

  if (!isEligible || mode === 'closed' || typeof document === 'undefined') {
    return null;
  }

  // 1. Cookie-banner style 11:00 AM IST prompt
  if (mode === 'prompt') {
    return createPortal(
      <div className="fixed bottom-4 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[660px] max-w-[calc(100vw-1.5rem)] z-[9970] bg-[#0e0e12]/95 border border-primary/35 rounded-2xl shadow-2xl shadow-black/80 backdrop-blur-2xl px-4 py-3.5 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/30 text-primary flex items-center justify-center shrink-0">
              <ListChecks className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-bold text-white">Daily Production Meeting</h4>
                <span className="text-[11px] font-mono text-primary bg-primary/10 border border-primary/25 px-2 py-0.5 rounded-full">
                  {formatDateLabel(meeting.dateKey)}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                {meeting.exists
                  ? `${completedCount}/${visibleSteps.length} steps completed today. Ready to continue?`
                  : 'Walk through verification, pouch stock, exports, analytics & MRP.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 justify-end">
            <button
              type="button"
              onClick={handleDismissPrompt}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={handleStartMeeting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-black bg-primary hover:bg-amber-400 shadow-lg shadow-primary/20 transition-all cursor-pointer"
            >
              {meeting.exists ? 'Resume Meeting' : 'Start Meeting'}
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // 2. Minimized compact floating pill
  if (mode === 'minimized') {
    return createPortal(
      <div className="fixed bottom-4 right-4 z-[9970] flex items-center gap-2 bg-[#0e0e12]/95 border border-primary/40 rounded-full pl-3.5 pr-2 py-2 shadow-2xl backdrop-blur-xl text-white">
        <button
          type="button"
          onClick={() => setMode('expanded')}
          className="flex items-center gap-2 text-xs font-semibold hover:text-primary transition-colors cursor-pointer"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              meeting.status === 'completed' ? 'bg-emerald-400' : 'bg-primary animate-pulse'
            }`}
          />
          <span>Daily Meeting</span>
          <span className="font-mono text-[11px] text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">
            {completedCount}/{visibleSteps.length}
          </span>
          <ChevronUp className="w-4 h-4 text-zinc-400" />
        </button>
        <button
          type="button"
          onClick={() => {
            flushPendingNotes();
            setActivePanel(null);
            setMode('closed');
          }}
          title="Close meeting bar"
          className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>,
      document.body
    );
  }

  // 3. Expanded Cookie-Banner-Style Step Progress Dock
  const isLastStep = activeIdx >= visibleSteps.length - 1;
  const hasNotes = Boolean(String(notesDraft || '').trim());

  return createPortal(
    <div className="fixed bottom-3 inset-x-2.5 sm:inset-x-4 md:left-1/2 md:-translate-x-1/2 md:w-[min(1080px,calc(100vw-2rem))] z-[9970] text-white">
      {/* Upward Floating Sub-Panels (Notes / Agenda / History) */}
      {activePanel === 'notes' && (
        <div className="mb-2 bg-[#101015]/98 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-2xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <StickyNote className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold text-white">
                Meeting Notes • {formatDateLabel(meeting.dateKey)}
              </span>
              {notesSavedTick && (
                <span className="text-[11px] font-mono text-emerald-400 inline-flex items-center gap-1">
                  <Check className="w-3 h-3" /> Saved
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                flushPendingNotes();
                setActivePanel(null);
              }}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <textarea
            rows={3}
            value={notesDraft}
            onChange={(e) => handleNotesChange(e.target.value)}
            onBlur={flushPendingNotes}
            placeholder="Write today's discussion points, action items, or follow-ups..."
            className="w-full bg-black/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-primary/60 resize-y"
          />
        </div>
      )}

      {activePanel === 'agenda' && (
        <div className="mb-2 bg-[#101015]/98 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-2xl p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold text-white">Today&apos;s Agenda Steps</span>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {MEETING_STEPS.map((st) => {
              const isHidden = Boolean(stepStateByKey[st.key]?.hidden);
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => handleToggleStepVisibility(st.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    !isHidden
                      ? 'bg-primary/15 border-primary/40 text-primary'
                      : 'bg-white/[0.03] border-white/10 text-zinc-500 line-through hover:text-zinc-300'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                      !isHidden ? 'bg-primary border-primary text-black' : 'border-zinc-600'
                    }`}
                  >
                    {!isHidden && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activePanel === 'history' && (
        <div className="mb-2 bg-[#101015]/98 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-2xl p-3.5 max-h-[52vh] flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold text-white">Meeting History</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 bg-black/80 border border-white/15 rounded-lg px-2 py-1">
                <input
                  type="date"
                  value={historyDateFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setHistoryDateFilter(val);
                    setExpandedHistoryDate(null);
                    loadHistory(val);
                  }}
                  className="bg-transparent border-0 text-white text-[11px] font-mono focus:outline-none cursor-pointer"
                />
                {historyDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryDateFilter('');
                      setExpandedHistoryDate(null);
                      loadHistory('');
                    }}
                    title="Clear date filter"
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="overflow-y-auto space-y-2 pr-1">
            {historyLoading ? (
              <div className="py-6 text-center text-xs text-zinc-500">Loading history...</div>
            ) : historyList.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                {historyDateFilter ? 'No meeting recorded for this date.' : 'No meetings recorded in the last 5 days.'}
              </div>
            ) : (
              historyList.map((item) => {
                const activeSteps = (item.steps || []).filter((s) => !s.hidden);
                const doneCnt = activeSteps.filter((s) => s.status === 'done').length;
                const skipCnt = activeSteps.filter((s) => s.status === 'skipped').length;
                const isExpanded = expandedHistoryDate === item.dateKey;

                return (
                  <div
                    key={item.dateKey}
                    className="rounded-xl border border-white/10 bg-black/60 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryDate(isExpanded ? null : item.dateKey)
                      }
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="text-xs font-mono font-bold text-white">
                          {formatDateLabel(item.dateKey)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            item.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : 'bg-amber-400/15 text-amber-300 border-amber-400/30'
                          }`}
                        >
                          {item.status === 'completed' ? 'Completed' : 'In Progress'}
                        </span>
                        <span className="text-[11px] font-mono text-zinc-400">
                          {doneCnt} done{skipCnt > 0 ? ` • ${skipCnt} skipped` : ''}
                        </span>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-1 border-t border-white/5 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {activeSteps.map((st) => {
                            const meta = MEETING_STEPS.find((m) => m.key === st.key);
                            return (
                              <span
                                key={st.key}
                                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                                  st.status === 'done'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : st.status === 'skipped'
                                    ? 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                    : 'bg-white/5 text-zinc-500 border-white/10'
                                }`}
                              >
                                {st.status === 'done' ? '✓ ' : st.status === 'skipped' ? '→ ' : '○ '}
                                {meta?.shortLabel || st.key}
                              </span>
                            );
                          })}
                        </div>
                        {item.notes ? (
                          <div className="text-xs text-zinc-300 bg-white/[0.03] border border-white/10 rounded-lg px-2.5 py-2 whitespace-pre-wrap">
                            {item.notes}
                          </div>
                        ) : (
                          <div className="text-[11px] text-zinc-500 italic">No meeting notes</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Main Bottom Cookie-Banner Stepper Dock */}
      <div className="bg-[#0c0c10]/95 border border-white/15 rounded-2xl shadow-2xl shadow-black/80 backdrop-blur-2xl px-3.5 py-2.5 space-y-2.5">
        {/* Top Row: Title on Left + Utility Icons (Notes -> Close) on Top Right */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <ListChecks className="w-4 h-4 text-primary shrink-0" />
            <span className="text-xs font-bold text-white truncate">Daily Meeting</span>
            <span className="hidden sm:inline-block text-[11px] font-mono text-zinc-400">
              • {formatDateLabel(meeting.dateKey)}
            </span>
            {meeting.status === 'completed' && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="w-3 h-3" />
                Completed
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleTogglePanel('notes')}
              title="Meeting Notes"
              className={`relative p-1.5 rounded-xl border transition-colors cursor-pointer ${
                activePanel === 'notes'
                  ? 'bg-primary/20 border-primary/50 text-primary'
                  : 'bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <StickyNote className="w-4 h-4" />
              {hasNotes && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-primary" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTogglePanel('agenda')}
              title="Customize Steps"
              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                activePanel === 'agenda'
                  ? 'bg-primary/20 border-primary/50 text-primary'
                  : 'bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handleTogglePanel('history')}
              title="Meeting History"
              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                activePanel === 'history'
                  ? 'bg-primary/20 border-primary/50 text-primary'
                  : 'bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <History className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                flushPendingNotes();
                setActivePanel(null);
                setMode('minimized');
              }}
              title="Minimize"
              className="p-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <ChevronDown className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                flushPendingNotes();
                setActivePanel(null);
                setMode('closed');
              }}
              title="Close"
              className="p-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Connected Step Progress Row */}
        <div className="flex items-center overflow-x-auto pb-0.5 gap-1">
          {visibleSteps.map((step, idx) => {
            const st = stepStateByKey[step.key]?.status || 'pending';
            const isCurrent = step.key === currentStep?.key;
            const isDone = st === 'done';
            const isSkipped = st === 'skipped';

            return (
              <React.Fragment key={step.key}>
                <button
                  type="button"
                  onClick={() => handleJumpStep(step)}
                  className={`group flex items-center gap-2 px-2 py-1 rounded-xl transition-all shrink-0 cursor-pointer ${
                    isCurrent
                      ? 'bg-primary/15 border border-primary/40'
                      : 'hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[11px] font-mono font-bold transition-all shrink-0 ${
                      isDone
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-400'
                        : isCurrent
                        ? 'border-primary bg-primary text-black shadow-sm shadow-primary/40'
                        : isSkipped
                        ? 'border-zinc-600 bg-zinc-800/80 text-zinc-400'
                        : 'border-zinc-700 bg-black text-zinc-400 group-hover:border-zinc-500'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : isSkipped ? (
                      <SkipForward className="w-3 h-3" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span
                    className={`text-xs whitespace-nowrap transition-colors ${
                      isCurrent
                        ? 'text-primary font-bold'
                        : isDone
                        ? 'text-emerald-300 font-medium'
                        : isSkipped
                        ? 'text-zinc-500 line-through'
                        : 'text-zinc-400 group-hover:text-zinc-200'
                    }`}
                  >
                    {step.shortLabel}
                  </span>
                </button>

                {idx < visibleSteps.length - 1 && (
                  <div
                    className={`h-[2px] flex-1 min-w-[14px] rounded-full transition-colors ${
                      isDone ? 'bg-emerald-500/50' : 'bg-white/10'
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          {/* Left Meta */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-mono text-zinc-400 bg-white/5 border border-white/10 px-2 py-1 rounded-lg shrink-0">
              {activeIdx + 1}/{visibleSteps.length}
            </span>
            <span className="text-xs font-bold text-white truncate">
              {currentStep?.label}
            </span>
          </div>

          {/* Right Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => handleJumpStep(visibleSteps[activeIdx - 1])}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prev</span>
            </button>

            <button
              type="button"
              onClick={() => updateStepStatusAndAdvance('skipped', true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>

            {isLastStep ? (
              <button
                type="button"
                onClick={handleFinishMeeting}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black shadow-md shadow-emerald-500/20 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Finish</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => updateStepStatusAndAdvance('done', true)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-amber-400 text-black shadow-md shadow-primary/20 transition-all cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Done &amp; Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            {meeting.status === 'completed' && !isLastStep && (
              <button
                type="button"
                onClick={handleReopenMeeting}
                title="Mark meeting back in progress"
                className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 border border-white/10 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default DailyMeetingDock;
