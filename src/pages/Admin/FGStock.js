import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { DATA_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import PageTransition from '../PageTransition';
import { toast } from 'react-toastify';
import {
  ArrowLeft,
  PackageCheck,
  Search,
  X,
  Calendar,
  RefreshCw,
  Layers
} from 'lucide-react';

const formatDateDMY = (dateKey) => {
  if (!dateKey || !dateKey.includes('-')) return dateKey || '—';
  const [y, m, d] = dateKey.split('-');
  return `${d}-${m}-${y}`;
};

const toIsoDate = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const FGStock = () => {
  const navigate = useNavigate();
  const { userinfo } = useSelector((state) => state.auth);

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [batchQuery, setBatchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [selectedBuyer, setSelectedBuyer] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('');
  const [timelinePreset, setTimelinePreset] = useState('ALL'); // 'ALL' | '7D' | '30D' | 'MONTH' | 'CUSTOM'
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const searchBoxRef = useRef(null);

  const fetchFGStock = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiConnector(
        `${DATA_URL}/fg-stock`,
        'GET',
        null,
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res?.data?.success) {
        setRows(res.data.data || []);
      } else {
        setRows([]);
      }
    } catch (err) {
      console.error('FG Stock fetch error:', err);
      toast.error(err?.response?.data?.message || 'Failed to load FG stock data');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [userinfo?.token]);

  useEffect(() => {
    fetchFGStock();
  }, [fetchFGStock]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setShowSuggestions(false);
        setHighlightIdx(-1);
      }
    };
    if (showSuggestions) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showSuggestions]);

  const handleApplyTimelinePreset = (preset) => {
    setTimelinePreset(preset);
    const today = new Date();
    const todayStr = toIsoDate(today);

    if (preset === 'ALL') {
      setStartDate('');
      setEndDate('');
    } else if (preset === '7D') {
      const d = new Date(today);
      d.setDate(d.getDate() - 6);
      setStartDate(toIsoDate(d));
      setEndDate(todayStr);
    } else if (preset === '30D') {
      const d = new Date(today);
      d.setDate(d.getDate() - 29);
      setStartDate(toIsoDate(d));
      setEndDate(todayStr);
    } else if (preset === 'MONTH') {
      const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      setStartDate(toIsoDate(firstOfMonth));
      setEndDate(todayStr);
    }
  };

  // Distinct Buyers & Products derived from loaded stock rows
  const buyers = useMemo(() => {
    const set = new Set();
    rows.forEach((r) => {
      if (r.buyerName) set.add(r.buyerName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const products = useMemo(() => {
    const set = new Set();
    const bLow = selectedBuyer.trim().toLowerCase();
    rows.forEach((r) => {
      if (bLow && (r.buyerName || '').trim().toLowerCase() !== bLow) return;
      if (r.productName) set.add(r.productName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows, selectedBuyer]);

  // Suggestions for Batch Code search bar (respecting active Buyer/Product/Timeline filters)
  const batchSuggestions = useMemo(() => {
    const q = batchQuery.trim().toLowerCase();
    const bLow = selectedBuyer.trim().toLowerCase();
    const pLow = selectedProduct.trim().toLowerCase();

    const scoped = rows.filter((r) => {
      if (bLow && (r.buyerName || '').trim().toLowerCase() !== bLow) return false;
      if (pLow && (r.productName || '').trim().toLowerCase() !== pLow) return false;
      if (startDate || endDate) {
        const rowDates = r.dates && r.dates.length > 0 ? r.dates : [r.latestDate].filter(Boolean);
        const matchesDate = rowDates.some((dt) => {
          if (startDate && dt < startDate) return false;
          if (endDate && dt > endDate) return false;
          return true;
        });
        if (!matchesDate) return false;
      }
      return true;
    });

    if (!q) {
      return scoped.slice(0, 25);
    }

    const startsWith = [];
    const includesCode = [];
    const includesMeta = [];

    for (const r of scoped) {
      const codeLow = (r.batch || '').toLowerCase();
      const prodLow = (r.productName || '').toLowerCase();
      const buyLow = (r.buyerName || '').toLowerCase();
      if (codeLow.startsWith(q)) {
        startsWith.push(r);
      } else if (codeLow.includes(q)) {
        includesCode.push(r);
      } else if (prodLow.includes(q) || buyLow.includes(q)) {
        includesMeta.push(r);
      }
    }

    return [...startsWith, ...includesCode, ...includesMeta].slice(0, 25);
  }, [rows, batchQuery, selectedBuyer, selectedProduct, startDate, endDate]);

  // Filtered table rows
  const filteredRows = useMemo(() => {
    const q = batchQuery.trim().toLowerCase();
    const bLow = selectedBuyer.trim().toLowerCase();
    const pLow = selectedProduct.trim().toLowerCase();

    return rows.filter((r) => {
      if (bLow && (r.buyerName || '').trim().toLowerCase() !== bLow) return false;
      if (pLow && (r.productName || '').trim().toLowerCase() !== pLow) return false;
      if (q) {
        const codeLow = (r.batch || '').toLowerCase();
        const prodLow = (r.productName || '').toLowerCase();
        const buyLow = (r.buyerName || '').toLowerCase();
        if (!codeLow.includes(q) && !prodLow.includes(q) && !buyLow.includes(q)) {
          return false;
        }
      }
      if (startDate || endDate) {
        const rowDates = r.dates && r.dates.length > 0 ? r.dates : [r.latestDate].filter(Boolean);
        const matchesDate = rowDates.some((dt) => {
          if (startDate && dt < startDate) return false;
          if (endDate && dt > endDate) return false;
          return true;
        });
        if (!matchesDate) return false;
      }
      return true;
    });
  }, [rows, batchQuery, selectedBuyer, selectedProduct, startDate, endDate]);

  const totals = useMemo(
    () =>
      filteredRows.reduce(
        (acc, r) => {
          const leakedTotal =
            r.pouchLeakedTotal !== undefined
              ? Number(r.pouchLeakedTotal) || 0
              : (Number(r.pouchLeaked) || 0) + (Number(r.xRay) || 0);
          const rem =
            r.remainingStock !== undefined
              ? Number(r.remainingStock) || 0
              : Number(r.dueStock) || 0;
          return {
            pouchFilled: acc.pouchFilled + (Number(r.pouchFilled) || 0),
            pouchDispatched: acc.pouchDispatched + (Number(r.pouchDispatched) || 0),
            pouchLeakedTotal: acc.pouchLeakedTotal + leakedTotal,
            remainingStock: acc.remainingStock + rem
          };
        },
        { pouchFilled: 0, pouchDispatched: 0, pouchLeakedTotal: 0, remainingStock: 0 }
      ),
    [filteredRows]
  );

  const hasActiveFilters = Boolean(batchQuery || selectedBuyer || selectedProduct || startDate || endDate);

  const handleClearFilters = () => {
    setBatchQuery('');
    setSelectedBuyer('');
    setSelectedProduct('');
    setTimelinePreset('ALL');
    setStartDate('');
    setEndDate('');
    setShowSuggestions(false);
    setHighlightIdx(-1);
  };

  return (
    <PageTransition>
      <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
        <div className="w-full space-y-6 text-start">
          {/* Back to Dashboard */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 hover:text-white transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 text-primary group-hover:-translate-x-1 transition-transform" />
            Back to Dashboard
          </button>

          {/* Header */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                  Finished Goods Inventory
                </span>
                <span className="text-zinc-500 text-xs font-mono">• Batch-Wise FG Reconciliation</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <PackageCheck className="w-7 h-7 text-primary" />
                FG Stock
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                Batch-wise FG reconciliation for dispatched containers — Pouch Filled, Pouch Dispatched, Pouch Leaked (Leaked + X-Ray), and Remaining Stock.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchFGStock}
                disabled={loading}
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-primary/40 text-zinc-300 hover:text-primary transition-all disabled:opacity-40"
                title="Refresh FG Stock"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="relative z-30 rounded-2xl border border-white/10 bg-[#0d0d0d]/90 p-4 sm:p-5 space-y-4 shadow-xl backdrop-blur-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Batch Code Search Bar with Suggestions */}
              <div ref={searchBoxRef} className="relative sm:col-span-2 lg:col-span-2">
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Search Batch Code
                </label>
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    value={batchQuery}
                    onFocus={() => setShowSuggestions(true)}
                    onChange={(e) => {
                      setBatchQuery(e.target.value);
                      setShowSuggestions(true);
                      setHighlightIdx(-1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setShowSuggestions(true);
                        if (batchSuggestions.length > 0) {
                          setHighlightIdx((prev) => (prev + 1) % batchSuggestions.length);
                        }
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setShowSuggestions(true);
                        if (batchSuggestions.length > 0) {
                          setHighlightIdx((prev) =>
                            prev <= 0 ? batchSuggestions.length - 1 : prev - 1
                          );
                        }
                      } else if (e.key === 'Enter') {
                        if (showSuggestions && highlightIdx >= 0 && batchSuggestions[highlightIdx]) {
                          e.preventDefault();
                          setBatchQuery(batchSuggestions[highlightIdx].batch);
                          setShowSuggestions(false);
                          setHighlightIdx(-1);
                        }
                      } else if (e.key === 'Escape') {
                        setShowSuggestions(false);
                        setHighlightIdx(-1);
                      }
                    }}
                    placeholder="Type batch code (e.g. AG26L01)..."
                    className="w-full h-[38px] bg-black border border-white/15 rounded-xl pl-9 pr-8 text-xs sm:text-sm font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                  />
                  {batchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setBatchQuery('');
                        setHighlightIdx(-1);
                      }}
                      className="absolute right-2.5 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {showSuggestions && batchSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5">
                    {batchSuggestions.map((s, idx) => {
                      const isHighlighted = idx === highlightIdx;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setBatchQuery(s.batch);
                            setShowSuggestions(false);
                            setHighlightIdx(-1);
                          }}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                            isHighlighted ? 'bg-primary/15 text-white' : 'hover:bg-white/5 text-zinc-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-primary">
                                {s.batch}
                              </span>
                              {s.latestDate && (
                                <span className="text-[10px] font-mono text-zinc-500">
                                  {formatDateDMY(s.latestDate)}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {s.productName || '—'}
                              {s.buyerName ? ` • ${s.buyerName}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                              F: {(s.pouchFilled || 0).toLocaleString()}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                              D: {(s.pouchDispatched || 0).toLocaleString()}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300">
                              L: {((s.pouchLeakedTotal !== undefined ? s.pouchLeakedTotal : (s.pouchLeaked || 0) + (s.xRay || 0)) || 0).toLocaleString()}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                              Rem: {(s.remainingStock ?? s.dueStock ?? 0).toLocaleString()}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Buyer Filter */}
              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Buyer Filter
                </label>
                <select
                  value={selectedBuyer}
                  onChange={(e) => {
                    setSelectedBuyer(e.target.value);
                    setSelectedProduct('');
                  }}
                  className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-primary"
                >
                  <option value="">All Buyers ({buyers.length})</option>
                  {buyers.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              {/* Product Filter */}
              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Product Filter
                </label>
                <select
                  value={selectedProduct}
                  onChange={(e) => setSelectedProduct(e.target.value)}
                  className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-primary"
                >
                  <option value="">All Products ({products.length})</option>
                  {products.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Timeline Filter Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase text-zinc-400 flex items-center gap-1.5 mr-1">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  Timeline:
                </span>
                {[
                  { id: 'ALL', label: 'All Time' },
                  { id: '7D', label: 'Last 7 Days' },
                  { id: '30D', label: 'Last 30 Days' },
                  { id: 'MONTH', label: 'This Month' }
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyTimelinePreset(p.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      timelinePreset === p.id
                        ? 'bg-primary text-black font-bold shadow-sm shadow-primary/20'
                        : 'bg-white/5 border border-white/10 text-zinc-400 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 bg-black border border-white/15 px-3 py-1 rounded-xl">
                  <span className="text-[11px] text-zinc-500 font-mono uppercase">From:</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setTimelinePreset(e.target.value || endDate ? 'CUSTOM' : 'ALL');
                    }}
                    className="bg-transparent border-0 text-white text-xs font-mono focus:outline-none cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-2 bg-black border border-white/15 px-3 py-1 rounded-xl">
                  <span className="text-[11px] text-zinc-500 font-mono uppercase">To:</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setTimelinePreset(startDate || e.target.value ? 'CUSTOM' : 'ALL');
                    }}
                    className="bg-transparent border-0 text-white text-xs font-mono focus:outline-none cursor-pointer"
                  />
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-semibold transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* FG Stock Table */}
          {loading ? (
            <Loader />
          ) : filteredRows.length === 0 ? (
            <div className="relative z-10 rounded-2xl border border-white/10 bg-[#0d0d0d]/70 p-14 text-center space-y-2">
              <PackageCheck className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
              <p className="text-base font-bold text-zinc-300">No FG Stock Records Found</p>
              <p className="text-xs text-zinc-500">
                No batches from dispatched containers match the active search or filter criteria.
              </p>
            </div>
          ) : (
            <div className="relative z-10 rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl backdrop-blur-xl">
              <div className="overflow-x-auto max-h-[46rem]">
                <Table>
                  <TableHeader className="sticky top-0 z-20 bg-[#141414] border-b border-white/10 shadow-lg">
                    <TableRow className="bg-[#141414] hover:bg-[#141414] border-b border-white/10">
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5 w-14">S.No</TableHead>
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Buyer Name</TableHead>
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Product Name</TableHead>
                      <TableHead className="bg-[#141414] text-primary text-xs font-mono py-3.5">Batch Code</TableHead>
                      <TableHead className="bg-[#141414] text-emerald-400 text-xs font-mono py-3.5 text-right">Pouch Filled</TableHead>
                      <TableHead className="bg-[#141414] text-cyan-400 text-xs font-mono py-3.5 text-right">Pouch Dispatched</TableHead>
                      <TableHead
                        className="bg-[#141414] text-rose-400 text-xs font-mono py-3.5 text-right"
                        title="Pouch Leaked + X-Ray Rejections"
                      >
                        Pouch Leaked
                      </TableHead>
                      <TableHead
                        className="bg-[#141414] text-amber-400 text-xs font-mono py-3.5 text-right"
                        title="Remaining Stock = Pouch Filled − (Pouch Dispatched + Pouch Leaked + X-Ray)"
                      >
                        Remaining Stock
                      </TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {filteredRows.map((row, idx) => {
                      const leakedTotal =
                        row.pouchLeakedTotal !== undefined
                          ? Number(row.pouchLeakedTotal) || 0
                          : (Number(row.pouchLeaked) || 0) + (Number(row.xRay) || 0);
                      const rem =
                        row.remainingStock !== undefined
                          ? Number(row.remainingStock) || 0
                          : Number(row.dueStock) || 0;
                      const leakBreakdown = `Leaked: ${(row.pouchLeaked || 0).toLocaleString()} | X-Ray: ${(row.xRay || 0).toLocaleString()}`;
                      return (
                        <TableRow
                          key={row.key}
                          className="hover:bg-white/[0.03] border-b border-white/5 transition-colors"
                        >
                          <TableCell className="font-mono text-xs text-zinc-500 py-3">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="text-xs text-zinc-300 font-medium py-3">
                            {row.buyerName || '—'}
                          </TableCell>
                          <TableCell className="text-xs text-white font-semibold py-3">
                            <div className="flex items-center gap-2">
                              <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
                              <span>{row.productName || '—'}</span>
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-primary font-bold py-3">
                            {row.batch}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-emerald-400 font-bold py-3 text-right">
                            {(row.pouchFilled || 0).toLocaleString()}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-cyan-400 font-bold py-3 text-right">
                            {(row.pouchDispatched || 0).toLocaleString()}
                          </TableCell>
                          <TableCell
                            className="font-mono text-xs text-rose-400 font-bold py-3 text-right"
                            title={leakBreakdown}
                          >
                            {leakedTotal.toLocaleString()}
                          </TableCell>
                          <TableCell
                            className="font-mono text-xs font-bold py-3 text-right"
                            title={`Filled (${(row.pouchFilled || 0).toLocaleString()}) − Dispatched (${(row.pouchDispatched || 0).toLocaleString()}) − Leaked+X-Ray (${leakedTotal.toLocaleString()})`}
                          >
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border ${
                                rem === 0
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : rem > 0
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              }`}
                            >
                              {rem.toLocaleString()}
                            </span>
                          </TableCell>
                        </TableRow>
                      );
                    })}

                    {/* Summary Total Row */}
                    <TableRow className="font-mono text-xs font-bold bg-[#141414] border-t-2 border-white/20 text-white hover:bg-[#141414]">
                      <TableCell colSpan={4} className="text-primary py-4 uppercase">
                        Total ({filteredRows.length} Batch{filteredRows.length === 1 ? '' : 'es'}):
                      </TableCell>
                      <TableCell className="text-emerald-400 py-4 text-right">
                        {totals.pouchFilled.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-cyan-400 py-4 text-right">
                        {totals.pouchDispatched.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-rose-400 py-4 text-right">
                        {totals.pouchLeakedTotal.toLocaleString()}
                      </TableCell>
                      <TableCell className="py-4 text-right">
                        <span
                          className={
                            totals.remainingStock === 0
                              ? 'text-emerald-400'
                              : totals.remainingStock > 0
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {totals.remainingStock.toLocaleString()}
                        </span>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      </div>
    </PageTransition>
  );
};

export default FGStock;
