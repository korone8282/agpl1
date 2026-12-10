import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { DATA_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import PageTransition from '../PageTransition';
import { toast } from 'react-toastify';
import {
  Search,
  Plus,
  X,
  ChevronDown,
  ChevronRight,
  GitCompare,
  ArrowLeft,
  Trash2,
  Layers
} from 'lucide-react';

const formatDateDMY = (dateKey) => {
  if (!dateKey || !dateKey.includes('-')) return dateKey || '—';
  const [y, m, d] = dateKey.split('-');
  return `${d}-${m}-${y}`;
};

const PouchMatch = () => {
  const navigate = useNavigate();
  const { userinfo } = useSelector((state) => state.auth);

  const [inputValue, setInputValue] = useState('');
  const [batchCodes, setBatchCodes] = useState([]);
  const [rows, setRows] = useState([]);
  const [notFoundCodes, setNotFoundCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [expandedKey, setExpandedKey] = useState(null);
  const [sortDesc, setSortDesc] = useState(false);
  const [allSuggestions, setAllSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const inputRef = useRef(null);
  const searchBoxRef = useRef(null);

  useEffect(() => {
    let active = true;
    const fetchSuggestions = async () => {
      try {
        const res = await apiConnector(
          `${DATA_URL}/pouch-match/suggestions`,
          'GET',
          null,
          { Authorization: `Bearer ${userinfo?.token}` }
        );
        if (active && res?.data?.success && Array.isArray(res.data.data)) {
          setAllSuggestions(res.data.data);
        }
      } catch (err) {
        console.error('Failed to load batch suggestions:', err);
      }
    };
    fetchSuggestions();
    return () => {
      active = false;
    };
  }, [userinfo?.token]);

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

  const filteredSuggestions = useMemo(() => {
    const addedSet = new Set(batchCodes.map((c) => c.toLowerCase()));
    const q = inputValue.trim().toLowerCase();

    const available = allSuggestions.filter(
      (s) => s.batchCode && !addedSet.has(s.batchCode.toLowerCase())
    );

    if (!q) {
      return available.slice(0, 25);
    }

    const startsWith = [];
    const batchIncludes = [];
    const metaIncludes = [];

    for (const s of available) {
      const codeLow = s.batchCode.toLowerCase();
      const prodLow = (s.productName || '').toLowerCase();
      const buyerLow = (s.buyerName || '').toLowerCase();

      if (codeLow.startsWith(q)) {
        startsWith.push(s);
      } else if (codeLow.includes(q)) {
        batchIncludes.push(s);
      } else if (prodLow.includes(q) || buyerLow.includes(q)) {
        metaIncludes.push(s);
      }
    }

    return [...startsWith, ...batchIncludes, ...metaIncludes].slice(0, 25);
  }, [allSuggestions, batchCodes, inputValue]);

  const parseTokens = (text) =>
    String(text || '')
      .split(/[\s,;\n\r\t]+/)
      .map((t) => t.trim())
      .filter(Boolean);

  const mergeUniqueCodes = (existing, incoming) => {
    const seen = new Set(existing.map((c) => c.toLowerCase()));
    const next = [...existing];
    incoming.forEach((tok) => {
      const low = tok.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        next.push(tok);
      }
    });
    return next;
  };

  const fetchPouchMatch = async (codesToQuery) => {
    if (!codesToQuery || codesToQuery.length === 0) {
      setRows([]);
      setNotFoundCodes([]);
      setHasSearched(false);
      setExpandedKey(null);
      return;
    }

    try {
      setLoading(true);
      setHasSearched(true);
      const res = await apiConnector(
        `${DATA_URL}/pouch-match`,
        'POST',
        { batchCodes: codesToQuery },
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res?.data?.success) {
        setRows(res.data.data || []);
        setNotFoundCodes(res.data.notFoundCodes || []);
      } else {
        setRows([]);
        setNotFoundCodes([]);
      }
    } catch (err) {
      console.error('Pouch Match error:', err);
      toast.error(err?.response?.data?.message || 'Failed to fetch pouch match data');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPouchMatch(batchCodes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchCodes]);

  const handlePickSuggestion = (code) => {
    if (!code) return;
    setBatchCodes((prev) => mergeUniqueCodes(prev, [code]));
    setInputValue('');
    setHighlightIdx(-1);
    inputRef.current?.focus();
  };

  const handleAddInputTokens = () => {
    const tokens = parseTokens(inputValue);
    if (tokens.length === 0) return;
    setBatchCodes((prev) => mergeUniqueCodes(prev, tokens));
    setInputValue('');
    setHighlightIdx(-1);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setShowSuggestions(true);
      if (filteredSuggestions.length > 0) {
        setHighlightIdx((prev) => (prev + 1) % filteredSuggestions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setShowSuggestions(true);
      if (filteredSuggestions.length > 0) {
        setHighlightIdx((prev) =>
          prev <= 0 ? filteredSuggestions.length - 1 : prev - 1
        );
      }
      return;
    }
    if (e.key === 'Escape') {
      setShowSuggestions(false);
      setHighlightIdx(-1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (showSuggestions && highlightIdx >= 0 && filteredSuggestions[highlightIdx]) {
        handlePickSuggestion(filteredSuggestions[highlightIdx].batchCode);
      } else {
        handleAddInputTokens();
      }
      return;
    }
    if (e.key === ',') {
      e.preventDefault();
      handleAddInputTokens();
    } else if (e.key === 'Backspace' && !inputValue && batchCodes.length > 0) {
      setBatchCodes((prev) => prev.slice(0, -1));
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData.getData('text');
    const tokens = parseTokens(pasted);
    if (tokens.length > 1) {
      e.preventDefault();
      setBatchCodes((prev) => mergeUniqueCodes(prev, tokens));
      setInputValue('');
    }
  };

  const handleRemoveCode = (codeToRemove) => {
    setBatchCodes((prev) => prev.filter((c) => c !== codeToRemove));
  };

  const handleClearAll = () => {
    setBatchCodes([]);
    setInputValue('');
    setRows([]);
    setNotFoundCodes([]);
    setHasSearched(false);
    setExpandedKey(null);
    inputRef.current?.focus();
  };

  const handleSearchClick = () => {
    const pendingTokens = parseTokens(inputValue);
    if (pendingTokens.length > 0) {
      const merged = mergeUniqueCodes(batchCodes, pendingTokens);
      setBatchCodes(merged);
      setInputValue('');
    } else if (batchCodes.length > 0) {
      fetchPouchMatch(batchCodes);
    } else {
      toast.warn('Please enter at least one batch code');
    }
  };

  const totals = rows.reduce(
    (acc, r) => ({
      pouchFilled: acc.pouchFilled + (Number(r.pouchFilled) || 0),
      pouchWasted: acc.pouchWasted + (Number(r.pouchWasted) || 0),
      pouchPacked: acc.pouchPacked + (Number(r.pouchPacked) || 0),
      pouchLeaked: acc.pouchLeaked + (Number(r.pouchLeaked) || 0),
      xRay: acc.xRay + (Number(r.xRay) || 0),
      difference: acc.difference + (Number(r.difference) || 0),
    }),
    { pouchFilled: 0, pouchWasted: 0, pouchPacked: 0, pouchLeaked: 0, xRay: 0, difference: 0 }
  );

  return (
    <PageTransition>
      <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
        <div className="w-full space-y-6 text-start">
          {/* Back Button */}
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
                  Inventory Reconciliation
                </span>
                <span className="text-zinc-500 text-xs font-mono">• Cross-Date Batch Audit</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <GitCompare className="w-7 h-7 text-primary" />
                Pouch Match
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                Match batch codes across all dates — compare Filling (filled &amp; empty pouch waste) against Dispatch (packed, leaked &amp; X-Ray). Click any row for date-wise breakdown.
              </p>
            </div>
          </div>

          {/* Multi-Batch Search Bar */}
          <div className="relative z-30 rounded-2xl border border-white/10 bg-[#0d0d0d]/90 p-4 sm:p-5 space-y-3 shadow-xl backdrop-blur-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-primary" />
                Add Multiple Batch Codes
                {batchCodes.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-primary/15 text-primary border border-primary/30">
                    {batchCodes.length} added
                  </span>
                )}
              </label>
              <span className="text-[11px] text-zinc-500 font-mono">
                Press Enter / Comma to add &bull; Paste multiple codes from Excel
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {/* Tag / Chip Input Box + Live Batch Suggestions */}
              <div ref={searchBoxRef} className="relative flex-1">
                <div
                  onClick={() => {
                    inputRef.current?.focus();
                    setShowSuggestions(true);
                  }}
                  className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-black border border-white/15 focus-within:border-primary flex flex-wrap items-center gap-2 cursor-text transition-colors"
                >
                  {batchCodes.map((code) => (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/15 border border-primary/40 text-primary text-xs font-mono font-semibold"
                    >
                      <span>{code}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveCode(code);
                        }}
                        className="text-primary/80 hover:text-white transition-colors"
                        title={`Remove ${code}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}

                  <input
                    ref={inputRef}
                    type="text"
                    autoComplete="off"
                    value={inputValue}
                    onFocus={() => setShowSuggestions(true)}
                    onChange={(e) => {
                      setInputValue(e.target.value);
                      setShowSuggestions(true);
                      setHighlightIdx(-1);
                    }}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder={
                      batchCodes.length === 0
                        ? 'Type or paste batch codes (e.g. AG26L01, B101)...'
                        : 'Add another batch code...'
                    }
                    className="flex-1 min-w-[180px] bg-transparent text-white text-xs sm:text-sm font-mono placeholder-zinc-600 focus:outline-none py-0.5"
                  />
                </div>

                {showSuggestions && filteredSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5">
                    {filteredSuggestions.map((s, idx) => {
                      const isHighlighted = idx === highlightIdx;
                      return (
                        <button
                          key={s.batchCode}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handlePickSuggestion(s.batchCode);
                          }}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                            isHighlighted ? 'bg-primary/15 text-white' : 'hover:bg-white/5 text-zinc-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-primary">
                                {s.batchCode}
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
                            {s.hasFilling && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                                F: {s.pouchFilled.toLocaleString()}
                              </span>
                            )}
                            {s.hasDispatch && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                                P: {s.pouchPacked.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAddInputTokens}
                  className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
                  title="Add typed batch code(s)"
                >
                  <Plus className="w-4 h-4 text-primary" />
                  Add
                </button>

                <button
                  type="button"
                  onClick={handleSearchClick}
                  disabled={loading}
                  className="px-4 py-2.5 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                >
                  <Search className="w-4 h-4" />
                  {loading ? 'Matching...' : 'Match'}
                </button>

                {(batchCodes.length > 0 || inputValue) && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="px-3 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center gap-1.5 transition-all"
                    title="Clear all batch codes"
                  >
                    <Trash2 className="w-4 h-4" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            {notFoundCodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="text-amber-400 font-semibold">No entries found for:</span>
                {notFoundCodes.map((nf) => (
                  <span
                    key={nf}
                    className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono text-[11px]"
                  >
                    {nf}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Results Table */}
          {loading ? (
            <Loader />
          ) : !hasSearched ? (
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/70 p-14 text-center space-y-2">
              <GitCompare className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
              <p className="text-base font-bold text-zinc-300">Enter Batch Codes to Match Pouches</p>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Add one or multiple batch codes above to reconcile Pouch Filled, Empty Pouch Waste, Pouch Packed, Leaked, and X-Ray rejections across all dates.
              </p>
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/70 p-14 text-center space-y-2">
              <p className="text-lg font-bold text-zinc-400">No Matching Records Found</p>
              <p className="text-xs text-zinc-500">
                None of the entered batch codes were found in Filling or Dispatch logs across any date.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl backdrop-blur-xl">
              <div className="overflow-x-auto max-h-[46rem]">
                <Table>
                  <TableHeader className="sticky top-0 z-20 bg-[#141414] border-b border-white/10 shadow-lg">
                    <TableRow className="bg-[#141414] hover:bg-[#141414] border-b border-white/10">
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5 w-14">S.No</TableHead>
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Buyer Name</TableHead>
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Product Name</TableHead>
                      <TableHead className="bg-[#141414] text-primary text-xs font-mono py-3.5">Batch Code</TableHead>
                      <TableHead className="bg-[#141414] text-emerald-400 text-xs font-mono py-3.5 text-right">Pouch Filled</TableHead>
                      <TableHead className="bg-[#141414] text-amber-400 text-xs font-mono py-3.5 text-right" title="Empty pouch wastage (count, not wastage in kg)">
                        Pouch Wasted
                      </TableHead>
                      <TableHead className="bg-[#141414] text-cyan-400 text-xs font-mono py-3.5 text-right">Pouch Packed</TableHead>
                      <TableHead className="bg-[#141414] text-rose-400 text-xs font-mono py-3.5 text-right">Pouch Leaked</TableHead>
                      <TableHead className="bg-[#141414] text-orange-400 text-xs font-mono py-3.5 text-right">X-Ray</TableHead>
                      <TableHead
                        className="bg-[#141414] text-white text-xs font-mono py-3.5 text-right"
                        title="Difference = Pouch Filled - (Pouch Packed + Pouch Leaked + X-Ray)"
                      >
                        Difference
                      </TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {rows.map((row, idx) => {
                      const isExpanded = expandedKey === row.key;
                      const diff = Number(row.difference) || 0;
                      const fillingEntriesCount = (row.entries || []).filter((e) => e.section === 'Filling').length;
                      const dispatchEntriesCount = (row.entries || []).filter((e) => e.section === 'Dispatch').length;
                      const sortedEntries = sortDesc
                        ? [...(row.entries || [])].reverse()
                        : (row.entries || []);

                      return (
                        <React.Fragment key={row.key}>
                          <TableRow
                            onClick={() => setExpandedKey(isExpanded ? null : row.key)}
                            className={`cursor-pointer border-b border-white/10 transition-colors ${
                              isExpanded
                                ? 'bg-primary/10 hover:bg-primary/15'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            <TableCell className="font-mono text-xs text-zinc-400 py-3.5">
                              <div className="flex items-center gap-1.5">
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4 text-primary shrink-0" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                                )}
                                <span>{idx + 1}</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-zinc-200 font-medium py-3.5">
                              {row.buyerName || '—'}
                            </TableCell>
                            <TableCell className="text-xs text-white font-bold py-3.5">
                              <div className="flex items-center gap-2">
                                <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
                                <span>{row.productName || '—'}</span>
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-primary font-bold py-3.5">
                              {row.batch}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-emerald-400 font-bold py-3.5 text-right">
                              {(row.pouchFilled || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-amber-400 py-3.5 text-right">
                              {(row.pouchWasted || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-cyan-400 font-bold py-3.5 text-right">
                              {(row.pouchPacked || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-rose-400 py-3.5 text-right">
                              {(row.pouchLeaked || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-orange-400 py-3.5 text-right">
                              {(row.xRay || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs font-bold py-3.5 text-right">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border ${
                                  diff === 0
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : diff > 0
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                }`}
                              >
                                {diff > 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}
                              </span>
                            </TableCell>
                          </TableRow>

                          {/* Accordion Breakdown: Individual Filling & Dispatch (Packed) Rows Across All Dates */}
                          {isExpanded && (
                            <TableRow className="bg-black/75 hover:bg-black/75 border-b border-white/10">
                              <TableCell colSpan={10} className="p-0">
                                <div className="px-4 sm:px-6 py-4 bg-[#0a0a0a] border-l-2 border-primary">
                                  <div className="text-xs font-mono text-zinc-400 mb-3 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-white">
                                        All-Dates Individual Breakdown — Batch #{row.batch}
                                      </span>
                                      <span className="text-zinc-600">&bull;</span>
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px]">
                                        {fillingEntriesCount} Filling row{fillingEntriesCount === 1 ? '' : 's'}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-[11px]">
                                        {dispatchEntriesCount} Dispatch (Packed) row{dispatchEntriesCount === 1 ? '' : 's'}
                                      </span>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSortDesc(!sortDesc);
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-white/10 hover:border-primary/50 text-[11px] text-zinc-300 hover:text-white bg-white/5 transition-all"
                                    >
                                      {sortDesc ? 'Newest First ▼' : 'Oldest First ▲'}
                                    </button>
                                  </div>

                                  <div className="rounded-xl border border-white/10 overflow-x-auto">
                                    <Table>
                                      <TableHeader>
                                        <TableRow className="bg-white/5 border-b border-white/10 hover:bg-white/5">
                                          <TableHead className="text-zinc-400 font-mono text-[12px] py-2">Date</TableHead>
                                          <TableHead className="text-zinc-400 font-mono text-[12px] py-2">Shift</TableHead>
                                          <TableHead className="text-zinc-400 font-mono text-[12px] py-2">Type</TableHead>
                                          <TableHead className="text-zinc-400 font-mono text-[12px] py-2">Container</TableHead>
                                          <TableHead className="text-zinc-400 font-mono text-[12px] py-2 text-right">Pack Size (Kg)</TableHead>
                                          <TableHead className="text-emerald-400 font-mono text-[12px] py-2 text-right">Pouch Filled</TableHead>
                                          <TableHead className="text-amber-400 font-mono text-[12px] py-2 text-right">Pouch Wasted</TableHead>
                                          <TableHead className="text-cyan-400 font-mono text-[12px] py-2 text-right">Pouch Packed</TableHead>
                                          <TableHead className="text-rose-400 font-mono text-[12px] py-2 text-right">Pouch Leaked</TableHead>
                                          <TableHead className="text-orange-400 font-mono text-[12px] py-2 text-right">X-Ray</TableHead>
                                          <TableHead className="text-zinc-300 font-mono text-[12px] py-2 text-right">Boxes</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {sortedEntries.map((entry) => {
                                          const isFilling = entry.section === 'Filling';
                                          return (
                                            <TableRow
                                              key={entry.id}
                                              className={`border-b border-white/5 ${
                                                isFilling
                                                  ? 'bg-emerald-500/[0.03] hover:bg-emerald-500/[0.07]'
                                                  : 'bg-cyan-500/[0.03] hover:bg-cyan-500/[0.07]'
                                              }`}
                                            >
                                              <TableCell className="font-mono text-xs text-zinc-200 py-2 whitespace-nowrap">
                                                ↳ {formatDateDMY(entry.dateKey)}
                                              </TableCell>
                                              <TableCell className="font-mono text-[11px] text-zinc-400 py-2">
                                                {entry.dayTime || 'Day'}
                                              </TableCell>
                                              <TableCell className="py-2">
                                                <span
                                                  className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                                    isFilling
                                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                      : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                                  }`}
                                                >
                                                  {isFilling ? 'Pouch Filled' : 'Pouch Packed'}
                                                </span>
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-zinc-400 py-2">
                                                {entry.container || '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-zinc-300 py-2 text-right">
                                                {entry.packSize !== '' && entry.packSize !== undefined && entry.packSize !== null
                                                  ? entry.packSize
                                                  : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-emerald-400 font-semibold py-2 text-right">
                                                {isFilling ? (entry.pouchFilled || 0).toLocaleString() : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-amber-400 py-2 text-right">
                                                {isFilling ? (entry.pouchWasted || 0).toLocaleString() : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-cyan-400 font-semibold py-2 text-right">
                                                {!isFilling ? (entry.pouchPacked || 0).toLocaleString() : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-rose-400 py-2 text-right">
                                                {!isFilling ? (entry.pouchLeaked || 0).toLocaleString() : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-orange-400 py-2 text-right">
                                                {!isFilling ? (entry.xRay || 0).toLocaleString() : '—'}
                                              </TableCell>
                                              <TableCell className="font-mono text-xs text-zinc-200 py-2 text-right">
                                                {!isFilling ? (entry.box || 0).toLocaleString() : '—'}
                                              </TableCell>
                                            </TableRow>
                                          );
                                        })}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Summary Total Row */}
                    <TableRow className="font-mono text-xs font-bold bg-[#141414] border-t-2 border-white/20 text-white hover:bg-[#141414]">
                      <TableCell colSpan={4} className="text-primary py-4 uppercase">
                        Total ({rows.length} Batch{rows.length === 1 ? '' : 'es'}):
                      </TableCell>
                      <TableCell className="text-emerald-400 py-4 text-right">
                        {totals.pouchFilled.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-amber-400 py-4 text-right">
                        {totals.pouchWasted.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-cyan-400 py-4 text-right">
                        {totals.pouchPacked.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-rose-400 py-4 text-right">
                        {totals.pouchLeaked.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-orange-400 py-4 text-right">
                        {totals.xRay.toLocaleString()}
                      </TableCell>
                      <TableCell className="py-4 text-right">
                        <span
                          className={
                            totals.difference === 0
                              ? 'text-emerald-400'
                              : totals.difference > 0
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {totals.difference > 0
                            ? `+${totals.difference.toLocaleString()}`
                            : totals.difference.toLocaleString()}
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

export default PouchMatch;
