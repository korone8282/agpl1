import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { EXPORT_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import PageTransition from '../PageTransition';
import { toast } from 'react-toastify';
import {
  ArrowLeft,
  Container as ContainerIcon,
  Search,
  X,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Calendar,
  Layers,
  GitCompareArrows,
  BarChart3
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  Legend
} from 'recharts';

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

const formatDateDMY = (isoStr) => {
  if (!isoStr || !isoStr.includes('-')) return '—';
  const [y, m, d] = isoStr.split('-');
  return `${d}-${m}-${y}`;
};

const formatKg = (val) => {
  const n = Number(val) || 0;
  return n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
};

const formatINR = (val) => {
  const n = Number(val) || 0;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

const isWithinLast10Days = (isoStr) => {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return false;
  const [y, m, d] = isoStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return false;
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - 9); // Today + previous 9 days = 10 days
  return dt >= cutoff;
};

const getIssueTooltip = (issueNumbers) => {
  if (Array.isArray(issueNumbers) && issueNumbers.length > 0) {
    return `Kitchen Issue: ${issueNumbers.join(', ')}`;
  }
  return 'No matching Kitchen Issue found for batch code';
};

const calcRelativePct = (val, baseVal) => {
  const v = Number(val) || 0;
  const b = Number(baseVal) || 0;
  if (b === 0) {
    if (v === 0) return { pct: 0, label: '0%', isInfinite: false };
    return { pct: null, label: 'New', isInfinite: true };
  }
  const pct = ((v - b) / b) * 100;
  const rounded = parseFloat(pct.toFixed(1));
  const sign = rounded > 0 ? '+' : '';
  return { pct: rounded, label: `${sign}${rounded}%`, isInfinite: false };
};

const formatRelativeBadgeClass = (rel, lowerIsBetter = true) => {
  if (rel.isInfinite) return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  if (rel.pct === 0) return 'bg-white/5 text-zinc-400 border-white/10';
  const isPositive = rel.pct > 0;
  const isGood = lowerIsBetter ? !isPositive : isPositive;
  return isGood
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
};

const RmCostTooltip = ({ active, payload }) => {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-[#121216] border border-white/15 rounded-xl px-3 py-2 text-xs shadow-2xl space-y-1 font-mono">
      <div className="font-bold text-white">{d.name}</div>
      <div className="text-amber-300">RM Cost: {formatINR(d.rmCost)}</div>
      <div className="text-zinc-400">Per Pouch: {formatINR(d.rmPerPouch)}</div>
      {!d.isBaseline && (
        <div className={d.rmRel.pct > 0 ? 'text-rose-400' : d.rmRel.pct < 0 ? 'text-emerald-400' : 'text-zinc-400'}>
          vs {d.baselineName}: {d.rmRel.label}
        </div>
      )}
    </div>
  );
};

const WastageTooltip = ({ active, payload, mode }) => {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-[#121216] border border-white/15 rounded-xl px-3 py-2 text-xs shadow-2xl space-y-1 font-mono">
      <div className="font-bold text-white">{d.name}</div>
      {mode === 'KG' ? (
        <>
          <div className="text-fuchsia-300">Wastage: {formatKg(d.wastageKg)} kg</div>
          {!d.isBaseline && (
            <div className={d.wasteKgRel.pct > 0 ? 'text-rose-400' : d.wasteKgRel.pct < 0 ? 'text-emerald-400' : 'text-zinc-400'}>
              vs {d.baselineName}: {d.wasteKgRel.label}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="text-rose-300">Leaked: {(d.leaked || 0).toLocaleString()}</div>
          <div className="text-orange-300">X-Ray: {(d.xRay || 0).toLocaleString()}</div>
          <div className="text-yellow-300">Empty: {(d.emptyWastage || 0).toLocaleString()}</div>
          <div className="text-white border-t border-white/10 pt-1">
            Total Defects: {(d.totalPouchWaste || 0).toLocaleString()}
          </div>
          {!d.isBaseline && (
            <div className={d.pouchWasteRel.pct > 0 ? 'text-rose-400' : d.pouchWasteRel.pct < 0 ? 'text-emerald-400' : 'text-zinc-400'}>
              vs {d.baselineName}: {d.pouchWasteRel.label}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const COMPARISON_METRICS = [
  {
    key: 'pouchFilled',
    label: 'Pouch Filled',
    color: 'text-emerald-400',
    lowerIsBetter: false,
    format: (v) => (Number(v) || 0).toLocaleString()
  },
  {
    key: 'pouchPacked',
    label: 'Pouch Packed',
    color: 'text-cyan-400',
    lowerIsBetter: false,
    format: (v) => (Number(v) || 0).toLocaleString()
  },
  {
    key: 'leaked',
    label: 'Leaked',
    color: 'text-rose-400',
    lowerIsBetter: true,
    format: (v) => (Number(v) || 0).toLocaleString()
  },
  {
    key: 'xRay',
    label: 'X-Ray',
    color: 'text-orange-400',
    lowerIsBetter: true,
    format: (v) => (Number(v) || 0).toLocaleString()
  },
  {
    key: 'emptyWastage',
    label: 'Empty Wastage',
    color: 'text-yellow-400',
    lowerIsBetter: true,
    format: (v) => (Number(v) || 0).toLocaleString()
  },
  {
    key: 'wastageKg',
    label: 'Wastage (kg)',
    color: 'text-fuchsia-400',
    lowerIsBetter: true,
    format: (v) => `${formatKg(v)} kg`
  },
  {
    key: 'rmCost',
    label: 'RM Cost',
    color: 'text-amber-300',
    lowerIsBetter: true,
    format: (v) => formatINR(v)
  },
  {
    key: 'rmPerPouch',
    label: 'RM Cost / Pouch',
    color: 'text-amber-200',
    lowerIsBetter: true,
    format: (v) => formatINR(v)
  },
  {
    key: 'defectRate',
    label: 'Pouch Wastage %',
    color: 'text-rose-300',
    lowerIsBetter: true,
    format: (v) => `${Number(v || 0).toFixed(2)}%`
  }
];

const aggregateBatchSlice = (batches = []) => {
  const agg = batches.reduce(
    (acc, b) => ({
      pouchFilled: acc.pouchFilled + (Number(b.pouchFilled) || 0),
      pouchPacked: acc.pouchPacked + (Number(b.pouchPacked) || 0),
      leaked: acc.leaked + (Number(b.leaked) || 0),
      xRay: acc.xRay + (Number(b.xRay) || 0),
      emptyWastage: acc.emptyWastage + (Number(b.emptyWastage) || 0),
      wastageKg: acc.wastageKg + (Number(b.wastageKg) || 0),
      rmCost: acc.rmCost + (Number(b.rmCost) || 0)
    }),
    { pouchFilled: 0, pouchPacked: 0, leaked: 0, xRay: 0, emptyWastage: 0, wastageKg: 0, rmCost: 0 }
  );
  const totalPouchWaste = agg.leaked + agg.xRay + agg.emptyWastage;
  const rmPerPouch = agg.pouchPacked > 0 ? parseFloat((agg.rmCost / agg.pouchPacked).toFixed(2)) : 0;
  const defectRate = agg.pouchFilled > 0 ? parseFloat(((totalPouchWaste / agg.pouchFilled) * 100).toFixed(2)) : 0;
  return {
    ...agg,
    wastageKg: parseFloat(agg.wastageKg.toFixed(3)),
    rmCost: parseFloat(agg.rmCost.toFixed(2)),
    totalPouchWaste,
    rmPerPouch,
    defectRate
  };
};

const BAR_SERIES_COLORS = [
  '#f59e0b', // Amber
  '#06b6d4', // Cyan
  '#a855f7', // Purple
  '#10b981', // Emerald
  '#f43f5e', // Rose
  '#3b82f6'  // Blue
];

const ComparisonMiniCharts = ({ chartData, baselineName, wastageMode, onChangeWastageMode, titlePrefix = '' }) => (
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
    {/* Mini Graph 1: RM Cost */}
    <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/95 p-4 sm:p-5 shadow-xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-white">
            {titlePrefix ? `${titlePrefix} — RM Cost` : 'RM Cost Comparison'}
          </h3>
        </div>
        <span className="text-[11px] font-mono text-zinc-400">Base: {baselineName}</span>
      </div>

      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'monospace' }}
              axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'monospace' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
            />
            <Tooltip content={<RmCostTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
            <Bar dataKey="rmCost" radius={[8, 8, 0, 0]} maxBarSize={56}>
              {chartData.map((entry, idx) => (
                <Cell
                  key={entry._id}
                  fill={BAR_SERIES_COLORS[idx % BAR_SERIES_COLORS.length]}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
        {chartData.map((d, idx) => (
          <div
            key={d._id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/10 text-[11px] font-mono"
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: BAR_SERIES_COLORS[idx % BAR_SERIES_COLORS.length] }}
            />
            <span className="text-zinc-300 font-semibold">{d.name}:</span>
            <span className="text-amber-300">{formatINR(d.rmCost)}</span>
            {d.isBaseline ? (
              <span className="text-[10px] text-primary uppercase">Base</span>
            ) : (
              <span className={`px-1.5 py-0.2 rounded text-[10px] border ${formatRelativeBadgeClass(d.rmRel, true)}`}>
                {d.rmRel.label}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>

    {/* Mini Graph 2: Wastage */}
    <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/95 p-4 sm:p-5 shadow-xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-fuchsia-400" />
          <h3 className="text-sm font-bold text-white">
            {titlePrefix ? `${titlePrefix} — Wastage` : 'Wastage Comparison'}
          </h3>
        </div>

        <div className="flex items-center gap-1 bg-black p-1 rounded-xl border border-white/10">
          <button
            type="button"
            onClick={() => onChangeWastageMode('KG')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              wastageMode === 'KG' ? 'bg-fuchsia-500/25 text-fuchsia-300' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Wastage (kg)
          </button>
          <button
            type="button"
            onClick={() => onChangeWastageMode('POUCH')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              wastageMode === 'POUCH' ? 'bg-rose-500/25 text-rose-300' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Pouch Defects
          </button>
        </div>
      </div>

      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'monospace' }}
              axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'monospace' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => (wastageMode === 'KG' ? `${v}kg` : v)}
            />
            <Tooltip content={<WastageTooltip mode={wastageMode} />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
            {wastageMode === 'KG' ? (
              <Bar dataKey="wastageKg" radius={[8, 8, 0, 0]} maxBarSize={56}>
                {chartData.map((entry, idx) => (
                  <Cell
                    key={entry._id}
                    fill={BAR_SERIES_COLORS[idx % BAR_SERIES_COLORS.length]}
                  />
                ))}
              </Bar>
            ) : (
              <>
                <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'monospace' }} />
                <Bar dataKey="leaked" name="Leaked" stackId="a" fill="#f43f5e" maxBarSize={56} />
                <Bar dataKey="xRay" name="X-Ray" stackId="a" fill="#fb923c" maxBarSize={56} />
                <Bar dataKey="emptyWastage" name="Empty" stackId="a" fill="#facc15" radius={[6, 6, 0, 0]} maxBarSize={56} />
              </>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
        {chartData.map((d, idx) => {
          const rel = wastageMode === 'KG' ? d.wasteKgRel : d.pouchWasteRel;
          const valLabel =
            wastageMode === 'KG'
              ? `${formatKg(d.wastageKg)} kg`
              : `${(d.totalPouchWaste || 0).toLocaleString()} p`;
          return (
            <div
              key={d._id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/10 text-[11px] font-mono"
            >
              {wastageMode === 'KG' && (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: BAR_SERIES_COLORS[idx % BAR_SERIES_COLORS.length] }}
                />
              )}
              <span className="text-zinc-300 font-semibold">{d.name}:</span>
              <span className={wastageMode === 'KG' ? 'text-fuchsia-300' : 'text-rose-300'}>{valLabel}</span>
              {d.isBaseline ? (
                <span className="text-[10px] text-primary uppercase">Base</span>
              ) : (
                <span className={`px-1.5 py-0.2 rounded text-[10px] border ${formatRelativeBadgeClass(rel, true)}`}>
                  {rel.label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  </div>
);

const ContainerAnalytics = () => {
  const navigate = useNavigate();
  const { userinfo } = useSelector((state) => state.auth);

  const [containers, setContainers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedBuyer, setSelectedBuyer] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('');

  // Compare state
  const [compareIds, setCompareIds] = useState([]);
  const [baselineId, setBaselineId] = useState('');
  const [wastageChartMode, setWastageChartMode] = useState('KG'); // 'KG' | 'POUCH'
  const compareSectionRef = useRef(null);

  const searchBoxRef = useRef(null);

  const fetchAnalytics = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiConnector(
        `${EXPORT_URL}/analytics`,
        'GET',
        null,
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res?.data?.success) {
        setContainers(res.data.data || []);
      } else {
        setContainers([]);
      }
    } catch (err) {
      console.error('Container Analytics fetch error:', err);
      toast.error(err?.response?.data?.message || 'Failed to load container analytics');
      setContainers([]);
    } finally {
      setLoading(false);
    }
  }, [userinfo?.token]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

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

  // Distinct Buyers & Products across all dispatched containers
  const buyers = useMemo(() => {
    const set = new Set();
    containers.forEach((c) => {
      (c.buyers || []).forEach((b) => {
        if (b) set.add(b);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [containers]);

  const products = useMemo(() => {
    const set = new Set();
    const bLow = selectedBuyer.trim().toLowerCase();
    containers.forEach((c) => {
      if (bLow) {
        (c.batches || []).forEach((b) => {
          if ((b.buyerName || '').trim().toLowerCase() === bLow && b.productName) {
            set.add(b.productName);
          }
        });
      } else {
        (c.products || []).forEach((p) => {
          if (p) set.add(p);
        });
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [containers, selectedBuyer]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedMonth || selectedBuyer || selectedProduct
  );

  // Live search suggestions across all dispatched containers
  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const bLow = selectedBuyer.trim().toLowerCase();
    const pLow = selectedProduct.trim().toLowerCase();

    const scoped = containers.filter((c) => {
      if (selectedMonth && String(c.dispatchMonth || '') !== String(selectedMonth)) return false;
      if (bLow && !(c.buyers || []).some((b) => b.toLowerCase() === bLow)) return false;
      if (pLow && !(c.products || []).some((p) => p.toLowerCase() === pLow)) return false;
      return true;
    });

    if (!q) return scoped.slice(0, 20);

    const startsWith = [];
    const includesName = [];
    const includesMeta = [];

    for (const c of scoped) {
      const nameLow = (c.name || '').toLowerCase();
      const batchMatch = (c.batches || []).some((b) => (b.batch || '').toLowerCase().includes(q));
      const buyerMatch = (c.buyers || []).some((b) => b.toLowerCase().includes(q));
      const prodMatch = (c.products || []).some((p) => p.toLowerCase().includes(q));

      if (nameLow.startsWith(q)) startsWith.push(c);
      else if (nameLow.includes(q)) includesName.push(c);
      else if (batchMatch || buyerMatch || prodMatch) includesMeta.push(c);
    }

    return [...startsWith, ...includesName, ...includesMeta].slice(0, 20);
  }, [containers, searchQuery, selectedMonth, selectedBuyer, selectedProduct]);

  // Filtered rows (last 10 days by default, backfilled to 7 latest entries if fewer than 7; full history when searching/filtering)
  const displayedRows = useMemo(() => {
    if (!hasActiveFilters) {
      const recent = containers.filter((c) => isWithinLast10Days(c.dispatchDateStr));
      const baseList = recent.length >= 7 ? recent : containers.slice(0, 7);
      return baseList.map((c) => ({
        ...c,
        visibleBatches: c.batches || [],
        isScoped: false
      }));
    }

    const q = searchQuery.trim().toLowerCase();
    const bLow = selectedBuyer.trim().toLowerCase();
    const pLow = selectedProduct.trim().toLowerCase();
    const hasSubFilter = Boolean(bLow || pLow);

    const matched = [];

    for (const c of containers) {
      if (selectedMonth && String(c.dispatchMonth || '') !== String(selectedMonth)) {
        continue;
      }

      if (bLow && !(c.buyers || []).some((b) => b.toLowerCase() === bLow)) {
        continue;
      }

      if (pLow && !(c.products || []).some((p) => p.toLowerCase() === pLow)) {
        continue;
      }

      if (q) {
        const nameLow = (c.name || '').toLowerCase();
        const typeLow = (c.type || '').toLowerCase();
        const batchMatch = (c.batches || []).some((b) => (b.batch || '').toLowerCase().includes(q));
        const buyerMatch = (c.buyers || []).some((b) => b.toLowerCase().includes(q));
        const prodMatch = (c.products || []).some((p) => p.toLowerCase().includes(q));
        if (!nameLow.includes(q) && !typeLow.includes(q) && !batchMatch && !buyerMatch && !prodMatch) {
          continue;
        }
      }

      // If Buyer or Product filter is active, scope row totals to matching batch rows
      if (hasSubFilter) {
        const scopedBatches = (c.batches || []).filter((b) => {
          if (bLow && (b.buyerName || '').trim().toLowerCase() !== bLow) return false;
          if (pLow && (b.productName || '').trim().toLowerCase() !== pLow) return false;
          return true;
        });

        const agg = scopedBatches.reduce(
          (acc, b) => ({
            pouchFilled: acc.pouchFilled + (Number(b.pouchFilled) || 0),
            pouchPacked: acc.pouchPacked + (Number(b.pouchPacked) || 0),
            leaked: acc.leaked + (Number(b.leaked) || 0),
            xRay: acc.xRay + (Number(b.xRay) || 0),
            emptyWastage: acc.emptyWastage + (Number(b.emptyWastage) || 0),
            wastageKg: acc.wastageKg + (Number(b.wastageKg) || 0),
            rmCost: acc.rmCost + (Number(b.rmCost) || 0)
          }),
          { pouchFilled: 0, pouchPacked: 0, leaked: 0, xRay: 0, emptyWastage: 0, wastageKg: 0, rmCost: 0 }
        );

        matched.push({
          ...c,
          ...agg,
          wastageKg: parseFloat(agg.wastageKg.toFixed(3)),
          rmCost: parseFloat(agg.rmCost.toFixed(2)),
          visibleBatches: scopedBatches,
          isScoped: true
        });
      } else {
        matched.push({
          ...c,
          visibleBatches: c.batches || [],
          isScoped: false
        });
      }
    }

    return matched;
  }, [containers, hasActiveFilters, searchQuery, selectedMonth, selectedBuyer, selectedProduct]);

  const totals = useMemo(
    () =>
      displayedRows.reduce(
        (acc, r) => ({
          pouchFilled: acc.pouchFilled + (Number(r.pouchFilled) || 0),
          pouchPacked: acc.pouchPacked + (Number(r.pouchPacked) || 0),
          leaked: acc.leaked + (Number(r.leaked) || 0),
          xRay: acc.xRay + (Number(r.xRay) || 0),
          emptyWastage: acc.emptyWastage + (Number(r.emptyWastage) || 0),
          wastageKg: acc.wastageKg + (Number(r.wastageKg) || 0),
          rmCost: acc.rmCost + (Number(r.rmCost) || 0)
        }),
        { pouchFilled: 0, pouchPacked: 0, leaked: 0, xRay: 0, emptyWastage: 0, wastageKg: 0, rmCost: 0 }
      ),
    [displayedRows]
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedMonth('');
    setSelectedBuyer('');
    setSelectedProduct('');
    setShowSuggestions(false);
    setHighlightIdx(-1);
  };

  const MAX_COMPARE_CONTAINERS = 6;

  const toggleCompareContainer = (id, e) => {
    if (e) e.stopPropagation();
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((item) => item !== id);
        if (baselineId === id) {
          setBaselineId(next[0] || '');
        }
        return next;
      }
      if (prev.length >= MAX_COMPARE_CONTAINERS) {
        toast.info(`You can compare up to ${MAX_COMPARE_CONTAINERS} containers at a time`, {
          toastId: 'max-compare-limit'
        });
        return prev;
      }
      if (prev.length === 0) {
        setBaselineId(id);
      }
      return [...prev, id];
    });
  };

  const handleClearCompare = () => {
    setCompareIds([]);
    setBaselineId('');
  };

  // Resolve full metrics for every selected container (respecting Buyer/Product filter if active)
  const comparedContainers = useMemo(() => {
    if (compareIds.length === 0) return [];
    const byId = new Map(containers.map((c) => [c._id, c]));
    const bLow = selectedBuyer.trim().toLowerCase();
    const pLow = selectedProduct.trim().toLowerCase();
    const hasSubFilter = Boolean(bLow || pLow);

    return compareIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((c) => {
        if (!hasSubFilter) {
          const totalPouchWaste = (Number(c.leaked) || 0) + (Number(c.xRay) || 0) + (Number(c.emptyWastage) || 0);
          const rmPerPouch = c.pouchPacked > 0 ? parseFloat((c.rmCost / c.pouchPacked).toFixed(2)) : 0;
          const defectRate = c.pouchFilled > 0 ? parseFloat(((totalPouchWaste / c.pouchFilled) * 100).toFixed(2)) : 0;
          return { ...c, totalPouchWaste, rmPerPouch, defectRate };
        }
        const scopedBatches = (c.batches || []).filter((b) => {
          if (bLow && (b.buyerName || '').trim().toLowerCase() !== bLow) return false;
          if (pLow && (b.productName || '').trim().toLowerCase() !== pLow) return false;
          return true;
        });
        const agg = scopedBatches.reduce(
          (acc, b) => ({
            pouchFilled: acc.pouchFilled + (Number(b.pouchFilled) || 0),
            pouchPacked: acc.pouchPacked + (Number(b.pouchPacked) || 0),
            leaked: acc.leaked + (Number(b.leaked) || 0),
            xRay: acc.xRay + (Number(b.xRay) || 0),
            emptyWastage: acc.emptyWastage + (Number(b.emptyWastage) || 0),
            wastageKg: acc.wastageKg + (Number(b.wastageKg) || 0),
            rmCost: acc.rmCost + (Number(b.rmCost) || 0)
          }),
          { pouchFilled: 0, pouchPacked: 0, leaked: 0, xRay: 0, emptyWastage: 0, wastageKg: 0, rmCost: 0 }
        );
        const totalPouchWaste = agg.leaked + agg.xRay + agg.emptyWastage;
        const rmPerPouch = agg.pouchPacked > 0 ? parseFloat((agg.rmCost / agg.pouchPacked).toFixed(2)) : 0;
        const defectRate = agg.pouchFilled > 0 ? parseFloat(((totalPouchWaste / agg.pouchFilled) * 100).toFixed(2)) : 0;
        return {
          ...c,
          ...agg,
          wastageKg: parseFloat(agg.wastageKg.toFixed(3)),
          rmCost: parseFloat(agg.rmCost.toFixed(2)),
          totalPouchWaste,
          rmPerPouch,
          defectRate
        };
      });
  }, [compareIds, containers, selectedBuyer, selectedProduct]);

  const effectiveBaseline = useMemo(() => {
    if (comparedContainers.length === 0) return null;
    return comparedContainers.find((c) => c._id === baselineId) || comparedContainers[0];
  }, [comparedContainers, baselineId]);

  // Detect whether compared containers have identical, shared, or different product sets
  const productComparisonStatus = useMemo(() => {
    if (comparedContainers.length < 2) return null;
    const sets = comparedContainers.map(
      (c) => new Set((c.products || []).map((p) => p.trim().toLowerCase()).filter(Boolean))
    );
    const first = sets[0];
    const allSame = sets.every(
      (s) => s.size === first.size && Array.from(first).every((p) => s.has(p))
    );
    if (allSame && first.size > 0) return 'Same Products';
    const anyShared = Array.from(first).some((p) => sets.slice(1).some((s) => s.has(p)));
    return anyShared ? 'Shared Products' : 'Different Products';
  }, [comparedContainers]);

  const comparisonChartData = useMemo(() => {
    if (comparedContainers.length < 2 || !effectiveBaseline) return [];
    return comparedContainers.map((c) => {
      const isBaseline = c._id === effectiveBaseline._id;
      return {
        _id: c._id,
        name: c.name,
        isBaseline,
        baselineName: effectiveBaseline.name,
        rmCost: Number(c.rmCost) || 0,
        rmPerPouch: Number(c.rmPerPouch) || 0,
        wastageKg: Number(c.wastageKg) || 0,
        leaked: Number(c.leaked) || 0,
        xRay: Number(c.xRay) || 0,
        emptyWastage: Number(c.emptyWastage) || 0,
        totalPouchWaste: Number(c.totalPouchWaste) || 0,
        rmRel: calcRelativePct(c.rmCost, effectiveBaseline.rmCost),
        wasteKgRel: calcRelativePct(c.wastageKg, effectiveBaseline.wastageKg),
        pouchWasteRel: calcRelativePct(c.totalPouchWaste, effectiveBaseline.totalPouchWaste)
      };
    });
  }, [comparedContainers, effectiveBaseline]);

  // Per-Product separate analytics whenever compared containers have 2+ products
  const perProductComparisons = useMemo(() => {
    if (comparedContainers.length < 2 || !effectiveBaseline || selectedProduct) return [];

    const bLow = selectedBuyer.trim().toLowerCase();
    const productMap = new Map(); // lower -> display name
    comparedContainers.forEach((c) => {
      (c.batches || []).forEach((b) => {
        if (bLow && (b.buyerName || '').trim().toLowerCase() !== bLow) return;
        const pName = String(b.productName || '').trim();
        if (pName && !productMap.has(pName.toLowerCase())) {
          productMap.set(pName.toLowerCase(), pName);
        }
      });
    });

    if (productMap.size < 2) return [];

    const sortedProducts = Array.from(productMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));

    return sortedProducts.map(([pLower, pDisplay]) => {
      const containerSlices = comparedContainers.map((c) => {
        const matchingBatches = (c.batches || []).filter((b) => {
          if (bLow && (b.buyerName || '').trim().toLowerCase() !== bLow) return false;
          return String(b.productName || '').trim().toLowerCase() === pLower;
        });
        const agg = aggregateBatchSlice(matchingBatches);
        return {
          _id: c._id,
          name: c.name,
          type: c.type,
          dispatchDateStr: c.dispatchDateStr,
          hasProduct: matchingBatches.length > 0,
          ...agg
        };
      });

      const baseSlice =
        containerSlices.find((s) => s._id === effectiveBaseline._id && s.hasProduct) ||
        containerSlices.find((s) => s.hasProduct) ||
        containerSlices[0];

      const chartData = containerSlices
        .filter((s) => s.hasProduct)
        .map((s) => ({
          _id: s._id,
          name: s.name,
          isBaseline: s._id === baseSlice._id,
          baselineName: baseSlice.name,
          rmCost: s.rmCost,
          rmPerPouch: s.rmPerPouch,
          wastageKg: s.wastageKg,
          leaked: s.leaked,
          xRay: s.xRay,
          emptyWastage: s.emptyWastage,
          totalPouchWaste: s.totalPouchWaste,
          rmRel: calcRelativePct(s.rmCost, baseSlice.rmCost),
          wasteKgRel: calcRelativePct(s.wastageKg, baseSlice.wastageKg),
          pouchWasteRel: calcRelativePct(s.totalPouchWaste, baseSlice.totalPouchWaste)
        }));

      return {
        productKey: pLower,
        productName: pDisplay,
        baseSlice,
        containerSlices,
        chartData
      };
    });
  }, [comparedContainers, effectiveBaseline, selectedBuyer, selectedProduct]);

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
                  Analytics Suite
                </span>
                <span className="text-zinc-500 text-xs font-mono">• Dispatched Container Intelligence</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
                <ContainerIcon className="w-7 h-7 text-primary" />
                Container Analytics
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                Dispatched container production, wastage, and RM cost overview.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchAnalytics}
                disabled={loading}
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-primary/40 text-zinc-300 hover:text-primary transition-all disabled:opacity-40"
                title="Refresh Container Analytics"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="relative z-30 rounded-2xl border border-white/10 bg-[#0d0d0d]/90 p-4 sm:p-5 space-y-4 shadow-xl backdrop-blur-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              {/* Search Bar with Suggestions */}
              <div ref={searchBoxRef} className="relative sm:col-span-2 lg:col-span-2">
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Search Container / Batch
                </label>
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    value={searchQuery}
                    onFocus={() => setShowSuggestions(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowSuggestions(true);
                      setHighlightIdx(-1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setShowSuggestions(true);
                        if (searchSuggestions.length > 0) {
                          setHighlightIdx((prev) => (prev + 1) % searchSuggestions.length);
                        }
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setShowSuggestions(true);
                        if (searchSuggestions.length > 0) {
                          setHighlightIdx((prev) =>
                            prev <= 0 ? searchSuggestions.length - 1 : prev - 1
                          );
                        }
                      } else if (e.key === 'Enter') {
                        if (showSuggestions && highlightIdx >= 0 && searchSuggestions[highlightIdx]) {
                          e.preventDefault();
                          setSearchQuery(searchSuggestions[highlightIdx].name);
                          setShowSuggestions(false);
                          setHighlightIdx(-1);
                        }
                      } else if (e.key === 'Escape') {
                        setShowSuggestions(false);
                        setHighlightIdx(-1);
                      }
                    }}
                    placeholder="Search container or batch..."
                    className="w-full h-[38px] bg-black border border-white/15 rounded-xl pl-9 pr-8 text-xs sm:text-sm font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setHighlightIdx(-1);
                      }}
                      className="absolute right-2.5 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {showSuggestions && searchSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5">
                    {searchSuggestions.map((s, idx) => {
                      const isHighlighted = idx === highlightIdx;
                      return (
                        <button
                          key={s._id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSearchQuery(s.name);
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
                              <span className="font-mono text-xs font-bold text-primary truncate">
                                {s.name}
                              </span>
                              <span className="text-[10px] font-mono text-zinc-500">
                                {formatDateDMY(s.dispatchDateStr)}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {(s.buyers || []).slice(0, 3).join(', ') || '—'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                              P: {(s.pouchPacked || 0).toLocaleString()}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                              {formatINR(s.rmCost)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Month Filter */}
              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-primary" />
                  Month Filter
                </label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-primary"
                >
                  <option value="">All Months</option>
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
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

            {hasActiveFilters && (
              <div className="flex items-center justify-end pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-semibold transition-colors"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </div>

          {/* Compare Selection Tray */}
          {comparedContainers.length > 0 && (
            <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-primary/30 bg-primary/[0.06]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary mr-1">
                  <GitCompareArrows className="w-4 h-4" />
                  Compare ({comparedContainers.length}/{MAX_COMPARE_CONTAINERS})
                </span>
                {comparedContainers.map((c) => {
                  const isBase = effectiveBaseline && c._id === effectiveBaseline._id;
                  return (
                    <div
                      key={c._id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-colors ${
                        isBase
                          ? 'bg-primary/20 border-primary/50 text-primary font-bold'
                          : 'bg-black/60 border-white/15 text-zinc-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setBaselineId(c._id)}
                        title={isBase ? 'Baseline container' : 'Set as baseline'}
                        className="hover:text-primary transition-colors"
                      >
                        {c.name}
                        {isBase && <span className="ml-1.5 text-[10px] uppercase opacity-80">Base</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompareContainer(c._id)}
                        className="text-zinc-400 hover:text-rose-400 transition-colors"
                        title="Remove"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {comparedContainers.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => compareSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className="px-3 py-1.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-amber-400 transition-colors"
                  >
                    View Comparison
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClearCompare}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition-colors"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Dispatched Containers Table */}
          {loading ? (
            <Loader />
          ) : displayedRows.length === 0 ? (
            <div className="relative z-10 rounded-2xl border border-white/10 bg-[#0d0d0d]/70 p-14 text-center space-y-2">
              <ContainerIcon className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
              <p className="text-base font-bold text-zinc-300">No Dispatched Containers Found</p>
              <p className="text-xs text-zinc-500">
                {hasActiveFilters
                  ? 'No dispatched containers match your active search or filters.'
                  : 'No containers were dispatched in the last 10 days. Use the search bar or month/buyer/product filters to view older dispatched containers.'}
              </p>
            </div>
          ) : (
            <div className="relative z-10 rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl backdrop-blur-xl">
              <div className="overflow-x-auto max-h-[48rem]">
                <Table>
                  <TableHeader className="sticky top-0 z-20 bg-[#141414] border-b border-white/10 shadow-lg">
                    <TableRow className="bg-[#141414] hover:bg-[#141414] border-b border-white/10">
                      <TableHead className="bg-[#141414] w-10 py-3.5 text-center" title="Select to compare">
                        <GitCompareArrows className="w-3.5 h-3.5 text-zinc-500 mx-auto" />
                      </TableHead>
                      <TableHead className="bg-[#141414] w-9 py-3.5" />
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5 w-12">S.No</TableHead>
                      <TableHead className="bg-[#141414] text-primary text-xs font-mono py-3.5">Container</TableHead>
                      <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Dispatch Date</TableHead>
                      <TableHead className="bg-[#141414] text-emerald-400 text-xs font-mono py-3.5 text-right">Pouch Filled</TableHead>
                      <TableHead className="bg-[#141414] text-cyan-400 text-xs font-mono py-3.5 text-right">Pouch Packed</TableHead>
                      <TableHead className="bg-[#141414] text-rose-400 text-xs font-mono py-3.5 text-right">Leaked</TableHead>
                      <TableHead className="bg-[#141414] text-orange-400 text-xs font-mono py-3.5 text-right">X-Ray</TableHead>
                      <TableHead className="bg-[#141414] text-yellow-400 text-xs font-mono py-3.5 text-right">Empty Wastage</TableHead>
                      <TableHead className="bg-[#141414] text-fuchsia-400 text-xs font-mono py-3.5 text-right">Wastage (kg)</TableHead>
                      <TableHead className="bg-[#141414] text-amber-400 text-xs font-mono py-3.5 text-right">RM Cost</TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {displayedRows.map((row, idx) => {
                      const isExpanded = expandedId === row._id;
                      const isSelectedCompare = compareIds.includes(row._id);
                      return (
                        <React.Fragment key={row._id}>
                          <TableRow
                            onClick={() => setExpandedId(isExpanded ? null : row._id)}
                            className={`cursor-pointer border-b border-white/5 transition-colors ${
                              isSelectedCompare
                                ? 'bg-primary/[0.07] border-primary/25 hover:bg-primary/[0.11]'
                                : isExpanded
                                ? 'bg-white/[0.06] border-primary/30'
                                : 'hover:bg-white/[0.03]'
                            }`}
                            title="Click to expand batch & product breakdown"
                          >
                            <TableCell
                              className="py-3 text-center"
                              onClick={(e) => toggleCompareContainer(row._id, e)}
                            >
                              <input
                                type="checkbox"
                                checked={isSelectedCompare}
                                disabled={!isSelectedCompare && compareIds.length >= MAX_COMPARE_CONTAINERS}
                                onChange={() => {}}
                                className="w-4 h-4 rounded accent-amber-400 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                title={
                                  !isSelectedCompare && compareIds.length >= MAX_COMPARE_CONTAINERS
                                    ? 'Maximum 6 containers'
                                    : 'Select to compare'
                                }
                              />
                            </TableCell>
                            <TableCell className="py-3 text-center">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-primary mx-auto" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-zinc-500 mx-auto" />
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-zinc-500 py-3">{idx + 1}</TableCell>
                            <TableCell className="py-3">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-bold text-white">{row.name}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                    row.type === 'Domestic'
                                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                      : 'bg-primary/15 text-primary border-primary/30'
                                  }`}
                                >
                                  {row.type || 'Export'}
                                </span>
                                {row.isScoped && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    Filtered
                                  </span>
                                )}
                              </div>
                              {row.buyers && row.buyers.length > 0 && (
                                <div className="text-[11px] text-zinc-500 mt-0.5 truncate max-w-[240px]">
                                  {row.buyers.join(', ')}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-zinc-300 py-3">
                              {formatDateDMY(row.dispatchDateStr)}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-emerald-400 font-bold py-3 text-right">
                              {(row.pouchFilled || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-cyan-400 font-bold py-3 text-right">
                              {(row.pouchPacked || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-rose-400 font-semibold py-3 text-right">
                              {(row.leaked || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-orange-400 font-semibold py-3 text-right">
                              {(row.xRay || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-yellow-400 font-semibold py-3 text-right">
                              {(row.emptyWastage || 0).toLocaleString()}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fuchsia-400 font-semibold py-3 text-right">
                              {formatKg(row.wastageKg)} kg
                            </TableCell>
                            <TableCell
                              className="font-mono text-xs text-amber-300 font-bold py-3 text-right"
                              title={getIssueTooltip(row.issueNumbers)}
                            >
                              {formatINR(row.rmCost)}
                            </TableCell>
                          </TableRow>

                          {/* Expanded Per-Batch / Per-Product Breakdown */}
                          {isExpanded && (
                            <TableRow className="bg-black/70 border-b border-white/15 hover:bg-black/70">
                              <TableCell colSpan={12} className="p-3 sm:p-4">
                                <div className="rounded-xl border border-white/10 bg-[#111116] p-3.5 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                                    <div className="flex items-center gap-2 text-xs font-bold text-primary">
                                      <Layers className="w-4 h-4" />
                                      <span>
                                        Batch &amp; Product Breakdown — {row.name} ({row.visibleBatches.length} row{row.visibleBatches.length === 1 ? '' : 's'})
                                      </span>
                                    </div>
                                    {Array.isArray(row.issueNumbers) && row.issueNumbers.length > 0 && (
                                      <span className="text-[11px] font-mono text-zinc-400">
                                        {row.issueNumbers.join(', ')}
                                      </span>
                                    )}
                                  </div>

                                  {row.visibleBatches.length === 0 ? (
                                    <p className="text-xs text-zinc-500 py-3 text-center">
                                      No dispatch batch logs linked to this container yet.
                                    </p>
                                  ) : (
                                    <div className="space-y-4">
                                      {/* Separate Per-Product Summary when container has 2+ products */}
                                      {(() => {
                                        const prodGroups = new Map();
                                        row.visibleBatches.forEach((b) => {
                                          const pk = `${(b.buyerName || '').trim().toLowerCase()}|||${(b.productName || '').trim().toLowerCase()}`;
                                          if (!prodGroups.has(pk)) {
                                            prodGroups.set(pk, {
                                              buyerName: b.buyerName,
                                              productName: b.productName,
                                              batches: []
                                            });
                                          }
                                          prodGroups.get(pk).batches.push(b);
                                        });
                                        if (prodGroups.size < 2) return null;
                                        const prodSummaryRows = Array.from(prodGroups.values()).map((g) => ({
                                          buyerName: g.buyerName,
                                          productName: g.productName,
                                          batchCount: g.batches.length,
                                          ...aggregateBatchSlice(g.batches)
                                        }));
                                        return (
                                          <div className="rounded-xl border border-primary/25 bg-black/50 p-3 space-y-2">
                                            <div className="text-[11px] font-mono uppercase font-bold text-primary">
                                              Product-Wise Analytics ({prodSummaryRows.length} Products)
                                            </div>
                                            <div className="overflow-x-auto">
                                              <table className="w-full text-left text-xs border-collapse">
                                                <thead>
                                                  <tr className="bg-white/5 border-b border-white/10 text-zinc-400 font-mono text-[10px] uppercase">
                                                    <th className="py-2 px-2.5">Buyer</th>
                                                    <th className="py-2 px-2.5">Product</th>
                                                    <th className="py-2 px-2.5 text-right text-emerald-400">Filled</th>
                                                    <th className="py-2 px-2.5 text-right text-cyan-400">Packed</th>
                                                    <th className="py-2 px-2.5 text-right text-rose-400">Leaked</th>
                                                    <th className="py-2 px-2.5 text-right text-orange-400">X-Ray</th>
                                                    <th className="py-2 px-2.5 text-right text-yellow-400">Empty</th>
                                                    <th className="py-2 px-2.5 text-right text-fuchsia-400">Wastage (kg)</th>
                                                    <th className="py-2 px-2.5 text-right text-amber-400">RM Cost</th>
                                                    <th className="py-2 px-2.5 text-right text-amber-200">RM / Pouch</th>
                                                  </tr>
                                                </thead>
                                                <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                                                  {prodSummaryRows.map((ps, pIdx) => (
                                                    <tr key={pIdx} className="hover:bg-white/[0.03]">
                                                      <td className="py-2 px-2.5 text-zinc-300 font-sans">{ps.buyerName || '—'}</td>
                                                      <td className="py-2 px-2.5 text-white font-sans font-bold">{ps.productName || '—'}</td>
                                                      <td className="py-2 px-2.5 text-right text-emerald-400 font-bold">{ps.pouchFilled.toLocaleString()}</td>
                                                      <td className="py-2 px-2.5 text-right text-cyan-400 font-bold">{ps.pouchPacked.toLocaleString()}</td>
                                                      <td className="py-2 px-2.5 text-right text-rose-400">{ps.leaked.toLocaleString()}</td>
                                                      <td className="py-2 px-2.5 text-right text-orange-400">{ps.xRay.toLocaleString()}</td>
                                                      <td className="py-2 px-2.5 text-right text-yellow-400">{ps.emptyWastage.toLocaleString()}</td>
                                                      <td className="py-2 px-2.5 text-right text-fuchsia-400">{formatKg(ps.wastageKg)} kg</td>
                                                      <td className="py-2 px-2.5 text-right text-amber-300 font-bold">{formatINR(ps.rmCost)}</td>
                                                      <td className="py-2 px-2.5 text-right text-amber-200">{formatINR(ps.rmPerPouch)}</td>
                                                    </tr>
                                                  ))}
                                                </tbody>
                                              </table>
                                            </div>
                                          </div>
                                        );
                                      })()}

                                      <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                          <thead>
                                            <tr className="bg-white/5 border-b border-white/10 text-zinc-400 font-mono text-[10px] uppercase">
                                              <th className="py-2 px-2.5">#</th>
                                              <th className="py-2 px-2.5">Buyer</th>
                                              <th className="py-2 px-2.5">Product</th>
                                              <th className="py-2 px-2.5 text-primary">Batch Code</th>
                                              <th className="py-2 px-2.5 text-right text-emerald-400">Filled</th>
                                              <th className="py-2 px-2.5 text-right text-cyan-400">Packed</th>
                                              <th className="py-2 px-2.5 text-right text-rose-400">Leaked</th>
                                              <th className="py-2 px-2.5 text-right text-orange-400">X-Ray</th>
                                              <th className="py-2 px-2.5 text-right text-yellow-400">Empty Waste</th>
                                              <th className="py-2 px-2.5 text-right text-fuchsia-400">Wastage (kg)</th>
                                              <th className="py-2 px-2.5 text-right text-amber-400">RM Cost</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                                            {row.visibleBatches.map((b, bIdx) => (
                                              <tr key={b.key || bIdx} className="hover:bg-white/[0.03]">
                                                <td className="py-2 px-2.5 text-zinc-500">{bIdx + 1}</td>
                                                <td className="py-2 px-2.5 text-zinc-300 font-sans">{b.buyerName || '—'}</td>
                                                <td className="py-2 px-2.5 text-white font-sans font-semibold">{b.productName || '—'}</td>
                                                <td className="py-2 px-2.5 text-primary font-bold">{b.batch || '—'}</td>
                                                <td className="py-2 px-2.5 text-right text-emerald-400">{(b.pouchFilled || 0).toLocaleString()}</td>
                                                <td className="py-2 px-2.5 text-right text-cyan-400">{(b.pouchPacked || 0).toLocaleString()}</td>
                                                <td className="py-2 px-2.5 text-right text-rose-400">{(b.leaked || 0).toLocaleString()}</td>
                                                <td className="py-2 px-2.5 text-right text-orange-400">{(b.xRay || 0).toLocaleString()}</td>
                                                <td className="py-2 px-2.5 text-right text-yellow-400">{(b.emptyWastage || 0).toLocaleString()}</td>
                                                <td className="py-2 px-2.5 text-right text-fuchsia-400">{formatKg(b.wastageKg)} kg</td>
                                                <td
                                                  className="py-2 px-2.5 text-right text-amber-300 font-bold"
                                                  title={getIssueTooltip(b.issueNumbers)}
                                                >
                                                  {formatINR(b.rmCost)}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Grand Total Row */}
                    <TableRow className="font-mono text-xs font-bold bg-[#141414] border-t-2 border-white/20 text-white hover:bg-[#141414]">
                      <TableCell colSpan={5} className="text-primary py-4 uppercase">
                        Total ({displayedRows.length} Container{displayedRows.length === 1 ? '' : 's'}):
                      </TableCell>
                      <TableCell className="text-emerald-400 py-4 text-right">
                        {totals.pouchFilled.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-cyan-400 py-4 text-right">
                        {totals.pouchPacked.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-rose-400 py-4 text-right">
                        {totals.leaked.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-orange-400 py-4 text-right">
                        {totals.xRay.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-yellow-400 py-4 text-right">
                        {totals.emptyWastage.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-fuchsia-400 py-4 text-right">
                        {formatKg(totals.wastageKg)} kg
                      </TableCell>
                      <TableCell className="text-amber-300 py-4 text-right">
                        {formatINR(totals.rmCost)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {/* Side-by-Side Container Comparison & Mini Graphs (2+ Selected) */}
          {comparedContainers.length >= 2 && effectiveBaseline && (
            <div
              ref={compareSectionRef}
              className="relative z-10 space-y-5 pt-2"
            >
              {/* Comparison Matrix Card */}
              <div className="rounded-2xl border border-primary/30 bg-[#0d0d0d]/95 overflow-hidden shadow-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 bg-[#141418] border-b border-white/10">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <GitCompareArrows className="w-5 h-5 text-primary" />
                    <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                      Container Comparison
                    </h2>
                    {productComparisonStatus && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${
                          productComparisonStatus === 'Same Products'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : productComparisonStatus === 'Shared Products'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {productComparisonStatus}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono uppercase text-zinc-400">Baseline:</span>
                    <select
                      value={effectiveBaseline._id}
                      onChange={(e) => setBaselineId(e.target.value)}
                      className="h-[34px] bg-black border border-primary/40 rounded-xl px-3 text-xs font-mono text-primary focus:outline-none focus:border-primary"
                    >
                      {comparedContainers.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/[0.03] border-b border-white/10">
                        <th className="py-3 px-4 font-mono text-[11px] uppercase text-zinc-400 min-w-[180px]">
                          Metric
                        </th>
                        {comparedContainers.map((c) => {
                          const isBase = c._id === effectiveBaseline._id;
                          return (
                            <th
                              key={c._id}
                              className={`py-3 px-4 font-mono text-xs text-right min-w-[165px] ${
                                isBase ? 'bg-primary/[0.07] text-primary' : 'text-white'
                              }`}
                            >
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="font-bold">{c.name}</span>
                                {isBase && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-primary/20 text-primary border border-primary/40">
                                    Base
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-normal text-zinc-400 mt-0.5">
                                {formatDateDMY(c.dispatchDateStr)} • {c.type || 'Export'}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-white/5 font-mono">
                      {/* Products Row */}
                      <tr className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 text-zinc-400 font-sans font-semibold">Products</td>
                        {comparedContainers.map((c) => (
                          <td
                            key={c._id}
                            className={`py-2.5 px-4 text-right font-sans text-[11px] text-zinc-300 ${
                              c._id === effectiveBaseline._id ? 'bg-primary/[0.04]' : ''
                            }`}
                            title={(c.products || []).join(', ')}
                          >
                            <div className="truncate max-w-[200px] ml-auto">
                              {(c.products || []).length > 0 ? c.products.join(', ') : '—'}
                            </div>
                          </td>
                        ))}
                      </tr>

                      {COMPARISON_METRICS.map((metric) => (
                        <tr key={metric.key} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-4 text-zinc-300 font-sans font-semibold">
                            {metric.label}
                          </td>
                          {comparedContainers.map((c) => {
                            const isBase = c._id === effectiveBaseline._id;
                            const val = c[metric.key];
                            const rel = calcRelativePct(val, effectiveBaseline[metric.key]);
                            return (
                              <td
                                key={c._id}
                                className={`py-2.5 px-4 text-right ${
                                  isBase ? 'bg-primary/[0.04]' : ''
                                }`}
                              >
                                <div className="flex items-center justify-end gap-2">
                                  <span className={`font-bold ${metric.color}`}>
                                    {metric.format(val)}
                                  </span>
                                  {!isBase && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${formatRelativeBadgeClass(
                                        rel,
                                        metric.lowerIsBetter
                                      )}`}
                                    >
                                      {rel.label}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Overall Mini Comparison Graphs: RM Cost & Wastage */}
              <ComparisonMiniCharts
                chartData={comparisonChartData}
                baselineName={effectiveBaseline.name}
                wastageMode={wastageChartMode}
                onChangeWastageMode={setWastageChartMode}
              />

              {/* Per-Product Separate Analytics inside the Same Comparison Section (when 2+ products) */}
              {perProductComparisons.length > 0 && (
                <div className="space-y-5 pt-3 border-t border-white/10">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-primary" />
                    <h3 className="text-sm sm:text-base font-extrabold text-white tracking-tight">
                      Product-Wise Breakdown ({perProductComparisons.length} Products)
                    </h3>
                  </div>

                  {perProductComparisons.map((prodBlock) => (
                    <div key={prodBlock.productKey} className="space-y-4">
                      <div className="rounded-2xl border border-white/15 bg-[#0d0d0d]/95 overflow-hidden shadow-xl">
                        <div className="flex items-center justify-between gap-2 px-5 py-3 bg-[#14141a] border-b border-white/10">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-primary" />
                            <span className="text-sm font-bold text-white">{prodBlock.productName}</span>
                          </div>
                          <span className="text-[11px] font-mono text-zinc-400">
                            Base: {prodBlock.baseSlice.name}
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-white/[0.03] border-b border-white/10">
                                <th className="py-2.5 px-4 font-mono text-[11px] uppercase text-zinc-400 min-w-[180px]">
                                  Metric
                                </th>
                                {prodBlock.containerSlices.map((s) => {
                                  const isBase = s._id === prodBlock.baseSlice._id && s.hasProduct;
                                  return (
                                    <th
                                      key={s._id}
                                      className={`py-2.5 px-4 font-mono text-xs text-right min-w-[165px] ${
                                        isBase ? 'bg-primary/[0.07] text-primary' : 'text-white'
                                      }`}
                                    >
                                      <div className="flex items-center justify-end gap-1.5">
                                        <span className="font-bold">{s.name}</span>
                                        {isBase && (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-primary/20 text-primary border border-primary/40">
                                            Base
                                          </span>
                                        )}
                                      </div>
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>

                            <tbody className="divide-y divide-white/5 font-mono">
                              {COMPARISON_METRICS.map((metric) => (
                                <tr key={metric.key} className="hover:bg-white/[0.02]">
                                  <td className="py-2 px-4 text-zinc-300 font-sans font-semibold">
                                    {metric.label}
                                  </td>
                                  {prodBlock.containerSlices.map((s) => {
                                    const isBase = s._id === prodBlock.baseSlice._id;
                                    if (!s.hasProduct) {
                                      return (
                                        <td key={s._id} className="py-2 px-4 text-right text-zinc-600">
                                          —
                                        </td>
                                      );
                                    }
                                    const val = s[metric.key];
                                    const rel = calcRelativePct(val, prodBlock.baseSlice[metric.key]);
                                    return (
                                      <td
                                        key={s._id}
                                        className={`py-2 px-4 text-right ${
                                          isBase ? 'bg-primary/[0.04]' : ''
                                        }`}
                                      >
                                        <div className="flex items-center justify-end gap-2">
                                          <span className={`font-bold ${metric.color}`}>
                                            {metric.format(val)}
                                          </span>
                                          {!isBase && (
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${formatRelativeBadgeClass(
                                                rel,
                                                metric.lowerIsBetter
                                              )}`}
                                            >
                                              {rel.label}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {prodBlock.chartData.length >= 2 && (
                        <ComparisonMiniCharts
                          chartData={prodBlock.chartData}
                          baselineName={prodBlock.baseSlice.name}
                          wastageMode={wastageChartMode}
                          onChangeWastageMode={setWastageChartMode}
                          titlePrefix={prodBlock.productName}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </PageTransition>
  );
};

export default ContainerAnalytics;
