import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Check,
  X,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ClipboardCheck,
  Sun,
  Moon
} from 'lucide-react';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { DATA_URL } from '../../redux/Utils/constants';
import { setDate, setMonth, setSection } from '../../redux/Slices/dateSlice';
import { getUserRole } from '../../utils/roles';
import Loader from '../../components/Loader';
import PageTransition from '../PageTransition';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SECTIONS = ['Kitchen', 'Filling'];
const SHIFTS = ['Day', 'Night'];

// Click popover options for Kitchen & Filling OMR circles (No Production/Holiday has its own shift columns)
const STATUS_OPTIONS = [
  {
    value: 'verified',
    label: 'Verified',
    ringClass: 'border-emerald-400 bg-emerald-500/20 text-emerald-400',
    btnClass: 'hover:bg-emerald-500/15 text-emerald-300'
  },
  {
    value: 'unverified',
    label: 'Unverified',
    ringClass: 'border-amber-400/80 bg-amber-400/15 text-amber-300',
    btnClass: 'hover:bg-amber-400/15 text-amber-300'
  },
  {
    value: 'missing',
    label: 'Data Missing',
    ringClass: 'border-rose-500/80 bg-rose-500/15 text-rose-400',
    btnClass: 'hover:bg-rose-500/15 text-rose-300'
  }
];

const renderStatusCircleContent = (status, size = 'md') => {
  const iconCls = size === 'sm' ? 'w-3 h-3' : 'w-4 h-4';
  if (status === 'verified') {
    return <Check className={`${iconCls} stroke-[3]`} />;
  }
  if (status === 'unverified') {
    return <span className={`font-extrabold leading-none ${size === 'sm' ? 'text-[11px]' : 'text-xs'}`}>?</span>;
  }
  if (status === 'missing') {
    return <X className={`${iconCls} stroke-[3]`} />;
  }
  if (status === 'holiday') {
    return <CalendarOff className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />;
  }
  return null;
};

const getCircleStyle = (status) => {
  switch (status) {
    case 'verified':
      return 'border-emerald-400 bg-emerald-500/20 text-emerald-400 shadow-sm shadow-emerald-500/20';
    case 'unverified':
      return 'border-amber-400/80 bg-amber-400/15 text-amber-300';
    case 'missing':
      return 'border-rose-500/80 bg-rose-500/15 text-rose-400';
    case 'holiday':
      return 'border-sky-400/80 bg-sky-500/15 text-sky-300';
    default:
      return 'border-zinc-700 bg-transparent text-zinc-600 hover:border-zinc-500';
  }
};

