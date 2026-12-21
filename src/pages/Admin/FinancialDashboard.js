import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  IndianRupee,
  TrendingUp,
  TrendingDown,
  PieChart as PieChartIcon,
  BarChart3,
  Edit3,
  Copy,
  Download,
  X,
  Save,
  Sparkles,
  Layers,
  Calendar,
  ChevronDown,
  ChevronRight,
  Package,
  Wheat,
  Users,
  Home,
  Zap,
  Flame,
  Trash2,
  MoreHorizontal,
  Gift,
  Wrench
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  ComposedChart,
  Line
} from 'recharts';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { INVENTORY_MRP_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import PageTransition from '../PageTransition';
import { toast } from 'react-toastify';

const MONTH_LABELS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CATEGORY_DEFS = [
  {
    key: 'rm',
    label: 'Raw Material',
    shortLabel: 'RM',
    color: '#f59e0b',
    icon: Wheat,
    type: 'Variable',
    subs: [
      { key: 'production', label: 'Production' },
      { key: 'rnd', label: 'R&D' },
      { key: 'pantry', label: 'Pantry' }
    ]
  },
  {
    key: 'packaging',
    label: 'Packaging',
    shortLabel: 'Packaging',
    color: '#06b6d4',
    icon: Package,
    type: 'Variable',
    subs: [
      { key: 'primary', label: 'Primary' },
      { key: 'secondary', label: 'Secondary' }
    ]
  },
  {
    key: 'salary',
    label: 'Salary',
    shortLabel: 'Salary',
    color: '#8b5cf6',
    icon: Users,
    type: 'Mixed',
    subs: [
      { key: 'staff', label: 'Staff' },
      { key: 'workers', label: 'Workers' }
    ]
  },
  {
    key: 'rent',
    label: 'Rent',
    shortLabel: 'Rent',
    color: '#3b82f6',
    icon: Home,
    type: 'Fixed',
    subs: []
  },
  {
    key: 'electricity',
    label: 'Electricity',
    shortLabel: 'Electricity',
    color: '#eab308',
    icon: Zap,
    type: 'Variable',
    subs: []
  },
  {
    key: 'gas',
    label: 'Gas',
    shortLabel: 'Gas',
    color: '#f97316',
    icon: Flame,
    type: 'Variable',
    subs: []
  },
  {
    key: 'wastage',
    label: 'Wastage',
    shortLabel: 'Wastage',
    color: '#f43f5e',
    icon: Trash2,
    type: 'Variable',
    subs: [
      { key: 'fg', label: 'FG' },
      { key: 'pouch', label: 'Pouch' },
      { key: 'packingMat', label: 'Packing Mat' },
      { key: 'wastageKgCost', label: 'Wastage (kg)' }
    ]
  },
  {
    key: 'maintenance',
    label: 'Maintenance',
    shortLabel: 'Maint.',
    color: '#10b981',
    icon: Wrench,
    type: 'Fixed',
    subs: []
  },
  {
    key: 'festivities',
    label: 'Festivities',
    shortLabel: 'Festiv.',
    color: '#ec4899',
    icon: Gift,
    type: 'Variable',
    subs: [
      { key: 'bonus', label: 'Bonus' },
      { key: 'gifts', label: 'Gifts' },
      { key: 'food', label: 'Food' }
    ]
  },
  {
    key: 'misc',
    label: 'Misc',
    shortLabel: 'Misc',
    color: '#94a3b8',
    icon: MoreHorizontal,
    type: 'Variable',
    subs: []
  }
];

const formatINR = (val, decimals = 0) => {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })}`;
};

const formatCompactINR = (val) => {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${Math.round(abs)}`;
};

const getCatAmount = (rec, key) => {
  if (!rec) return 0;
  const val = rec[key];
  if (val && typeof val === 'object') return Number(val.total) || 0;
  return Number(val) || 0;
};

const getSubAmount = (rec, catKey, subKey) => {
  if (!rec || !rec[catKey] || typeof rec[catKey] !== 'object') return 0;
  return Number(rec[catKey][subKey]) || 0;
};

const createFormStateFromRecord = (rec) => ({
  revenue: {
    export: rec?.revenue?.export ? String(rec.revenue.export) : '',
    domestic: rec?.revenue?.domestic ? String(rec.revenue.domestic) : ''
  },
  packaging: {
    primary: rec?.packaging?.primary ? String(rec.packaging.primary) : '',
    secondary: rec?.packaging?.secondary ? String(rec.packaging.secondary) : ''
  },
  rm: {
    production: rec?.rm?.production ? String(rec.rm.production) : '',
    rnd: rec?.rm?.rnd ? String(rec.rm.rnd) : '',
    pantry: rec?.rm?.pantry ? String(rec.rm.pantry) : ''
  },
  salary: {
    staff: rec?.salary?.staff ? String(rec.salary.staff) : '',
    workers: rec?.salary?.workers ? String(rec.salary.workers) : ''
  },
  rent: rec?.rent ? String(rec.rent) : '',
  electricity: rec?.electricity ? String(rec.electricity) : '',
  gas: rec?.gas ? String(rec.gas) : '',
  wastage: {
    fg: rec?.wastage?.fg ? String(rec.wastage.fg) : '',
    pouch: rec?.wastage?.pouch ? String(rec.wastage.pouch) : '',
    packingMat: rec?.wastage?.packingMat ? String(rec.wastage.packingMat) : '',
    wastageKgCost: rec?.wastage?.wastageKgCost ? String(rec.wastage.wastageKgCost) : ''
  },
  misc: rec?.misc ? String(rec.misc) : '',
  miscNote: rec?.miscNote || '',
  festivities: {
    bonus: rec?.festivities?.bonus ? String(rec.festivities.bonus) : '',
    gifts: rec?.festivities?.gifts ? String(rec.festivities.gifts) : '',
    food: rec?.festivities?.food ? String(rec.festivities.food) : ''
  },
  maintenance: rec?.maintenance ? String(rec.maintenance) : '',
  maintenanceNote: rec?.maintenanceNote || '',
  pouchesProducedOverride:
    rec?.pouchesProducedOverride !== null && rec?.pouchesProducedOverride !== undefined
      ? String(rec.pouchesProducedOverride)
      : ''
});

const parseFormNum = (v) => {
  const n = parseFloat(v);
  return isNaN(n) || n < 0 ? 0 : n;
};

