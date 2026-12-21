import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { useSelector } from 'react-redux';
import { EXPORT_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { useNavigate } from 'react-router-dom';
import { Box, ArrowUpRight, CheckCircle2, Clock, History, X, ChevronDown, ChevronRight, Trash2, Search } from "lucide-react";
import { toast } from 'react-toastify';
import PageTransition from '../PageTransition';

const MONTH_OPTIONS = [
  { value: '1', label: 'January' },
  { value: '2', label: 'February' },
  { value: '3', label: 'March' },
  { value: '4', label: 'April' },
  { value: '5', label: 'May' },
  { value: '6', label: 'June' },
  { value: '7', label: 'July' },
  { value: '8', label: 'August' },
  { value: '9', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' }
];

const getIsoDatePart = (dateVal) => {
  if (!dateVal) return '';
  const iso = typeof dateVal === 'string' ? dateVal : new Date(dateVal).toISOString();
  const datePart = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : '';
};

const isWithinLast10Days = (dateVal) => {
  const datePart = getIsoDatePart(dateVal);
  if (!datePart) return false;
  const [y, m, d] = datePart.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return false;
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - 9);
  return dt >= cutoff;
};

const formatDateDMY = (dateVal) => {
  const datePart = getIsoDatePart(dateVal);
  if (!datePart) return '—';
  const [y, m, d] = datePart.split('-');
  return `${d}-${m}-${y}`;
};

const ContainerList = () => {
  const { userinfo } = useSelector((state) => state.auth);

  const [loading, setLoading] = useState(1);
  const [error, setError] = useState(0);
  const [arr, setArr] = useState([]);
  const [array, setArray] = useState([]);
  const [dispatchedHistory, setDispatchedHistory] = useState([]);
  const [showHistoryPopover, setShowHistoryPopover] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deletingHistoryId, setDeletingHistoryId] = useState(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyMonth, setHistoryMonth] = useState('');
  const [historyBuyer, setHistoryBuyer] = useState('');
  const [historyProduct, setHistoryProduct] = useState('');
  const [isMobileView, setIsMobileView] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const historyPopoverRef = useRef(null);
  const deleteConfirmRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsMobileView(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [info] = useState({
    start: new Date(new Date().setDate(new Date().getDate() - 60)).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0],
  });

  const navigate = useNavigate();

  useEffect(() => {
    async function getData() {
      try {
        setError(0);
        setLoading(1);

        const res = await apiConnector(`${EXPORT_URL}/list`, "GET", null, {
          Authorization: `Bearer ${userinfo.token}`,
        });
        setArr(res.data.data || []);
        setLoading(0);
      } catch (e) {
        if (e?.response?.status === 404) {
          setArr([]);
          setLoading(0);
        } else {
          setError(1);
          setLoading(0);
        }
        console.log(e);
      }
    }

    async function getInfo() {
      try {
        const res = await apiConnector(`${EXPORT_URL}/read`, "PUT", info, {
          Authorization: `Bearer ${userinfo.token}`,
        });

        setArray(res.data.data || []);
      } catch (e) {
        console.log(e);
      }
    }

    getInfo();
    getData();
  }, [userinfo.token, info]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (isMobileView) return;
      if (deleteConfirmRef.current && deleteConfirmRef.current.contains(e.target)) {
        return;
      }
      if (historyPopoverRef.current && !historyPopoverRef.current.contains(e.target)) {
        setShowHistoryPopover(false);
        setDeleteConfirm(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        if (deleteConfirm) {
          setDeleteConfirm(null);
        } else {
          setShowHistoryPopover(false);
        }
      }
    };
    if (showHistoryPopover) {
      window.addEventListener('keydown', handleEsc);
      if (!isMobileView) {
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside);
      }
    }
    return () => {
      window.removeEventListener('keydown', handleEsc);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showHistoryPopover, isMobileView, deleteConfirm]);

  const handleOpenDeleteConfirm = (item, e) => {
    e.stopPropagation();
    if (deleteConfirm?.item?._id === item._id) {
      setDeleteConfirm(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const popWidth = 250;
    const popHeight = 132;
    const margin = 12;
    let left = rect.right - popWidth;
    if (left < margin) left = margin;
    if (left + popWidth > window.innerWidth - margin) {
      left = window.innerWidth - popWidth - margin;
    }
    let top = rect.bottom + 6;
    if (top + popHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - popHeight - 6);
    }
    setDeleteConfirm({ item, top, left });
  };

  const handleConfirmDeleteHistory = async () => {
    const target = deleteConfirm?.item;
    if (!target?._id) return;
    try {
      setDeletingHistoryId(target._id);
      await apiConnector(`${EXPORT_URL}/${target._id}`, "DELETE", null, {
        Authorization: `Bearer ${userinfo.token}`,
      });
      setDispatchedHistory((prev) => prev.filter((c) => c._id !== target._id));
      if (expandedHistoryId === target._id) setExpandedHistoryId(null);
      setDeleteConfirm(null);
      toast.success(`Deleted "${target.name}" from dispatched history`);
    } catch (err) {
      console.log(err);
      toast.error(err?.response?.data?.message || "Failed to delete container");
    } finally {
      setDeletingHistoryId(null);
    }
  };

  const handleToggleHistory = async () => {
    const nextOpen = !showHistoryPopover;
    setShowHistoryPopover(nextOpen);
    if (nextOpen) {
      try {
        setLoadingHistory(true);
        const res = await apiConnector(`${EXPORT_URL}/dispatched-history`, "GET", null, {
          Authorization: `Bearer ${userinfo.token}`,
        });
        if (res?.data?.success) {
          setDispatchedHistory(res.data.data || []);
        }
      } catch (err) {
        console.log(err);
      } finally {
        setLoadingHistory(false);
      }
    }
  };

  const [typeFilter, setTypeFilter] = useState("All"); // "All", "Export", "Domestic"

  const historyBuyers = useMemo(() => {
    const set = new Set();
    dispatchedHistory.forEach((c) => {
      (c.list || []).forEach((row) => {
        if (row.buyerName) set.add(row.buyerName.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dispatchedHistory]);

  const historyProducts = useMemo(() => {
    const set = new Set();
    const bLow = historyBuyer.trim().toLowerCase();
    dispatchedHistory.forEach((c) => {
      (c.list || []).forEach((row) => {
        if (bLow && (row.buyerName || '').trim().toLowerCase() !== bLow) return;
        if (row.productName) set.add(row.productName.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dispatchedHistory, historyBuyer]);

  const hasHistoryFilters = Boolean(
    historySearch.trim() || historyMonth || historyBuyer || historyProduct
  );

  const filteredHistory = useMemo(() => {
    if (!hasHistoryFilters) {
      const recent = dispatchedHistory.filter((item) =>
        isWithinLast10Days(item.dispatchedAt || item.createdAt)
      );
      return recent.length >= 7 ? recent : dispatchedHistory.slice(0, 7);
    }

    const q = historySearch.trim().toLowerCase();
    const bLow = historyBuyer.trim().toLowerCase();
    const pLow = historyProduct.trim().toLowerCase();

    return dispatchedHistory.filter((item) => {
      const dateVal = item.dispatchedAt || item.createdAt;

      if (historyMonth) {
        const dp = getIsoDatePart(dateVal);
        const mNum = dp ? String(parseInt(dp.split('-')[1], 10)) : '';
        if (mNum !== String(historyMonth)) return false;
      }

      const list = item.list || [];
      if (bLow && !list.some((r) => (r.buyerName || '').trim().toLowerCase() === bLow)) {
        return false;
      }
      if (pLow && !list.some((r) => (r.productName || '').trim().toLowerCase() === pLow)) {
        return false;
      }

      if (q) {
        const nameMatch = (item.name || '').toLowerCase().includes(q);
        const typeMatch = (item.type || '').toLowerCase().includes(q);
        const rowMatch = list.some(
          (r) =>
            (r.buyerName || '').toLowerCase().includes(q) ||
            (r.productName || '').toLowerCase().includes(q)
        );
        if (!nameMatch && !typeMatch && !rowMatch) return false;
      }

      return true;
    });
  }, [dispatchedHistory, hasHistoryFilters, historySearch, historyMonth, historyBuyer, historyProduct]);

  const handleClearHistoryFilters = () => {
    setHistorySearch('');
    setHistoryMonth('');
    setHistoryBuyer('');
    setHistoryProduct('');
  };

  const exportCount = arr.filter((v) => (v.type || "Export").toLowerCase() === "export").length;
  const domesticCount = arr.filter((v) => (v.type || "").toLowerCase() === "domestic").length;

  const filteredAndSortedArr = arr
    .filter((val) => {
      if (typeFilter === "All") return true;
      const itemType = val.type || "Export";
      return itemType.toLowerCase() === typeFilter.toLowerCase();
    })
    .sort((a, b) => {
      const pA = a.priority !== undefined && a.priority !== null && a.priority !== '' ? Number(a.priority) : 999;
      const pB = b.priority !== undefined && b.priority !== null && b.priority !== '' ? Number(b.priority) : 999;
      if (pA !== pB) {
        return pA - pB;
      }
      return (a.name || "").localeCompare(b.name || "");
    });

  return (
    <PageTransition>
      <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
        <div className="w-full space-y-6 text-start">
          {/* Header Bar */}
          <div className="relative z-30 border-b border-white/10 pb-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                    Logistics & Containers
                  </span>
                  <span className="text-zinc-500 text-xs font-mono">• Manifest Queue</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                  <Box className="w-7 h-7 text-primary" />
                  Container Manifests
                </h1>
                <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                  Container manifests and dispatch progress.
                </p>
              </div>

              {/* Filter Tabs & Dispatched History Icon */}
              <div className="flex items-center justify-between sm:justify-end gap-2 w-full md:w-auto">
                <div className="flex items-center gap-1 sm:gap-2 bg-[#0d0d0d] p-1 sm:p-1.5 rounded-xl border border-white/10 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setTypeFilter("All")}
                    className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                      typeFilter === "All"
                        ? "bg-white/20 text-white font-bold shadow"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    All ({arr.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter("Export")}
                    className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                      typeFilter === "Export"
                        ? "bg-primary text-black font-bold shadow"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Export ({exportCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter("Domestic")}
                    className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                      typeFilter === "Domestic"
                        ? "bg-cyan-400 text-black font-bold shadow"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Domestic ({domesticCount})
                  </button>
                </div>

                {/* Dispatched Container History Icon + Popover */}
                <div ref={historyPopoverRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleHistory}
                    className={`p-2.5 rounded-xl border transition-all ${
                      showHistoryPopover
                        ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                        : "bg-[#0d0d0d] hover:bg-white/10 border-white/10 hover:border-primary/40 text-zinc-300 hover:text-primary"
                    }`}
                    title="Dispatched History"
                  >
                    <History className="w-4 h-4" />
                  </button>

                  {showHistoryPopover && (() => {
                    const historyBoxContent = (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={
                          isMobileView
                            ? "w-full max-w-[440px] max-h-[74vh] flex flex-col bg-[#111115] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white"
                            : "absolute right-0 top-full mt-2 w-[660px] max-w-[calc(100vw-2rem)] max-h-[75vh] flex flex-col z-50 bg-[#111115] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white"
                        }
                      >
                        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#16161b] shrink-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <History className="w-4 h-4 text-primary shrink-0" />
                            <span className="text-xs font-bold text-white uppercase tracking-wider truncate">
                              Dispatched History
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-primary/15 text-primary border border-primary/30 shrink-0">
                              {filteredHistory.length}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowHistoryPopover(false);
                              setDeleteConfirm(null);
                            }}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                            title="Close"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {/* History Search & Filters */}
                        <div className="px-3.5 py-2.5 bg-[#0d0d11] border-b border-white/10 space-y-2 shrink-0">
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1 min-w-0">
                              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="text"
                                value={historySearch}
                                onChange={(e) => setHistorySearch(e.target.value)}
                                placeholder="Search..."
                                className="w-full h-[34px] bg-black border border-white/15 rounded-lg pl-8 pr-7 text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                              />
                              {historySearch && (
                                <button
                                  type="button"
                                  onClick={() => setHistorySearch('')}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                                  title="Clear"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            {hasHistoryFilters && (
                              <button
                                type="button"
                                onClick={handleClearHistoryFilters}
                                className="h-[34px] px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-[11px] font-semibold transition-colors shrink-0"
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={historyMonth}
                              onChange={(e) => setHistoryMonth(e.target.value)}
                              className="w-full h-[34px] bg-black border border-white/15 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-primary"
                            >
                              <option value="">All Months</option>
                              {MONTH_OPTIONS.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.label}
                                </option>
                              ))}
                            </select>

                            <select
                              value={historyBuyer}
                              onChange={(e) => {
                                setHistoryBuyer(e.target.value);
                                setHistoryProduct('');
                              }}
                              className="w-full h-[34px] bg-black border border-white/15 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-primary"
                            >
                              <option value="">All Buyers</option>
                              {historyBuyers.map((b) => (
                                <option key={b} value={b}>
                                  {b}
                                </option>
                              ))}
                            </select>

                            <select
                              value={historyProduct}
                              onChange={(e) => setHistoryProduct(e.target.value)}
                              className="w-full h-[34px] bg-black border border-white/15 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-primary"
                            >
                              <option value="">All Products</option>
                              {historyProducts.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="overflow-y-auto overflow-x-auto flex-1 min-h-0">
                          {loadingHistory ? (
                            <div className="py-10 flex justify-center">
                              <Loader />
                            </div>
                          ) : filteredHistory.length === 0 ? (
                            <div className="py-8 px-4 text-center text-xs text-zinc-500 font-mono">
                              No dispatched containers found.
                            </div>
                          ) : (
                            <table className="w-full min-w-[440px] text-left border-collapse text-xs">
                              <thead className="sticky top-0 bg-[#141418] border-b border-white/10 text-zinc-400 font-mono text-[11px] uppercase">
                                <tr>
                                  <th className="py-2.5 px-3 w-12">S.No</th>
                                  <th className="py-2.5 px-3">Container</th>
                                  <th className="py-2.5 px-3">Type</th>
                                  <th className="py-2.5 px-3 text-right">Date</th>
                                  <th className="py-2.5 px-2 w-10 text-center"></th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/5">
                                {filteredHistory.map((item, idx) => {
                                  const isExp = expandedHistoryId === item._id;
                                  const sortedList = (item.list || [])
                                    .slice()
                                    .sort((a, b) => {
                                      const bComp = (a.buyerName || "").localeCompare(b.buyerName || "");
                                      if (bComp !== 0) return bComp;
                                      return (a.productName || "").localeCompare(b.productName || "");
                                    });
                                  return (
                                    <React.Fragment key={item._id || idx}>
                                      <tr
                                        onClick={() => setExpandedHistoryId(isExp ? null : item._id)}
                                        className={`cursor-pointer transition-colors ${
                                          isExp ? "bg-primary/10 hover:bg-primary/15" : "hover:bg-white/5"
                                        }`}
                                      >
                                        <td className="py-2.5 px-3 font-mono text-zinc-400">
                                          <div className="flex items-center gap-1">
                                            {isExp ? (
                                              <ChevronDown className="w-3.5 h-3.5 text-primary shrink-0" />
                                            ) : (
                                              <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                            )}
                                            <span>{idx + 1}</span>
                                          </div>
                                        </td>
                                        <td className="py-2.5 px-3 font-bold text-white font-mono">
                                          {item.name}
                                        </td>
                                        <td className="py-2.5 px-3">
                                          <span
                                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase ${
                                              (item.type || "Export").toLowerCase() === "domestic"
                                                ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20"
                                                : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                                            }`}
                                          >
                                            {item.type || "Export"}
                                          </span>
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                                          {formatDateDMY(item.dispatchedAt || item.createdAt)}
                                        </td>
                                        <td
                                          className="py-2.5 px-2 text-center"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <button
                                            type="button"
                                            onClick={(e) => handleOpenDeleteConfirm(item, e)}
                                            disabled={deletingHistoryId === item._id}
                                            className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${
                                              deleteConfirm?.item?._id === item._id
                                                ? "bg-rose-500/25 text-rose-300"
                                                : "text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                                            }`}
                                            title="Delete from history"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </td>
                                      </tr>

                                      {isExp && (
                                        <tr className="bg-black/70">
                                          <td colSpan={5} className="p-2.5">
                                            <div className="rounded-xl border border-white/10 overflow-hidden bg-[#0a0a0c]">
                                              <table className="w-full text-left border-collapse text-[11px]">
                                                <thead>
                                                  <tr className="bg-white/5 border-b border-white/10 text-zinc-400 font-mono">
                                                    <th className="py-2 px-3 w-12">S.No</th>
                                                    <th className="py-2 px-3">Buyer</th>
                                                    <th className="py-2 px-3">Product</th>
                                                    <th className="py-2 px-3 text-right">Pouches</th>
                                                  </tr>
                                                </thead>
                                                <tbody className="divide-y divide-white/5">
                                                  {sortedList.length === 0 ? (
                                                    <tr>
                                                      <td colSpan={4} className="py-3 text-center text-zinc-500 font-mono">
                                                        No items in manifest
                                                      </td>
                                                    </tr>
                                                  ) : (
                                                    sortedList.map((row, rIdx) => (
                                                      <tr key={rIdx} className="hover:bg-white/[0.03]">
                                                        <td className="py-1.5 px-3 font-mono text-zinc-500">{rIdx + 1}</td>
                                                        <td className="py-1.5 px-3 text-zinc-300">{row.buyerName || "—"}</td>
                                                        <td className="py-1.5 px-3 text-white font-medium">{row.productName || "—"}</td>
                                                        <td className="py-1.5 px-3 text-right font-mono font-bold text-primary">
                                                          {(Number(row.pouch) || 0).toLocaleString()}
                                                        </td>
                                                      </tr>
                                                    ))
                                                  )}
                                                </tbody>
                                              </table>
                                            </div>
                                          </td>
                                        </tr>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </div>
                    );

                    if (isMobileView && typeof document !== 'undefined') {
                      return createPortal(
                        <div
                          onClick={() => {
                            setShowHistoryPopover(false);
                            setDeleteConfirm(null);
                          }}
                          className="fixed inset-0 z-[9990] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                        >
                          {historyBoxContent}
                        </div>,
                        document.body
                      );
                    }

                    return historyBoxContent;
                  })()}

                  {/* Per-Row Delete Confirmation Popover */}
                  {deleteConfirm?.item && typeof document !== 'undefined' &&
                    createPortal(
                      <div
                        ref={deleteConfirmRef}
                        style={{ top: `${deleteConfirm.top}px`, left: `${deleteConfirm.left}px`, width: '250px' }}
                        onClick={(e) => e.stopPropagation()}
                        className="fixed z-[9999] bg-[#16161c] border border-rose-500/35 rounded-xl p-3.5 shadow-2xl space-y-3 text-white"
                      >
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-white flex items-center gap-1.5">
                            <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            <span className="truncate">Delete {deleteConfirm.item.name}?</span>
                          </p>
                          <p className="text-[11px] text-zinc-400 leading-snug">
                            This permanently deletes the container from history, FG Stock, and Container Analytics.
                          </p>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={deletingHistoryId === deleteConfirm.item._id}
                            onClick={() => setDeleteConfirm(null)}
                            className="px-2.5 py-1 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5 text-[11px] font-semibold transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deletingHistoryId === deleteConfirm.item._id}
                            onClick={handleConfirmDeleteHistory}
                            className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold transition-colors disabled:opacity-50"
                          >
                            {deletingHistoryId === deleteConfirm.item._id ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>
              </div>
            </div>
          </div>

          {error ? (
            <div className="py-24 text-center">
              <p className="text-2xl font-bold text-zinc-400">No Data Entry Found</p>
              <p className="text-xs text-zinc-600 mt-2">Could not retrieve container manifests.</p>
            </div>
          ) : (
            <div>
              {loading ? (
                <Loader />
              ) : filteredAndSortedArr.length === 0 ? (
                <div className="py-20 text-center bg-white/[0.02] border border-white/10 rounded-2xl">
                  <Box className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
                  <p className="text-base font-semibold text-zinc-300">No {typeFilter !== "All" ? typeFilter : ""} Containers Found</p>
                  <p className="text-xs text-zinc-500 mt-1">Create an export or domestic container to initialize manifests.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredAndSortedArr.map((val, ind) => {
                    const totalPouches = (val.list || []).reduce(
                      (acc, item) => acc + (Number(item.pouch) || 0),
                      0
                    );
                    const targetCap = totalPouches > 0 ? totalPouches : 79200;

                    const filledCount = array.reduce(
                      (acc, obj) =>
                        acc +
                        obj.dataList
                          .filter((item) => item.container === val.name)
                          .reduce((acc, obj) => acc + obj.pouchQuantity, 0),
                      0
                    );
                    const filledPercent = targetCap > 0 ? ((filledCount / targetCap) * 100).toFixed(1) : "0.0";

                    const packedCount = array.reduce(
                      (acc, obj) =>
                        acc +
                        obj.dataList
                          .filter((item) => item.container === val.name)
                          .reduce((acc, obj) => acc + obj.pouchPacked, 0),
                      0
                    );
                    const packedPercent = targetCap > 0 ? ((packedCount / targetCap) * 100).toFixed(1) : "0.0";

                    const isComplete = Number(packedPercent) >= 100;

                    return (
                      <div
                        key={val._id || ind}
                        onClick={() => navigate(`${val._id}`)}
                        className="group cursor-pointer rounded-2xl border border-white/10 bg-[#0d0d0d]/90 hover:bg-[#141414] p-6 transition-all duration-300 backdrop-blur-xl shadow-xl hover:border-primary/40 hover:-translate-y-1 relative overflow-hidden"
                      >
                        <div className="flex items-start justify-between mb-4">
                          <div className="flex items-center gap-3">
                            <div className="p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/30 transition-colors">
                              <Box className="w-6 h-6 text-primary" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-lg font-bold text-white group-hover:text-primary transition-colors flex items-center gap-1.5">
                                  {val.name}
                                  <ArrowUpRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-primary" />
                                </h3>
                              </div>
                              <div className="flex items-center gap-1.5 mt-1">
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                                  Priority #{val.priority || 1}
                                </span>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase ${
                                  (val.type || 'Export').toLowerCase() === 'domestic'
                                    ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                                    : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                }`}>
                                  {val.type || 'Export'}
                                </span>
                                <span className="text-[11px] font-mono text-zinc-500 ml-1">ID: {val._id.slice(-6)}</span>
                              </div>
                            </div>
                          </div>

                          {isComplete ? (
                            <span className="px-2.5 py-1 rounded-full text-[12px] font-mono font-semibold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Ready
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-[12px] font-mono font-semibold uppercase bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> In Progress
                            </span>
                          )}
                        </div>

                        {/* Progress Bars */}
                        <div className="space-y-4 my-5 pt-2">
                          {/* Filling Progress */}
                          <div>
                            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                              <span className="text-zinc-400">Filling Progress:</span>
                              <span className="text-emerald-400 font-bold">{filledPercent}%</span>
                            </div>
                            <div className="w-full bg-white/5 rounded-full h-2 overflow-hidden border border-white/5">
                              <div
                                className="bg-emerald-500 h-2 rounded-full transition-all duration-500"
                                style={{ width: `${Math.min(Number(filledPercent), 100)}%` }}
                              ></div>
                            </div>
                            <div className="flex justify-between text-[13px] font-mono text-zinc-500 mt-1">
                              <span>{filledCount.toLocaleString()} Pouches</span>
                              <span>Target: {targetCap.toLocaleString()}</span>
                            </div>
                          </div>

                          {/* Dispatch Packing Progress */}
                          <div>
                            <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                              <span className="text-zinc-400">Dispatch Packed:</span>
                              <span className="text-cyan-400 font-bold">{packedPercent}%</span>
                            </div>
                            <div className="w-full bg-white/5 rounded-full h-2 overflow-hidden border border-white/5">
                              <div
                                className="bg-cyan-500 h-2 rounded-full transition-all duration-500"
                                style={{ width: `${Math.min(Number(packedPercent), 100)}%` }}
                              ></div>
                            </div>
                            <div className="flex justify-between text-[13px] font-mono text-zinc-500 mt-1">
                              <span>{packedCount.toLocaleString()} Packed</span>
                              <span>Target: {targetCap.toLocaleString()}</span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-white/5 flex items-center justify-between text-xs font-mono text-zinc-500 group-hover:text-zinc-300 transition-colors">
                          <span>Inspect Manifest Ledger ({val.list?.length || 0} SKUs)</span>
                          <span className="text-primary font-bold">→</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </PageTransition>
  );
};

export default ContainerList;