const formatDec = (v) => {
  const n = Number(v) || 0;
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const VerifyData = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { userinfo } = useSelector((state) => state.auth);
  const dateState = useSelector((state) => state.data);
  const activeYear = Number(dateState?.year) || new Date().getFullYear();

  const userRole = getUserRole(userinfo);
  const canEdit = ['Admin', 'Manager', 'Executive'].includes(userRole);

  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth() + 1);
  const [rows, setRows] = useState([]);
  const [todayKey, setTodayKey] = useState('');
  const [loading, setLoading] = useState(true);

  // Local remarks editing state keyed by dateKey
  const [remarkDrafts, setRemarkDrafts] = useState({});
  const [savedRemarkKeys, setSavedRemarkKeys] = useState({});
  const remarkTimersRef = useRef({});
  const pendingRemarksRef = useRef({});
  const committedRemarksRef = useRef({});

  // Active OMR circle popover state
  const [activeCell, setActiveCell] = useState(null); // { dateKey, day, section, shift, status, hasData, rowCount }
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });
  const popoverRef = useRef(null);

  // Date click preview popover state
  const [hoveredRow, setHoveredRow] = useState(null); // { row, anchorTop, top, left, width, maxHeight }
  const hoverPopoverRef = useRef(null);

  const persistRemarkNow = useCallback(
    async (dateKey, rawText) => {
      if (!canEdit || !dateKey) return;
      const nextVal = String(rawText ?? '').trim();
      const lastCommitted = String(committedRemarksRef.current[dateKey] ?? '').trim();
      delete pendingRemarksRef.current[dateKey];
      if (nextVal === lastCommitted) return;

      committedRemarksRef.current[dateKey] = nextVal;
      try {
        const res = await apiConnector(
          `${DATA_URL}/verification/${dateKey}`,
          'PUT',
          { remarks: nextVal },
          { Authorization: `Bearer ${userinfo?.token}` }
        );
        if (res.data?.success && res.data.data) {
          const savedText = res.data.data.remarks || '';
          committedRemarksRef.current[dateKey] = savedText;
          setRows((prev) =>
            prev.map((r) => (r.dateKey === dateKey ? { ...r, remarks: savedText } : r))
          );
          setSavedRemarkKeys((prev) => ({ ...prev, [dateKey]: true }));
          setTimeout(() => {
            setSavedRemarkKeys((prev) => {
              const copy = { ...prev };
              delete copy[dateKey];
              return copy;
            });
          }, 1500);
        }
      } catch (err) {
        committedRemarksRef.current[dateKey] = lastCommitted;
        toast.error(err?.response?.data?.message || 'Failed to save remark');
      }
    },
    [canEdit, userinfo?.token]
  );

  const flushAllPendingRemarks = useCallback(() => {
    Object.keys(remarkTimersRef.current).forEach((k) => {
      clearTimeout(remarkTimersRef.current[k]);
      delete remarkTimersRef.current[k];
    });
    const entries = Object.entries(pendingRemarksRef.current);
    entries.forEach(([dateKey, text]) => {
      persistRemarkNow(dateKey, text);
    });
  }, [persistRemarkNow]);

  const fetchMonthVerification = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiConnector(
        `${DATA_URL}/verification/${activeYear}/${selectedMonth}?_t=${Date.now()}`,
        'GET',
        null,
        userinfo?.token ? { Authorization: `Bearer ${userinfo.token}` } : {}
      );
      if (res.data?.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : [];
        setRows(list);
        setTodayKey(res.data.todayKey || '');
        const drafts = {};
        const committed = {};
        list.forEach((r) => {
          drafts[r.dateKey] = r.remarks || '';
          committed[r.dateKey] = r.remarks || '';
        });
        committedRemarksRef.current = committed;
        setRemarkDrafts(drafts);
      }
    } catch (err) {
      console.error('Failed to load verification matrix:', err);
      toast.error('Failed to load verification data');
    } finally {
      setLoading(false);
    }
  }, [activeYear, selectedMonth, userinfo?.token]);

  useEffect(() => {
    fetchMonthVerification();
    return () => {
      flushAllPendingRemarks();
    };
  }, [fetchMonthVerification, flushAllPendingRemarks]);

  useEffect(() => {
    if (!activeCell) return;
    const handleOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setActiveCell(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setActiveCell(null);
    };
    const handleScroll = (e) => {
      if (popoverRef.current && e?.target && popoverRef.current.contains(e.target)) return;
      setActiveCell(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [activeCell]);

  useEffect(() => {
    if (!hoveredRow) return;
    const handleOutside = (e) => {
      if (hoverPopoverRef.current && hoverPopoverRef.current.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[data-date-preview-cell]')) return;
      setHoveredRow(null);
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setHoveredRow(null);
    };
    const handleScroll = (e) => {
      if (hoverPopoverRef.current && e?.target && hoverPopoverRef.current.contains(e.target)) return;
      setHoveredRow(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
    };
  }, [hoveredRow]);

  // Measure actual rendered height of preview popover and clamp strictly inside viewport
  useLayoutEffect(() => {
    if (!hoveredRow || !hoverPopoverRef.current) return;
    const el = hoverPopoverRef.current;
    const h = el.getBoundingClientRect().height;
    const margin = 12;
    const maxTop = Math.max(margin, window.innerHeight - h - margin);
    const clampedTop = Math.max(margin, Math.min(hoveredRow.anchorTop, maxTop));
    if (Math.abs(clampedTop - hoveredRow.top) > 1) {
      setHoveredRow((prev) => (prev ? { ...prev, top: clampedTop } : null));
    }
  }, [hoveredRow]);

  const handleOpenCellPopover = (e, row, section, shift) => {
    setHoveredRow(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const popW = 220;
    const popH = canEdit ? 215 : 108;
    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - popW - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < popH + 12 ? Math.max(12, rect.top - popH - 8) : rect.bottom + 8;

    setPopoverPos({ top, left });
    setActiveCell({
      dateKey: row.dateKey,
      day: row.day,
      section,
      shift,
      status: row.status?.[section]?.[shift] || 'empty',
      hasData: Boolean(row.hasData?.[section]?.[shift]),
      rowCount: Number(row.rowCounts?.[section]?.[shift]) || 0
    });
  };

  const handleUpdateCellStatus = async (dateKey, section, shift, newStatus) => {
    if (!canEdit) return;
    setActiveCell(null);

    // Optimistic update (only touches this specific section/shift)
    setRows((prev) =>
      prev.map((r) => {
        if (r.dateKey !== dateKey) return r;
        const nextSectionStatus = { ...r.status[section], [shift]: newStatus };
        return {
          ...r,
          status: { ...r.status, [section]: nextSectionStatus },
          bothVerified: {
            ...r.bothVerified,
            [section]: nextSectionStatus.Day === 'verified' && nextSectionStatus.Night === 'verified'
          }
        };
      })
    );

    try {
      const res = await apiConnector(
        `${DATA_URL}/verification/${dateKey}`,
        'PUT',
        { section, shift, status: newStatus },
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res.data?.success && res.data.data) {
        const updatedStatus = res.data.data.status?.[section]?.[shift] ?? newStatus;
        setRows((prev) =>
          prev.map((r) => {
            if (r.dateKey !== dateKey) return r;
            const nextSectionStatus = { ...r.status[section], [shift]: updatedStatus };
            return {
              ...r,
              status: { ...r.status, [section]: nextSectionStatus },
              bothVerified: {
                ...r.bothVerified,
                [section]: nextSectionStatus.Day === 'verified' && nextSectionStatus.Night === 'verified'
              }
            };
          })
        );
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
      fetchMonthVerification();
    }
  };

  const handleToggleShiftHoliday = async (row, shift) => {
    if (!canEdit) return;
    setActiveCell(null);
    const isShiftHoliday = SECTIONS.every((sec) => row.status?.[sec]?.[shift] === 'holiday');
    const nextValue = !isShiftHoliday;

    // Optimistic update for that shift's Kitchen + Filling cells
    setRows((prev) =>
      prev.map((r) => {
        if (r.dateKey !== row.dateKey) return r;
        const nextStatus = { ...r.status };
        const nextBoth = { ...r.bothVerified };
        SECTIONS.forEach((sec) => {
          const fallbackSt = r.hasData?.[sec]?.[shift]
            ? 'unverified'
            : r.isFuture
            ? 'empty'
            : 'missing';
          nextStatus[sec] = {
            ...r.status[sec],
            [shift]: nextValue ? 'holiday' : fallbackSt
          };
          nextBoth[sec] = nextStatus[sec].Day === 'verified' && nextStatus[sec].Night === 'verified';
        });
        return { ...r, status: nextStatus, bothVerified: nextBoth };
      })
    );

    try {
      const res = await apiConnector(
        `${DATA_URL}/verification/${row.dateKey}`,
        'PUT',
        { markShiftHoliday: { shift, value: nextValue } },
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res.data?.success && res.data.data) {
        const updated = res.data.data;
        setRows((prev) =>
          prev.map((r) => {
            if (r.dateKey !== row.dateKey) return r;
            const nextStatus = { ...r.status };
            const nextBoth = { ...r.bothVerified };
            SECTIONS.forEach((sec) => {
              nextStatus[sec] = {
                ...r.status[sec],
                [shift]: updated.status?.[sec]?.[shift] ?? r.status[sec][shift]
              };
              nextBoth[sec] = nextStatus[sec].Day === 'verified' && nextStatus[sec].Night === 'verified';
            });
            return { ...r, status: nextStatus, bothVerified: nextBoth };
          })
        );
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update holiday status');
      fetchMonthVerification();
    }
  };

  const handleRemarkChange = (dateKey, value) => {
    setRemarkDrafts((prev) => ({
      ...prev,
      [dateKey]: value
    }));
    if (!canEdit) return;
    pendingRemarksRef.current[dateKey] = value;
    if (remarkTimersRef.current[dateKey]) {
      clearTimeout(remarkTimersRef.current[dateKey]);
    }
    remarkTimersRef.current[dateKey] = setTimeout(() => {
      delete remarkTimersRef.current[dateKey];
      persistRemarkNow(dateKey, value);
    }, 350);
  };

  const handleSaveRemark = (row) => {
    if (!canEdit) return;
    const dateKey = row.dateKey;
    if (remarkTimersRef.current[dateKey]) {
      clearTimeout(remarkTimersRef.current[dateKey]);
      delete remarkTimersRef.current[dateKey];
    }
    const nextVal = remarkDrafts[dateKey] ?? '';
    persistRemarkNow(dateKey, nextVal);
  };

  const handleDateCellClick = (e, row) => {
    setActiveCell(null);
    if (hoveredRow?.row?.dateKey === row.dateKey) {
      setHoveredRow(null);
      return;
    }
    const previewList = Array.isArray(row.previewRows) ? row.previewRows : [];
    if (previewList.length === 0) {
      setHoveredRow(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const margin = 12;
    const availableRight = window.innerWidth - rect.right - margin - 10;
    let left;
    let width;

    if (availableRight >= 360) {
      left = rect.right + 10;
      width = Math.min(900, availableRight);
    } else {
      left = margin;
      width = Math.max(280, window.innerWidth - margin * 2);
    }

    const maxHeight = Math.max(220, window.innerHeight - margin * 2);
    const shiftCount = new Set(previewList.map((p) => p.shift)).size;
    const estH = Math.min(maxHeight, 84 + (previewList.length + shiftCount) * 36);
    const anchorTop = Math.max(margin, Math.min(rect.top - 8, window.innerHeight - estH - margin));

    setHoveredRow({ row, anchorTop, top: anchorTop, left, width, maxHeight });
  };

  const handleJumpToSheet = (day, section) => {
    setActiveCell(null);
    dispatch(setSection(section));
    dispatch(setMonth(selectedMonth));
    dispatch(setDate(day));
    navigate(`/admin/${section}/${selectedMonth}`);
  };

  const monthShort = MONTHS[selectedMonth - 1]?.slice(0, 3) || '';

  return (
    <PageTransition>
      <div className="w-full min-h-screen bg-black text-white py-6 px-3 sm:px-6 lg:px-8">
        <div className="w-full max-w-[1600px] mx-auto space-y-5 text-start">
          {/* Header */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                  Data Audit
                </span>
                <span className="text-zinc-500 text-xs font-mono">• {activeYear}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
                <ClipboardCheck className="w-7 h-7 text-primary shrink-0" />
                Verify Data
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                Track daily shift verification across Kitchen and Filling.
              </p>
            </div>

            {/* Month Selector Carousel */}
            <div className="flex items-center gap-2 bg-black p-1.5 rounded-xl border border-white/10 self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => Math.max(1, m - 1))}
                disabled={selectedMonth <= 1}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                aria-label="Previous Month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {(() => {
                const selectedIdx = selectedMonth - 1;
                const startIndex = Math.max(0, Math.min(MONTHS.length - 3, selectedIdx - 1));
                return MONTHS.slice(startIndex, startIndex + 3).map((mName, offset) => {
                  const monthNum = startIndex + offset + 1;
                  const isActive = selectedMonth === monthNum;
                  return (
                    <button
                      type="button"
                      key={mName}
                      onClick={() => setSelectedMonth(monthNum)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-primary text-black font-bold shadow-md shadow-primary/20'
                          : 'text-zinc-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {mName.slice(0, 3)}
                    </button>
                  );
                });
              })()}

              <button
                type="button"
                onClick={() => setSelectedMonth((m) => Math.min(12, m + 1))}
                disabled={selectedMonth >= 12}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                aria-label="Next Month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* OMR Verification Table */}
          {loading ? (
            <Loader />
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/95 overflow-hidden shadow-2xl">
              <div className="overflow-x-auto max-h-[75vh]">
                <table className="w-full border-collapse min-w-[780px]">
                  <thead className="sticky top-0 z-20 bg-[#141414]">
                    <tr className="border-b border-white/10">
                      <th
                        rowSpan={2}
                        className="sticky left-0 z-30 bg-[#141414] px-4 py-3 text-left text-xs font-mono uppercase text-zinc-400 border-r border-white/10 min-w-[118px]"
                      >
                        Date
                      </th>
                      <th
                        colSpan={3}
                        className="px-3 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-amber-300 border-r border-white/10"
                      >
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Sun className="w-3.5 h-3.5" />
                          Day Shift
                        </span>
                      </th>
                      <th
                        colSpan={3}
                        className="px-3 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-indigo-300 border-r border-white/10"
                      >
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Moon className="w-3.5 h-3.5" />
                          Night Shift
                        </span>
                      </th>
                      <th
                        rowSpan={2}
                        className="px-4 py-3 text-left text-xs font-mono uppercase text-zinc-400 min-w-[220px]"
                      >
                        Remarks
                      </th>
                    </tr>
                    <tr className="border-b border-white/15 bg-[#191919]">
                      {SHIFTS.map((sh) => (
                        <React.Fragment key={sh}>
                          <th className="px-2 py-2 text-center text-[11px] font-mono text-cyan-400 border-r border-white/5 w-[76px]">
                            Kitchen
                          </th>
                          <th className="px-2 py-2 text-center text-[11px] font-mono text-primary border-r border-white/5 w-[76px]">
                            Filling
                          </th>
                          <th className="px-2 py-2 text-center text-[11px] font-mono text-sky-300 border-r border-white/10 w-[86px]">
                            No Prod
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-white/5">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-sm text-zinc-500">
                          No days found.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => {
                        const dateObj = new Date(row.year, row.month - 1, row.day);
                        const weekday = WEEKDAYS[dateObj.getDay()] || '';
                        const isSunday = dateObj.getDay() === 0;
                        const isToday = row.dateKey === todayKey;
                        const allHoliday = SHIFTS.every((sh) =>
                          SECTIONS.every((sec) => row.status?.[sec]?.[sh] === 'holiday')
                        );
                        const allVerified = SHIFTS.every((sh) =>
                          SECTIONS.every((sec) => row.status?.[sec]?.[sh] === 'verified')
                        );

                        return (
                          <tr
                            key={row.dateKey}
                            className={`transition-colors ${
                              isToday
                                ? 'bg-primary/[0.06] hover:bg-primary/[0.09]'
                                : allHoliday
                                ? 'bg-sky-500/[0.03] hover:bg-sky-500/[0.06]'
                                : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            {/* Date Cell (click trigger for production summary popover) */}
                            <td
                              data-date-preview-cell={row.dateKey}
                              onClick={(e) => handleDateCellClick(e, row)}
                              className={`sticky left-0 z-10 px-4 py-2.5 border-r border-white/10 select-none ${
                                hoveredRow?.row?.dateKey === row.dateKey
                                  ? 'bg-primary/15 ring-1 ring-inset ring-primary/50'
                                  : isToday
                                  ? 'bg-[#17140b]'
                                  : 'bg-[#0d0d0d]'
                              } ${row.previewRows?.length ? 'cursor-pointer hover:bg-white/[0.06]' : ''}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-baseline gap-2">
                                  <span className={`font-mono text-sm font-bold ${isToday ? 'text-primary' : 'text-white'}`}>
                                    {String(row.day).padStart(2, '0')} {monthShort}
                                  </span>
                                  <span
                                    className={`text-[11px] font-mono ${
                                      isSunday ? 'text-rose-400/90' : 'text-zinc-500'
                                    }`}
                                  >
                                    {weekday}
                                  </span>
                                </div>
                                {allVerified && (
                                  <span
                                    className="w-4 h-4 rounded-full bg-emerald-500 text-black inline-flex items-center justify-center shrink-0"
                                    title="All shifts verified"
                                  >
                                    <Check className="w-2.5 h-2.5 stroke-[3.5]" />
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Grouped Shift Columns: Day (Kitchen, Filling, No Prod) | Night (Kitchen, Filling, No Prod) */}
                            {SHIFTS.map((sh) => {
                              const isShiftHoliday = SECTIONS.every(
                                (sec) => row.status?.[sec]?.[sh] === 'holiday'
                              );
                              return (
                                <React.Fragment key={sh}>
                                  {SECTIONS.map((sec) => {
                                    const st = row.status?.[sec]?.[sh] || 'empty';
                                    const isActive =
                                      activeCell &&
                                      activeCell.dateKey === row.dateKey &&
                                      activeCell.section === sec &&
                                      activeCell.shift === sh;

                                    return (
                                      <td
                                        key={`${sh}_${sec}`}
                                        className="px-2 py-2.5 text-center border-r border-white/5"
                                      >
                                        <button
                                          type="button"
                                          onClick={(e) => handleOpenCellPopover(e, row, sec, sh)}
                                          title={`${String(row.day).padStart(2, '0')} ${monthShort} • ${sh} ${sec}`}
                                          className={`w-8 h-8 mx-auto rounded-full border-2 flex items-center justify-center transition-all cursor-pointer hover:scale-110 active:scale-95 ${getCircleStyle(
                                            st
                                          )} ${isActive ? 'ring-2 ring-primary ring-offset-2 ring-offset-black scale-110' : ''}`}
                                        >
                                          {renderStatusCircleContent(st)}
                                        </button>
                                      </td>
                                    );
                                  })}

                                  {/* Shift-specific No Production / Holiday Circle */}
                                  <td className="px-2 py-2.5 text-center border-r border-white/10">
                                    <button
                                      type="button"
                                      disabled={!canEdit}
                                      onClick={() => handleToggleShiftHoliday(row, sh)}
                                      title={
                                        isShiftHoliday
                                          ? `Clear ${sh} shift No Production / Holiday`
                                          : `Mark ${sh} shift No Production / Holiday`
                                      }
                                      className={`w-8 h-8 mx-auto rounded-full border-2 flex items-center justify-center transition-all ${
                                        isShiftHoliday
                                          ? 'border-sky-400 bg-sky-500/25 text-sky-300 shadow-sm shadow-sky-500/20'
                                          : 'border-zinc-700/80 bg-transparent text-zinc-500 hover:border-sky-400/60 hover:text-sky-300'
                                      } ${canEdit ? 'cursor-pointer hover:scale-105' : 'opacity-40 cursor-not-allowed'}`}
                                    >
                                      <CalendarOff className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </React.Fragment>
                              );
                            })}

                            {/* Remarks */}
                            <td className="px-3 py-2">
                              <div className="relative flex items-center">
                                <input
                                  type="text"
                                  disabled={!canEdit}
                                  placeholder={canEdit ? 'Add remark...' : '—'}
                                  value={remarkDrafts[row.dateKey] ?? ''}
                                  onFocus={() => setHoveredRow(null)}
                                  onChange={(e) => handleRemarkChange(row.dateKey, e.target.value)}
                                  onBlur={() => handleSaveRemark(row)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="w-full bg-black/70 border border-white/10 rounded-lg px-2.5 py-1.5 pr-7 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-primary/60 disabled:opacity-60 disabled:cursor-default"
                                />
                                {savedRemarkKeys[row.dateKey] && (
                                  <Check className="w-3.5 h-3.5 text-emerald-400 absolute right-2 pointer-events-none" />
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Portaled Date Click Production & Variance Summary Popover */}
      {hoveredRow &&
        !activeCell &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={hoverPopoverRef}
            style={{
              top: `${hoveredRow.top}px`,
              left: `${hoveredRow.left}px`,
              width: `${hoveredRow.width}px`,
              maxHeight: `${hoveredRow.maxHeight}px`
            }}
            className="fixed z-[9980] flex flex-col bg-[#101014]/98 border border-white/15 rounded-2xl shadow-2xl backdrop-blur-xl overflow-hidden text-white"
          >
            <div className="px-4 py-2.5 bg-[#18181f] border-b border-white/10 flex items-center justify-between shrink-0">
              <span className="text-xs font-bold text-primary font-mono">
                {String(hoveredRow.row.day).padStart(2, '0')} {monthShort} {hoveredRow.row.year}
              </span>
              <span className="text-[11px] font-mono text-zinc-400">
                {hoveredRow.row.previewRows.length}{' '}
                {hoveredRow.row.previewRows.length === 1 ? 'record' : 'records'}
              </span>
            </div>
            <div className="overflow-auto flex-1 min-h-0">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#141419] border-b border-white/10 text-[10px] font-mono uppercase text-zinc-400">
                    <th className="px-2.5 py-2 text-left">S.No</th>
                    <th className="px-2.5 py-2 text-left">Shift</th>
                    <th className="px-2.5 py-2 text-left">Buyer</th>
                    <th className="px-2.5 py-2 text-left">Product</th>
                    <th className="px-2.5 py-2 text-right">Pouch Filled</th>
                    <th className="px-2.5 py-2 text-right">Production Qty</th>
                    <th className="px-2.5 py-2 text-right">Yield</th>
                    <th className="px-2.5 py-2 text-right">Wastage (Kg)</th>
                    <th className="px-2.5 py-2 text-right">Wastage (P)</th>
                    <th className="px-2.5 py-2 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {(() => {
                    let sNo = 0;
                    return SHIFTS.map((shiftName) => {
                      const shiftItems = hoveredRow.row.previewRows.filter(
                        (pr) => pr.shift === shiftName
                      );
                      if (shiftItems.length === 0) return null;

                      const totals = shiftItems.reduce(
                        (acc, pr) => ({
                          pouchesFilled: acc.pouchesFilled + (Number(pr.pouchesFilled) || 0),
                          productionQty: acc.productionQty + (Number(pr.productionQty) || 0),
                          yieldKg: acc.yieldKg + (Number(pr.yieldKg) || 0),
                          wastageKg: acc.wastageKg + (Number(pr.wastageKg) || 0),
                          wastageP: acc.wastageP + (Number(pr.wastageP) || 0),
                          variance: acc.variance + (Number(pr.variance) || 0)
                        }),
                        {
                          pouchesFilled: 0,
                          productionQty: 0,
                          yieldKg: 0,
                          wastageKg: 0,
                          wastageP: 0,
                          variance: 0
                        }
                      );

                      return (
                        <React.Fragment key={shiftName}>
                          {shiftItems.map((pr, idx) => {
                            sNo += 1;
                            return (
                              <tr key={`${pr.shift}_${pr.buyerName}_${pr.productName}_${idx}`}>
                                <td className="px-2.5 py-2 font-mono text-zinc-500">{sNo}</td>
                                <td className="px-2.5 py-2">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                      pr.shift === 'Day'
                                        ? 'bg-amber-400/15 text-amber-300'
                                        : 'bg-indigo-400/15 text-indigo-300'
                                    }`}
                                  >
                                    {pr.shift}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 text-zinc-300">{pr.buyerName || '—'}</td>
                                <td className="px-2.5 py-2 text-white font-semibold">
                                  {pr.productName || '—'}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-primary font-semibold">
                                  {Number(pr.pouchesFilled || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-zinc-200">
                                  {formatDec(pr.productionQty)} kg
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-cyan-300">
                                  {formatDec(pr.yieldKg)} kg
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-amber-400">
                                  {formatDec(pr.wastageKg)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-amber-300">
                                  {Number(pr.wastageP || 0).toLocaleString('en-IN')}
                                </td>
                                <td
                                  className={`px-2.5 py-2 text-right font-mono font-bold ${
                                    pr.variance > 0
                                      ? 'text-emerald-400'
                                      : pr.variance < 0
                                      ? 'text-rose-400'
                                      : 'text-zinc-400'
                                  }`}
                                >
                                  {pr.variance > 0 ? '+' : ''}
                                  {formatDec(pr.variance)} kg
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-white/[0.04] border-t border-white/10 font-mono text-[11px] font-bold">
                            <td
                              colSpan={4}
                              className={`px-2.5 py-2 uppercase tracking-wider ${
                                shiftName === 'Day' ? 'text-amber-300' : 'text-indigo-300'
                              }`}
                            >
                              {shiftName} Total
                            </td>
                            <td className="px-2.5 py-2 text-right text-primary">
                              {Math.round(totals.pouchesFilled).toLocaleString('en-IN')}
                            </td>
                            <td className="px-2.5 py-2 text-right text-white">
                              {formatDec(totals.productionQty)} kg
                            </td>
                            <td className="px-2.5 py-2 text-right text-cyan-300">
                              {formatDec(totals.yieldKg)} kg
                            </td>
                            <td className="px-2.5 py-2 text-right text-amber-400">
                              {formatDec(totals.wastageKg)}
                            </td>
                            <td className="px-2.5 py-2 text-right text-amber-300">
                              {Math.round(totals.wastageP).toLocaleString('en-IN')}
                            </td>
                            <td
                              className={`px-2.5 py-2 text-right ${
                                totals.variance > 0
                                  ? 'text-emerald-400'
                                  : totals.variance < 0
                                  ? 'text-rose-400'
                                  : 'text-zinc-400'
                              }`}
                            >
                              {totals.variance > 0 ? '+' : ''}
                              {formatDec(totals.variance)} kg
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>,
          document.body
        )}

      {/* Portaled OMR Status Picker Popover */}
      {activeCell &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: `${popoverPos.top}px`, left: `${popoverPos.left}px`, width: '220px' }}
            className="fixed z-[9990] bg-[#141418] border border-white/15 rounded-xl shadow-2xl p-2.5 text-white"
          >
            <div className="pb-2 mb-2 border-b border-white/10">
              <div className="text-xs font-bold text-white flex items-center justify-between">
                <span>
                  {String(activeCell.day).padStart(2, '0')} {monthShort} • {activeCell.section}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-zinc-300">
                  {activeCell.shift}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5 font-mono">
                {activeCell.hasData
                  ? `${activeCell.rowCount} ${activeCell.rowCount === 1 ? 'entry' : 'entries'} logged`
                  : 'No entry logged'}
              </div>
            </div>

            {canEdit && (
              <div className="space-y-1 mb-2">
                {STATUS_OPTIONS.map((opt) => {
                  const selected = activeCell.status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleUpdateCellStatus(
                          activeCell.dateKey,
                          activeCell.section,
                          activeCell.shift,
                          opt.value
                        );
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        selected ? 'bg-white/10 ring-1 ring-white/20' : ''
                      } ${opt.btnClass}`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full border-2 inline-flex items-center justify-center shrink-0 ${opt.ringClass}`}
                      >
                        {renderStatusCircleContent(opt.value, 'sm')}
                      </span>
                      <span className="flex-1 text-left">{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 opacity-80" />}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => handleJumpToSheet(activeCell.day, activeCell.section)}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-primary/20 hover:text-primary text-zinc-300 text-[11px] font-semibold border border-white/10 transition-colors cursor-pointer"
            >
              <span>View {activeCell.section} Data</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>,
          document.body
        )}
    </PageTransition>
  );
};

export default VerifyData;