const FinancialDashboard = () => {
  const navigate = useNavigate();
  const { userinfo } = useSelector((state) => state.auth);
  const selectedYear = useSelector((state) => state.data?.year) || new Date().getFullYear();

  const [selectedPeriod, setSelectedPeriod] = useState(() => String(new Date().getMonth() + 1)); // '1'..'12' or 'ALL'
  const [monthsData, setMonthsData] = useState([]);
  const [prevYearDec, setPrevYearDec] = useState(null);
  const [erpRefs, setErpRefs] = useState({});
  const [loading, setLoading] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Interactive chart states
  const [activePieCategory, setActivePieCategory] = useState(null);
  const [barChartMode, setBarChartMode] = useState('SINGLE'); // 'SINGLE' | 'COMPARE_PREV'
  const [trendMode, setTrendMode] = useState('PNL'); // 'PNL' | 'CATEGORY'
  const [trendCategory, setTrendCategory] = useState('totalExpenses');
  const [expandedRows, setExpandedRows] = useState({});

  // Edit modal states
  const [showEditModal, setShowEditModal] = useState(false);
  const [editMonth, setEditMonth] = useState(() => new Date().getMonth() + 1);
  const [formState, setFormState] = useState(() => createFormStateFromRecord(null));
  const [saving, setSaving] = useState(false);
  const [copyingPrev, setCopyingPrev] = useState(false);

  const fetchOverview = useCallback(async (yr) => {
    try {
      setLoading(true);
      const res = await apiConnector(`${INVENTORY_MRP_URL}/financials?year=${yr}`, 'GET');
      if (res.data?.success) {
        setMonthsData(Array.isArray(res.data.months) ? res.data.months : []);
        setPrevYearDec(res.data.prevYearDec || null);
        setErpRefs(res.data.erpRefs || {});
      }
    } catch (err) {
      console.error(err);
      toast.error(err?.response?.data?.message || 'Failed to load financial data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview(selectedYear);
  }, [selectedYear, fetchOverview]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape' && showEditModal) setShowEditModal(false);
    };
    if (showEditModal) window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showEditModal]);

  // Aggregate either the selected single month or Full Year (ALL)
  const activeRecord = useMemo(() => {
    if (selectedPeriod !== 'ALL') {
      const mNum = Number(selectedPeriod);
      return monthsData.find((m) => m.month === mNum) || null;
    }

    const agg = {
      year: selectedYear,
      month: 0,
      hasEntry: monthsData.some((m) => m.hasEntry),
      revenue: { export: 0, domestic: 0, total: 0 },
      packaging: { primary: 0, secondary: 0, total: 0 },
      rm: { production: 0, rnd: 0, pantry: 0, total: 0 },
      salary: { staff: 0, workers: 0, total: 0 },
      rent: 0,
      electricity: 0,
      gas: 0,
      wastage: { fg: 0, pouch: 0, packingMat: 0, wastageKgCost: 0, total: 0 },
      misc: 0,
      miscNote: '',
      festivities: { bonus: 0, gifts: 0, food: 0, total: 0 },
      maintenance: 0,
      maintenanceNote: '',
      pouchesProducedOverride: null,
      totals: {
        totalRevenue: 0,
        totalExpenses: 0,
        fixedCosts: 0,
        variableCosts: 0,
        netProfit: 0,
        profitMarginPct: 0
      }
    };

    monthsData.forEach((m) => {
      agg.revenue.export += Number(m.revenue?.export) || 0;
      agg.revenue.domestic += Number(m.revenue?.domestic) || 0;
      agg.revenue.total += Number(m.revenue?.total) || 0;
      agg.packaging.primary += Number(m.packaging?.primary) || 0;
      agg.packaging.secondary += Number(m.packaging?.secondary) || 0;
      agg.packaging.total += Number(m.packaging?.total) || 0;
      agg.rm.production += Number(m.rm?.production) || 0;
      agg.rm.rnd += Number(m.rm?.rnd) || 0;
      agg.rm.pantry += Number(m.rm?.pantry) || 0;
      agg.rm.total += Number(m.rm?.total) || 0;
      agg.salary.staff += Number(m.salary?.staff) || 0;
      agg.salary.workers += Number(m.salary?.workers) || 0;
      agg.salary.total += Number(m.salary?.total) || 0;
      agg.rent += Number(m.rent) || 0;
      agg.electricity += Number(m.electricity) || 0;
      agg.gas += Number(m.gas) || 0;
      agg.wastage.fg += Number(m.wastage?.fg) || 0;
      agg.wastage.pouch += Number(m.wastage?.pouch) || 0;
      agg.wastage.packingMat += Number(m.wastage?.packingMat) || 0;
      agg.wastage.wastageKgCost += Number(m.wastage?.wastageKgCost) || 0;
      agg.wastage.total += Number(m.wastage?.total) || 0;
      agg.misc += Number(m.misc) || 0;
      agg.festivities.bonus += Number(m.festivities?.bonus) || 0;
      agg.festivities.gifts += Number(m.festivities?.gifts) || 0;
      agg.festivities.food += Number(m.festivities?.food) || 0;
      agg.festivities.total += Number(m.festivities?.total) || 0;
      agg.maintenance += Number(m.maintenance) || 0;
      agg.totals.totalRevenue += Number(m.totals?.totalRevenue) || 0;
      agg.totals.totalExpenses += Number(m.totals?.totalExpenses) || 0;
      agg.totals.fixedCosts += Number(m.totals?.fixedCosts) || 0;
      agg.totals.variableCosts += Number(m.totals?.variableCosts) || 0;
    });

    agg.totals.netProfit = parseFloat((agg.totals.totalRevenue - agg.totals.totalExpenses).toFixed(2));
    agg.totals.profitMarginPct =
      agg.totals.totalRevenue > 0
        ? parseFloat(((agg.totals.netProfit / agg.totals.totalRevenue) * 100).toFixed(2))
        : 0;
    return agg;
  }, [selectedPeriod, monthsData, selectedYear]);

  const previousRecord = useMemo(() => {
    if (selectedPeriod === 'ALL') return null;
    const mNum = Number(selectedPeriod);
    if (mNum === 1) return prevYearDec;
    return monthsData.find((m) => m.month === mNum - 1) || null;
  }, [selectedPeriod, monthsData, prevYearDec]);

  const previousPeriodLabel = useMemo(() => {
    if (selectedPeriod === 'ALL') return '';
    const mNum = Number(selectedPeriod);
    if (mNum === 1) return `Dec ${selectedYear - 1}`;
    return `${MONTH_SHORT[mNum - 2]} ${selectedYear}`;
  }, [selectedPeriod, selectedYear]);

  const activePeriodLabel =
    selectedPeriod === 'ALL'
      ? `Full Year ${selectedYear}`
      : `${MONTH_LABELS[Number(selectedPeriod) - 1]} ${selectedYear}`;

  // Effective pouches for Cost / Pouch unit economics
  const activePouches = useMemo(() => {
    if (selectedPeriod === 'ALL') {
      return monthsData.reduce((sum, m) => {
        const erpP = Number(erpRefs[m.month]?.pouchesFilled) || 0;
        const p =
          m.pouchesProducedOverride !== null && m.pouchesProducedOverride !== undefined
            ? Number(m.pouchesProducedOverride)
            : erpP;
        return sum + p;
      }, 0);
    }
    const mNum = Number(selectedPeriod);
    const erpP = Number(erpRefs[mNum]?.pouchesFilled) || 0;
    if (activeRecord?.pouchesProducedOverride !== null && activeRecord?.pouchesProducedOverride !== undefined) {
      return Number(activeRecord.pouchesProducedOverride) || 0;
    }
    return erpP;
  }, [selectedPeriod, monthsData, erpRefs, activeRecord]);

  const categoryBreakdown = useMemo(() => {
    const totalExp = activeRecord?.totals?.totalExpenses || 0;
    const totalRev = activeRecord?.totals?.totalRevenue || 0;

    return CATEGORY_DEFS.map((cat) => {
      const amount = getCatAmount(activeRecord, cat.key);
      const prevAmount = previousRecord ? getCatAmount(previousRecord, cat.key) : null;
      const diff = prevAmount !== null ? parseFloat((amount - prevAmount).toFixed(2)) : null;
      const diffPct =
        prevAmount !== null && prevAmount > 0
          ? parseFloat((((amount - prevAmount) / prevAmount) * 100).toFixed(1))
          : null;

      const subs = cat.subs.map((sub) => {
        const sAmt = getSubAmount(activeRecord, cat.key, sub.key);
        const sPrev = previousRecord ? getSubAmount(previousRecord, cat.key, sub.key) : null;
        const sDiff = sPrev !== null ? parseFloat((sAmt - sPrev).toFixed(2)) : null;
        return {
          ...sub,
          amount: sAmt,
          shareOfCat: amount > 0 ? parseFloat(((sAmt / amount) * 100).toFixed(1)) : 0,
          shareOfTotal: totalExp > 0 ? parseFloat(((sAmt / totalExp) * 100).toFixed(1)) : 0,
          perPouch: activePouches > 0 ? sAmt / activePouches : 0,
          prevAmount: sPrev,
          diff: sDiff
        };
      });

      return {
        ...cat,
        amount,
        prevAmount,
        diff,
        diffPct,
        shareOfTotal: totalExp > 0 ? parseFloat(((amount / totalExp) * 100).toFixed(1)) : 0,
        shareOfRevenue: totalRev > 0 ? parseFloat(((amount / totalRev) * 100).toFixed(1)) : 0,
        perPouch: activePouches > 0 ? amount / activePouches : 0,
        note: cat.key === 'misc' ? activeRecord?.miscNote : cat.key === 'maintenance' ? activeRecord?.maintenanceNote : '',
        subs
      };
    });
  }, [activeRecord, previousRecord, activePouches]);

  const pieData = useMemo(
    () => categoryBreakdown.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount),
    [categoryBreakdown]
  );

  const selectedPieObj = useMemo(() => {
    if (activePieCategory) {
      const found = categoryBreakdown.find((c) => c.key === activePieCategory);
      if (found) return found;
    }
    return pieData.find((c) => c.subs.length > 0) || pieData[0] || null;
  }, [activePieCategory, categoryBreakdown, pieData]);

  const barData = useMemo(
    () =>
      categoryBreakdown.map((c) => ({
        key: c.key,
        name: c.shortLabel,
        fullName: c.label,
        current: c.amount,
        previous: c.prevAmount || 0,
        color: c.color
      })),
    [categoryBreakdown]
  );

  const annualTrendData = useMemo(
    () =>
      monthsData.map((m) => {
        const row = {
          month: MONTH_SHORT[m.month - 1],
          monthNum: m.month,
          exportRev: Number(m.revenue?.export) || 0,
          domesticRev: Number(m.revenue?.domestic) || 0,
          totalRevenue: Number(m.totals?.totalRevenue) || 0,
          totalExpenses: Number(m.totals?.totalExpenses) || 0,
          netProfit: Number(m.totals?.netProfit) || 0
        };
        CATEGORY_DEFS.forEach((c) => {
          row[c.key] = getCatAmount(m, c.key);
        });
        return row;
      }),
    [monthsData]
  );

  const topDriver = useMemo(() => {
    if (pieData.length === 0) return null;
    return pieData[0];
  }, [pieData]);

  // Modal live totals
  const modalLiveSummary = useMemo(() => {
    const revExport = parseFormNum(formState.revenue.export);
    const revDom = parseFormNum(formState.revenue.domestic);
    const totalRev = revExport + revDom;

    const pkg = parseFormNum(formState.packaging.primary) + parseFormNum(formState.packaging.secondary);
    const rm = parseFormNum(formState.rm.production) + parseFormNum(formState.rm.rnd) + parseFormNum(formState.rm.pantry);
    const sal = parseFormNum(formState.salary.staff) + parseFormNum(formState.salary.workers);
    const rent = parseFormNum(formState.rent);
    const elec = parseFormNum(formState.electricity);
    const gas = parseFormNum(formState.gas);
    const waste =
      parseFormNum(formState.wastage.fg) +
      parseFormNum(formState.wastage.pouch) +
      parseFormNum(formState.wastage.packingMat) +
      parseFormNum(formState.wastage.wastageKgCost);
    const misc = parseFormNum(formState.misc);
    const fest =
      parseFormNum(formState.festivities.bonus) +
      parseFormNum(formState.festivities.gifts) +
      parseFormNum(formState.festivities.food);
    const maint = parseFormNum(formState.maintenance);

    const totalExp = pkg + rm + sal + rent + elec + gas + waste + misc + fest + maint;
    const profit = totalRev - totalExp;
    const margin = totalRev > 0 ? (profit / totalRev) * 100 : 0;

    return { totalRev, totalExp, profit, margin, pkg, rm, sal, waste, fest };
  }, [formState]);

  const openEditModalForMonth = (mNum) => {
    const targetMonth = mNum >= 1 && mNum <= 12 ? mNum : new Date().getMonth() + 1;
    const existing = monthsData.find((m) => m.month === targetMonth) || null;
    setEditMonth(targetMonth);
    setFormState(createFormStateFromRecord(existing));
    setShowEditModal(true);
  };

  const handleModalMonthSwitch = (newMonthNum) => {
    const mNum = Number(newMonthNum);
    const existing = monthsData.find((m) => m.month === mNum) || null;
    setEditMonth(mNum);
    setFormState(createFormStateFromRecord(existing));
  };

  const handleCopyPreviousMonth = async (mode = 'ALL') => {
    try {
      setCopyingPrev(true);
      const res = await apiConnector(
        `${INVENTORY_MRP_URL}/financials/${selectedYear}/${editMonth}/copy-previous`,
        'POST',
        { mode }
      );
      if (res.data?.success && res.data.data) {
        const src = res.data.data;
        if (mode === 'FIXED') {
          setFormState((prev) => ({
            ...prev,
            rent: src.rent ? String(src.rent) : prev.rent,
            salary: {
              ...prev.salary,
              staff: src.salary?.staff ? String(src.salary.staff) : prev.salary.staff
            },
            maintenance: src.maintenance ? String(src.maintenance) : prev.maintenance
          }));
          toast.success(`Copied fixed costs from ${MONTH_SHORT[res.data.source.month - 1]} ${res.data.source.year}`);
        } else {
          setFormState(createFormStateFromRecord(src));
          toast.success(`Copied all fields from ${MONTH_SHORT[res.data.source.month - 1]} ${res.data.source.year}`);
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'No previous month data available to copy');
    } finally {
      setCopyingPrev(false);
    }
  };

  const handleSaveMonth = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const payload = {
        revenue: {
          export: parseFormNum(formState.revenue.export),
          domestic: parseFormNum(formState.revenue.domestic)
        },
        packaging: {
          primary: parseFormNum(formState.packaging.primary),
          secondary: parseFormNum(formState.packaging.secondary)
        },
        rm: {
          production: parseFormNum(formState.rm.production),
          rnd: parseFormNum(formState.rm.rnd),
          pantry: parseFormNum(formState.rm.pantry)
        },
        salary: {
          staff: parseFormNum(formState.salary.staff),
          workers: parseFormNum(formState.salary.workers)
        },
        rent: parseFormNum(formState.rent),
        electricity: parseFormNum(formState.electricity),
        gas: parseFormNum(formState.gas),
        wastage: {
          fg: parseFormNum(formState.wastage.fg),
          pouch: parseFormNum(formState.wastage.pouch),
          packingMat: parseFormNum(formState.wastage.packingMat),
          wastageKgCost: parseFormNum(formState.wastage.wastageKgCost)
        },
        misc: parseFormNum(formState.misc),
        miscNote: formState.miscNote.trim(),
        festivities: {
          bonus: parseFormNum(formState.festivities.bonus),
          gifts: parseFormNum(formState.festivities.gifts),
          food: parseFormNum(formState.festivities.food)
        },
        maintenance: parseFormNum(formState.maintenance),
        maintenanceNote: formState.maintenanceNote.trim(),
        pouchesProducedOverride:
          formState.pouchesProducedOverride.trim() !== ''
            ? Math.round(parseFormNum(formState.pouchesProducedOverride))
            : null
      };

      const res = await apiConnector(
        `${INVENTORY_MRP_URL}/financials/${selectedYear}/${editMonth}`,
        'PUT',
        payload
      );
      if (res.data?.success) {
        toast.success(`Saved ${MONTH_LABELS[editMonth - 1]} ${selectedYear}`);
        setShowEditModal(false);
        setSelectedPeriod(String(editMonth));
        fetchOverview(selectedYear);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to save financial data');
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      const headers = {};
      if (userinfo?.token) {
        headers.Authorization = `Bearer ${userinfo.token}`;
      }
      const response = await fetch(
        `${INVENTORY_MRP_URL}/financials/export?year=${selectedYear}`,
        {
          method: 'GET',
          headers,
          credentials: 'include'
        }
      );
      if (!response.ok) {
        throw new Error('Failed to export Excel workbook');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `AGPL_Financial_Dashboard_${selectedYear}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded AGPL_Financial_Dashboard_${selectedYear}.xlsx`);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Excel export failed');
    } finally {
      setExportingExcel(false);
    }
  };

  const totalRev = activeRecord?.totals?.totalRevenue || 0;
  const totalExp = activeRecord?.totals?.totalExpenses || 0;
  const netProfit = activeRecord?.totals?.netProfit || 0;
  const marginPct = activeRecord?.totals?.profitMarginPct || 0;
  const fixedCosts = activeRecord?.totals?.fixedCosts || 0;
  const fixedPct = totalExp > 0 ? Math.round((fixedCosts / totalExp) * 100) : 0;
  const varPct = totalExp > 0 ? 100 - fixedPct : 0;
  const costPerPouch = activePouches > 0 ? totalExp / activePouches : 0;
  const revPerPouch = activePouches > 0 ? totalRev / activePouches : 0;

  const prevRev = previousRecord?.totals?.totalRevenue || 0;
  const prevExp = previousRecord?.totals?.totalExpenses || 0;
  const revMomPct = prevRev > 0 ? parseFloat((((totalRev - prevRev) / prevRev) * 100).toFixed(1)) : null;
  const expMomPct = prevExp > 0 ? parseFloat((((totalExp - prevExp) / prevExp) * 100).toFixed(1)) : null;

  const modalErpRef = erpRefs[editMonth] || {};

  const trendCategoryMeta = useMemo(() => {
    if (trendCategory === 'totalExpenses') return { label: 'Total Expenses', color: '#f59e0b' };
    const found = CATEGORY_DEFS.find((c) => c.key === trendCategory);
    return found ? { label: found.label, color: found.color } : { label: 'Total Expenses', color: '#f59e0b' };
  }, [trendCategory]);

  return (
    <PageTransition>
      <div className="min-h-screen bg-black text-white px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-[1600px] mx-auto space-y-6">
          {/* Top Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 hover:text-white transition-colors mb-2 group"
              >
                <ArrowLeft className="w-4 h-4 text-primary group-hover:-translate-x-1 transition-transform" />
                Back to Dashboard
              </button>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                  <IndianRupee className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    Financial Dashboard
                  </h1>
                  <p className="text-xs text-zinc-400 font-mono">{activePeriodLabel}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Period Selector */}
              <select
                value={selectedPeriod}
                onChange={(e) => {
                  setSelectedPeriod(e.target.value);
                  setActivePieCategory(null);
                }}
                className="h-9 bg-[#0e0e12] border border-white/15 rounded-xl px-3 text-xs font-semibold text-white focus:outline-none focus:border-primary cursor-pointer"
              >
                <option value="ALL">Full Year ({selectedYear})</option>
                {MONTH_LABELS.map((label, idx) => {
                  const mObj = monthsData.find((m) => m.month === idx + 1);
                  return (
                    <option key={label} value={String(idx + 1)}>
                      {label}
                      {mObj?.hasEntry ? ' ●' : ''}
                    </option>
                  );
                })}
              </select>

              {/* Edit Month */}
              <button
                type="button"
                onClick={() =>
                  openEditModalForMonth(
                    selectedPeriod === 'ALL' ? new Date().getMonth() + 1 : Number(selectedPeriod)
                  )
                }
                className="h-9 px-3.5 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-1.5 shadow-lg shadow-primary/20 transition-all"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {selectedPeriod === 'ALL' ? 'Edit Month' : `Edit ${MONTH_SHORT[Number(selectedPeriod) - 1]}`}
              </button>

              {/* Export Excel */}
              <button
                type="button"
                disabled={exportingExcel}
                onClick={handleExportExcel}
                title="Download Excel"
                className="h-9 w-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-24 flex justify-center">
              <Loader />
            </div>
          ) : (
            <>
              {/* KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {/* Revenue */}
                <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Revenue
                    </span>
                    {revMomPct !== null && (
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5 ${
                          revMomPct >= 0
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {revMomPct >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {revMomPct >= 0 ? '+' : ''}
                        {revMomPct}%
                      </span>
                    )}
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold font-mono text-white">
                    {formatINR(totalRev)}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                    <span>Exp: <strong className="text-blue-400">{formatCompactINR(activeRecord?.revenue?.export || 0)}</strong></span>
                    <span>Dom: <strong className="text-cyan-400">{formatCompactINR(activeRecord?.revenue?.domestic || 0)}</strong></span>
                  </div>
                </div>

                {/* Total Expenses */}
                <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Total Expenses
                    </span>
                    {expMomPct !== null && (
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5 ${
                          expMomPct <= 0
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {expMomPct >= 0 ? '+' : ''}
                        {expMomPct}%
                      </span>
                    )}
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold font-mono text-amber-400">
                    {formatINR(totalExp)}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                    <span>Fixed: <strong className="text-zinc-200">{fixedPct}%</strong></span>
                    <span>Var: <strong className="text-zinc-200">{varPct}%</strong></span>
                  </div>
                </div>

                {/* Net Profit */}
                <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Net Profit
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                        netProfit >= 0
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {marginPct.toFixed(1)}%
                    </span>
                  </div>
                  <div
                    className={`text-xl sm:text-2xl font-extrabold font-mono ${
                      netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatINR(netProfit)}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                    {totalRev > 0
                      ? `Expense Ratio: ${((totalExp / totalRev) * 100).toFixed(1)}%`
                      : 'Add revenue to view margin'}
                  </div>
                </div>

                {/* Cost per Pouch */}
                <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Cost / Pouch
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {activePouches > 0 ? `${activePouches.toLocaleString()} p` : 'No vol.'}
                    </span>
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold font-mono text-cyan-300">
                    {activePouches > 0 ? formatINR(costPerPouch, 2) : '—'}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                    <span>Rev/p: <strong className="text-zinc-200">{activePouches > 0 ? formatINR(revPerPouch, 2) : '—'}</strong></span>
                    <span>
                      Pft/p:{' '}
                      <strong className={revPerPouch - costPerPouch >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {activePouches > 0 ? formatINR(revPerPouch - costPerPouch, 2) : '—'}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Top Cost Driver */}
                <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Top Expense
                    </span>
                    {topDriver && (
                      <span
                        className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md"
                        style={{
                          backgroundColor: `${topDriver.color}22`,
                          color: topDriver.color
                        }}
                      >
                        {topDriver.shareOfTotal}%
                      </span>
                    )}
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold text-white truncate">
                    {topDriver ? topDriver.label : '—'}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                    {topDriver ? formatINR(topDriver.amount) : 'No expenses logged'}
                  </div>
                </div>
              </div>

              {/* Charts Row 1: Expense Share Pie + 10-Category Bar */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                {/* Pie / Donut Chart + Sub-Category Drilldown */}
                <div className="xl:col-span-5 rounded-2xl bg-[#0d0d11] border border-white/10 p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <PieChartIcon className="w-4 h-4 text-primary" />
                      Expense Share
                    </h2>
                    <span className="text-[11px] font-mono text-zinc-500">
                      Click slice for breakdown
                    </span>
                  </div>

                  {pieData.length === 0 ? (
                    <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center text-zinc-500 space-y-2">
                      <PieChartIcon className="w-8 h-8 opacity-30" />
                      <p className="text-xs">No expense data for {activePeriodLabel}.</p>
                      <button
                        type="button"
                        onClick={() =>
                          openEditModalForMonth(
                            selectedPeriod === 'ALL' ? new Date().getMonth() + 1 : Number(selectedPeriod)
                          )
                        }
                        className="text-xs text-primary hover:underline font-semibold"
                      >
                        Enter Monthly Data
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="h-[250px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={pieData}
                              dataKey="amount"
                              nameKey="label"
                              cx="50%"
                              cy="50%"
                              innerRadius={58}
                              outerRadius={95}
                              paddingAngle={2}
                              onClick={(entry) => setActivePieCategory(entry.key)}
                              style={{ cursor: 'pointer' }}
                            >
                              {pieData.map((entry) => (
                                <Cell
                                  key={entry.key}
                                  fill={entry.color}
                                  stroke={selectedPieObj?.key === entry.key ? '#ffffff' : 'transparent'}
                                  strokeWidth={selectedPieObj?.key === entry.key ? 2 : 0}
                                />
                              ))}
                            </Pie>
                            <RechartsTooltip
                              contentStyle={{
                                backgroundColor: '#111115',
                                border: '1px solid rgba(255,255,255,0.15)',
                                borderRadius: '12px',
                                fontSize: '12px',
                                color: '#fff'
                              }}
                              itemStyle={{ color: '#fff' }}
                              formatter={(value, name, props) => [
                                `${formatINR(value)} (${props?.payload?.shareOfTotal || 0}%)`,
                                name
                              ]}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Category Legend Pills */}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {pieData.map((c) => {
                          const isSel = selectedPieObj?.key === c.key;
                          return (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => setActivePieCategory(c.key)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-mono border inline-flex items-center gap-1.5 transition-all ${
                                isSel
                                  ? 'bg-white/15 border-white/30 text-white font-bold'
                                  : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                              }`}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: c.color }}
                              />
                              <span>{c.shortLabel}</span>
                              <span className="text-zinc-300">{c.shareOfTotal}%</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Sub-Category Drilldown Box */}
                      {selectedPieObj && (
                        <div className="mt-4 pt-3.5 border-t border-white/10 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: selectedPieObj.color }}
                              />
                              {selectedPieObj.label}
                            </span>
                            <span className="text-xs font-mono font-bold text-primary">
                              {formatINR(selectedPieObj.amount)} ({selectedPieObj.shareOfTotal}%)
                            </span>
                          </div>

                          {selectedPieObj.subs.length > 0 ? (
                            <div className="space-y-1.5">
                              {selectedPieObj.subs.map((sub) => (
                                <div key={sub.key} className="space-y-0.5">
                                  <div className="flex items-center justify-between text-[11px] font-mono">
                                    <span className="text-zinc-300">{sub.label}</span>
                                    <span className="text-zinc-200">
                                      {formatINR(sub.amount)}{' '}
                                      <span className="text-zinc-500">({sub.shareOfCat}%)</span>
                                    </span>
                                  </div>
                                  <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${Math.min(100, sub.shareOfCat)}%`,
                                        backgroundColor: selectedPieObj.color
                                      }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[11px] text-zinc-400 font-mono">
                              {selectedPieObj.note
                                ? `Note: ${selectedPieObj.note}`
                                : `${selectedPieObj.type} Cost Head`}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* 10-Category Bar Chart */}
                <div className="xl:col-span-7 rounded-2xl bg-[#0d0d11] border border-white/10 p-5 flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h2 className="text-sm font-bold text-white flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-primary" />
                      Category Breakdown
                    </h2>
                    {selectedPeriod !== 'ALL' && (
                      <div className="inline-flex rounded-lg bg-black border border-white/10 p-0.5">
                        <button
                          type="button"
                          onClick={() => setBarChartMode('SINGLE')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                            barChartMode === 'SINGLE'
                              ? 'bg-primary text-black'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Current
                        </button>
                        <button
                          type="button"
                          onClick={() => setBarChartMode('COMPARE_PREV')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                            barChartMode === 'COMPARE_PREV'
                              ? 'bg-primary text-black'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          vs {previousPeriodLabel}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-h-[300px] w-full">
                    <ResponsiveContainer width="100%" height={310}>
                      <BarChart data={barData} margin={{ top: 10, right: 12, left: 0, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis
                          dataKey="name"
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                          tickLine={false}
                          interval={0}
                          angle={-20}
                          textAnchor="end"
                        />
                        <YAxis
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) => formatCompactINR(v)}
                          width={64}
                        />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: '#111115',
                            border: '1px solid rgba(255,255,255,0.15)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                          formatter={(value, name) => [
                            formatINR(value),
                            name === 'current' ? activePeriodLabel : previousPeriodLabel
                          ]}
                        />
                        {barChartMode === 'COMPARE_PREV' && selectedPeriod !== 'ALL' ? (
                          <>
                            <Legend
                              wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }}
                              formatter={(val) =>
                                val === 'current' ? activePeriodLabel : previousPeriodLabel
                              }
                            />
                            <Bar dataKey="previous" fill="#52525b" radius={[5, 5, 0, 0]} maxBarSize={24} />
                            <Bar dataKey="current" fill="#f59e0b" radius={[5, 5, 0, 0]} maxBarSize={24} />
                          </>
                        ) : (
                          <Bar dataKey="current" radius={[6, 6, 0, 0]} maxBarSize={36}>
                            {barData.map((entry) => (
                              <Cell key={entry.key} fill={entry.color} />
                            ))}
                          </Bar>
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Charts Row 2: 12-Month Trend (Revenue vs Expense vs Profit OR Single Category Trend) */}
              <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-primary" />
                    Monthly Trend ({selectedYear})
                  </h2>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg bg-black border border-white/10 p-0.5">
                      <button
                        type="button"
                        onClick={() => setTrendMode('PNL')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                          trendMode === 'PNL'
                            ? 'bg-primary text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Revenue vs Expense
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendMode('CATEGORY')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                          trendMode === 'CATEGORY'
                            ? 'bg-primary text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Category Trend
                      </button>
                    </div>

                    {trendMode === 'CATEGORY' && (
                      <select
                        value={trendCategory}
                        onChange={(e) => setTrendCategory(e.target.value)}
                        className="h-7 bg-black border border-white/15 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-primary"
                      >
                        <option value="totalExpenses">Total Expenses</option>
                        {CATEGORY_DEFS.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="h-[290px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {trendMode === 'PNL' ? (
                      <ComposedChart data={annualTrendData} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) => formatCompactINR(v)}
                          width={64}
                        />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: '#111115',
                            border: '1px solid rgba(255,255,255,0.15)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          formatter={(value, name) => [formatINR(value), name]}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar
                          dataKey="exportRev"
                          name="Export Revenue"
                          stackId="rev"
                          fill="#3b82f6"
                          maxBarSize={22}
                        />
                        <Bar
                          dataKey="domesticRev"
                          name="Domestic Revenue"
                          stackId="rev"
                          fill="#06b6d4"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={22}
                        />
                        <Bar
                          dataKey="totalExpenses"
                          name="Total Expenses"
                          fill="#f59e0b"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={22}
                        />
                        <Line
                          type="monotone"
                          dataKey="netProfit"
                          name="Net Profit"
                          stroke="#10b981"
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: '#10b981' }}
                        />
                      </ComposedChart>
                    ) : (
                      <BarChart data={annualTrendData} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fill: '#a1a1aa', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) => formatCompactINR(v)}
                          width={64}
                        />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: '#111115',
                            border: '1px solid rgba(255,255,255,0.15)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          formatter={(value) => [formatINR(value), trendCategoryMeta.label]}
                        />
                        <Bar
                          dataKey={trendCategory}
                          name={trendCategoryMeta.label}
                          fill={trendCategoryMeta.color}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={32}
                        />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Detailed Category & Sub-Category Ledger Table */}
              <div className="rounded-2xl bg-[#0d0d11] border border-white/10 overflow-hidden">
                <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary" />
                    Expense Breakdown — {activePeriodLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      const allOpen = CATEGORY_DEFS.filter((c) => c.subs.length > 0).every(
                        (c) => expandedRows[c.key]
                      );
                      const next = {};
                      CATEGORY_DEFS.forEach((c) => {
                        if (c.subs.length > 0) next[c.key] = !allOpen;
                      });
                      setExpandedRows(next);
                    }}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {CATEGORY_DEFS.filter((c) => c.subs.length > 0).every((c) => expandedRows[c.key])
                      ? 'Collapse All'
                      : 'Expand All'}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[740px] text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/[0.04] border-b border-white/10 text-zinc-400 uppercase text-[10px] font-mono tracking-wider">
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-3 text-center">Type</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4 text-right">% of Spend</th>
                        <th className="py-3 px-4 text-right">% of Revenue</th>
                        <th className="py-3 px-4 text-right">₹ / Pouch</th>
                        {selectedPeriod !== 'ALL' && (
                          <th className="py-3 px-4 text-right">vs {previousPeriodLabel}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {categoryBreakdown.map((cat) => {
                        const Icon = cat.icon;
                        const hasSubs = cat.subs.length > 0;
                        const isExp = Boolean(expandedRows[cat.key]);

                        return (
                          <React.Fragment key={cat.key}>
                            <tr
                              onClick={() =>
                                hasSubs &&
                                setExpandedRows((prev) => ({ ...prev, [cat.key]: !prev[cat.key] }))
                              }
                              className={`transition-colors ${
                                hasSubs ? 'cursor-pointer hover:bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                              }`}
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  <span className="w-4 flex items-center justify-center text-zinc-500">
                                    {hasSubs ? (
                                      isExp ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-primary" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )
                                    ) : null}
                                  </span>
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: cat.color }}
                                  />
                                  <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                  <div>
                                    <span className="font-semibold text-white">{cat.label}</span>
                                    {cat.note && (
                                      <div className="text-[10px] text-zinc-500 truncate max-w-[240px]">
                                        {cat.note}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 text-zinc-400 border border-white/10">
                                  {cat.type}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-white">
                                {formatINR(cat.amount)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-zinc-300">
                                {cat.shareOfTotal}%
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-zinc-400">
                                {totalRev > 0 ? `${cat.shareOfRevenue}%` : '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-cyan-300">
                                {activePouches > 0 ? formatINR(cat.perPouch, 2) : '—'}
                              </td>
                              {selectedPeriod !== 'ALL' && (
                                <td className="py-3 px-4 text-right font-mono">
                                  {cat.diff === null ? (
                                    <span className="text-zinc-600">—</span>
                                  ) : cat.diff === 0 ? (
                                    <span className="text-zinc-500">0</span>
                                  ) : (
                                    <span className={cat.diff > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                                      {cat.diff > 0 ? '+' : ''}
                                      {formatCompactINR(cat.diff)}
                                      {cat.diffPct !== null ? ` (${cat.diffPct > 0 ? '+' : ''}${cat.diffPct}%)` : ''}
                                    </span>
                                  )}
                                </td>
                              )}
                            </tr>

                            {hasSubs &&
                              isExp &&
                              cat.subs.map((sub) => (
                                <tr key={`${cat.key}_${sub.key}`} className="bg-black/40">
                                  <td className="py-2 px-4 pl-14 text-zinc-400">{sub.label}</td>
                                  <td className="py-2 px-3 text-center text-[10px] font-mono text-zinc-600">
                                    Sub
                                  </td>
                                  <td className="py-2 px-4 text-right font-mono text-zinc-200">
                                    {formatINR(sub.amount)}
                                  </td>
                                  <td className="py-2 px-4 text-right font-mono text-zinc-500">
                                    {sub.shareOfTotal}%
                                  </td>
                                  <td className="py-2 px-4 text-right font-mono text-zinc-600">
                                    {totalRev > 0 ? `${((sub.amount / totalRev) * 100).toFixed(1)}%` : '—'}
                                  </td>
                                  <td className="py-2 px-4 text-right font-mono text-zinc-400">
                                    {activePouches > 0 ? formatINR(sub.perPouch, 2) : '—'}
                                  </td>
                                  {selectedPeriod !== 'ALL' && (
                                    <td className="py-2 px-4 text-right font-mono text-[11px]">
                                      {sub.diff === null || sub.diff === 0 ? (
                                        <span className="text-zinc-600">—</span>
                                      ) : (
                                        <span className={sub.diff > 0 ? 'text-rose-400/80' : 'text-emerald-400/80'}>
                                          {sub.diff > 0 ? '+' : ''}
                                          {formatCompactINR(sub.diff)}
                                        </span>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              ))}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-white/[0.06] border-t border-white/15 font-mono font-bold text-white">
                        <td className="py-3 px-4" colSpan={2}>
                          Total Expenses
                        </td>
                        <td className="py-3 px-4 text-right text-amber-400">{formatINR(totalExp)}</td>
                        <td className="py-3 px-4 text-right">100%</td>
                        <td className="py-3 px-4 text-right">
                          {totalRev > 0 ? `${((totalExp / totalRev) * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right text-cyan-300">
                          {activePouches > 0 ? formatINR(costPerPouch, 2) : '—'}
                        </td>
                        {selectedPeriod !== 'ALL' && (
                          <td className="py-3 px-4 text-right">
                            {expMomPct !== null ? (
                              <span className={expMomPct > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                                {expMomPct > 0 ? '+' : ''}
                                {expMomPct}%
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Clean Edit Month Modal (Portaled to document.body) */}
      {showEditModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setShowEditModal(false)}
            className="fixed inset-0 z-[9990] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#101014] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white"
            >
              {/* Modal Header */}
              <div className="px-4 sm:px-6 py-4 border-b border-white/10 bg-[#15151b] flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <IndianRupee className="w-5 h-5 text-primary shrink-0" />
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">Monthly Financials</h3>
                    <p className="text-[11px] font-mono text-zinc-400">
                      {MONTH_LABELS[editMonth - 1]} {selectedYear}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={editMonth}
                    onChange={(e) => handleModalMonthSwitch(e.target.value)}
                    className="h-8 bg-black border border-white/15 rounded-lg px-2.5 text-xs font-semibold text-white focus:outline-none focus:border-primary"
                  >
                    {MONTH_LABELS.map((lbl, idx) => (
                      <option key={lbl} value={idx + 1}>
                        {lbl}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={copyingPrev}
                    onClick={() => handleCopyPreviousMonth('ALL')}
                    className="h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40"
                    title="Copy all values from previous month"
                  >
                    <Copy className="w-3.5 h-3.5 text-primary" />
                    Copy Prev Month
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Live Summary Ribbon */}
              <div className="px-4 sm:px-6 py-2.5 bg-black/70 border-b border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono shrink-0">
                <div>
                  <span className="text-[10px] text-zinc-500 block">Revenue</span>
                  <strong className="text-white">{formatINR(modalLiveSummary.totalRev)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Expenses</span>
                  <strong className="text-amber-400">{formatINR(modalLiveSummary.totalExp)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Net Profit</span>
                  <strong className={modalLiveSummary.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {formatINR(modalLiveSummary.profit)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Margin</span>
                  <strong className={modalLiveSummary.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {modalLiveSummary.margin.toFixed(1)}%
                  </strong>
                </div>
              </div>

              {/* Scrollable Entry Form */}
              <form onSubmit={handleSaveMonth} className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
                {/* Revenue */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-blue-400">
                      Revenue
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.totalRev)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Export (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.revenue.export}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            revenue: { ...p.revenue, export: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Domestic (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.revenue.domestic}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            revenue: { ...p.revenue, domestic: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* 1. Packaging */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                      1. Packaging
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.pkg)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Primary (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.packaging.primary}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            packaging: { ...p.packaging, primary: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Secondary (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.packaging.secondary}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            packaging: { ...p.packaging, secondary: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Raw Material */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      2. Raw Material (RM)
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.rm)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Production (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.rm.production}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            rm: { ...p.rm, production: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                      {(modalErpRef.grnSpend > 0 || modalErpRef.kitchenIssueRmCost > 0) && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-mono text-zinc-500">
                          {modalErpRef.grnSpend > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormState((p) => ({
                                  ...p,
                                  rm: { ...p.rm, production: String(modalErpRef.grnSpend) }
                                }))
                              }
                              className="inline-flex items-center gap-0.5 hover:text-amber-300 transition-colors"
                              title="Use ERP GRN Spend"
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              GRN: {formatINR(modalErpRef.grnSpend)}
                            </button>
                          )}
                          {modalErpRef.kitchenIssueRmCost > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormState((p) => ({
                                  ...p,
                                  rm: { ...p.rm, production: String(modalErpRef.kitchenIssueRmCost) }
                                }))
                              }
                              className="inline-flex items-center gap-0.5 hover:text-amber-300 transition-colors"
                              title="Use ERP Kitchen Issue RM Cost"
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              Issues: {formatINR(modalErpRef.kitchenIssueRmCost)}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">R&amp;D (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.rm.rnd}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            rm: { ...p.rm, rnd: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Pantry (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.rm.pantry}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            rm: { ...p.rm, pantry: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Salary */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-violet-400">
                      3. Salary
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.sal)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Staff (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.salary.staff}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            salary: { ...p.salary, staff: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Workers (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.salary.workers}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            salary: { ...p.salary, workers: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                      {modalErpRef.workerSalaryRef > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormState((p) => ({
                              ...p,
                              salary: { ...p.salary, workers: String(modalErpRef.workerSalaryRef) }
                            }))
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-violet-300 transition-colors"
                          title="Use ERP shift worker labour cost"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          ERP ref: {formatINR(modalErpRef.workerSalaryRef)} ({modalErpRef.totalWorkersManShifts}w)
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Rent, 5. Electricity, 6. Gas */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-yellow-400 block">
                    4. Rent &bull; 5. Electricity &bull; 6. Gas
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Rent (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.rent}
                        onChange={(e) => setFormState((p) => ({ ...p, rent: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Electricity (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.electricity}
                        onChange={(e) => setFormState((p) => ({ ...p, electricity: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Gas (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.gas}
                        onChange={(e) => setFormState((p) => ({ ...p, gas: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* 7. Wastage */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-rose-400">
                      7. Wastage
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.waste)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">FG (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.wastage.fg}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            wastage: { ...p.wastage, fg: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                      {modalErpRef.leakedXrayPouches > 0 && (
                        <div className="mt-1 text-[10px] font-mono text-zinc-500">
                          ERP ref: {modalErpRef.leakedXrayPouches.toLocaleString()} leaked/xray
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Pouch (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.wastage.pouch}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            wastage: { ...p.wastage, pouch: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                      {modalErpRef.emptyWastagePouches > 0 && (
                        <div className="mt-1 text-[10px] font-mono text-zinc-500">
                          ERP ref: {modalErpRef.emptyWastagePouches.toLocaleString()} empty
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Packing Mat (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.wastage.packingMat}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            wastage: { ...p.wastage, packingMat: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] text-zinc-400 mb-1"
                        title="FG cost minus Pouch cost for filling wastage"
                      >
                        Wastage (kg) (₹)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.wastage.wastageKgCost}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            wastage: { ...p.wastage, wastageKgCost: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                      {modalErpRef.fillingWastageKg > 0 && (
                        <div className="mt-1 text-[10px] font-mono text-zinc-500">
                          ERP ref: {modalErpRef.fillingWastageKg.toLocaleString()} kg
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 9. Festivities */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-pink-400">
                      9. Festivities
                    </span>
                    <span className="text-xs font-mono text-zinc-300">
                      {formatINR(modalLiveSummary.fest)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Bonus (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.festivities.bonus}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            festivities: { ...p.festivities, bonus: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Gifts (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.festivities.gifts}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            festivities: { ...p.festivities, gifts: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Food (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.festivities.food}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            festivities: { ...p.festivities, food: e.target.value }
                          }))
                        }
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* 8. Misc & 10. Maintenance */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300 block">
                      8. Misc
                    </span>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Amount (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.misc}
                        onChange={(e) => setFormState((p) => ({ ...p, misc: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Note</label>
                      <input
                        type="text"
                        placeholder="Optional note"
                        value={formState.miscNote}
                        onChange={(e) => setFormState((p) => ({ ...p, miscNote: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 block">
                      10. Maintenance
                    </span>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Amount (₹)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={formState.maintenance}
                        onChange={(e) => setFormState((p) => ({ ...p, maintenance: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Note</label>
                      <input
                        type="text"
                        placeholder="Optional note"
                        value={formState.maintenanceNote}
                        onChange={(e) => setFormState((p) => ({ ...p, maintenanceNote: e.target.value }))}
                        className="w-full h-9 bg-black border border-white/15 rounded-lg px-3 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* Optional Pouches Produced Override for ₹/Pouch */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300">
                        Pouches Produced (Optional)
                      </label>
                      <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                        ERP ref: {(modalErpRef.pouchesFilled || 0).toLocaleString()} filled
                        {modalErpRef.pouchesPacked > 0
                          ? ` • ${modalErpRef.pouchesPacked.toLocaleString()} packed`
                          : ''}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      placeholder={
                        modalErpRef.pouchesFilled
                          ? String(modalErpRef.pouchesFilled)
                          : 'Auto from ERP'
                      }
                      value={formState.pouchesProducedOverride}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, pouchesProducedOverride: e.target.value }))
                      }
                      className="w-full sm:w-48 h-9 bg-black border border-white/15 rounded-lg px-3 text-xs font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-1.5 shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : 'Save Month'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </PageTransition>
  );
};

export default FinancialDashboard;
