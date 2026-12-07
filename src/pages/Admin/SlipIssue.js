import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  FileSpreadsheet,
  ClipboardList,
  ReceiptText,
  Download,
  Search,
  Calendar,
  Building2,
  Layers,
  Hash,
  FileCheck2,
  X,
  RefreshCw
} from 'lucide-react';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { INVENTORY_MRP_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { toast } from 'react-toastify';

const BATCH_MONTH_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

const buildAgBatchCode = (dateStr) => {
  let d = new Date();
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, day] = dateStr.split('-').map(Number);
    d = new Date(y, m - 1, day);
  }
  const yy = String(d.getFullYear()).slice(-2);
  const mLetter = BATCH_MONTH_LETTERS[d.getMonth()] || 'A';
  const dd = String(d.getDate()).padStart(2, '0');
  return `AG${yy}${mLetter}${dd}`;
};

const formatDateDMY = (isoStr) => {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
  const [y, m, d] = isoStr.split('-');
  return `${d}/${m}/${y}`;
};

const formatQty = (val) => {
  if (val === null || val === undefined || val === '') return '0';
  const num = Number(val);
  if (isNaN(num)) return '0';
  return num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
};

const getRecipeStandardYieldKg = (rec) => {
  if (!rec) return 0;
  if (Number(rec.batchCookedWeightKg) > 0) return Number(rec.batchCookedWeightKg);
  if (Number(rec.cookedBatchWeight) > 0) return Number(rec.cookedBatchWeight);
  if (Array.isArray(rec.ingredients) && rec.ingredients.length > 0) {
    const sumKg = rec.ingredients.reduce((acc, ing) => {
      const u = String(ing.unit || 'kg').trim().toLowerCase();
      const mult = u === 'g' || u === 'gm' || u === 'ml' ? 0.001 : 1;
      return acc + (Number(ing.edibleQuantity) || 0) * mult;
    }, 0);
    if (sumKg > 0) return parseFloat(sumKg.toFixed(4));
  }
  return 100;
};

const SlipIssue = () => {
  const navigate = useNavigate();
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedBuyer, setSelectedBuyer] = useState('');
  const [recipeSearch, setRecipeSearch] = useState('');
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [activeRecipe, setActiveRecipe] = useState(null);

  const [calcBasis, setCalcBasis] = useState('BATCH'); // 'BATCH' | 'YIELD'
  const [noOfBatches, setNoOfBatches] = useState('1');
  const [recipeYield, setRecipeYield] = useState('');
  const [givenYield, setGivenYield] = useState('');

  const [slipDate, setSlipDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [issueSlipNo, setIssueSlipNo] = useState('');
  const [batchNo, setBatchNo] = useState('');

  const [downloadingKR, setDownloadingKR] = useState(false);
  const [downloadingSS, setDownloadingSS] = useState(false);

  const fetchRecipes = async () => {
    try {
      setLoading(true);
      const res = await apiConnector(`${INVENTORY_MRP_URL}/recipes`, 'GET');
      if (res.data?.success) {
        const sorted = [...(res.data.data || [])].sort((a, b) => {
          const bComp = (a.buyerName || '').localeCompare(b.buyerName || '', undefined, {
            sensitivity: 'base'
          });
          if (bComp !== 0) return bComp;
          return (a.productName || '').localeCompare(b.productName || '', undefined, {
            sensitivity: 'base'
          });
        });
        setRecipes(sorted);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load recipes for slip generation');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecipes();
  }, []);

  const buyers = useMemo(
    () => Array.from(new Set(recipes.map((r) => (r.buyerName || '').trim()).filter(Boolean))).sort(),
    [recipes]
  );

  const filteredRecipes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    return recipes.filter((r) => {
      if (
        selectedBuyer &&
        (r.buyerName || '').trim().toLowerCase() !== selectedBuyer.trim().toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (r.productName || '').toLowerCase().includes(q) ||
        (r.buyerName || '').toLowerCase().includes(q)
      );
    });
  }, [recipes, selectedBuyer, recipeSearch]);

  const handleSelectRecipe = (recId) => {
    setSelectedRecipeId(recId);
    setRecipeSearch('');
    if (!recId) {
      setActiveRecipe(null);
      setRecipeYield('');
      setGivenYield('');
      setNoOfBatches('1');
      return;
    }
    const rec = recipes.find((r) => r._id === recId);
    setActiveRecipe(rec || null);
    if (rec) {
      const stdY = getRecipeStandardYieldKg(rec);
      setRecipeYield(String(stdY));
      setGivenYield(String(stdY));
      setNoOfBatches('1');
    }
  };

  const handleCalcBasisChange = (basis) => {
    setCalcBasis(basis);
    if (!activeRecipe) return;
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe);
    const bNum = parseFloat(noOfBatches) || 1;
    if (basis === 'YIELD') {
      if (!recipeYield && stdY > 0) setRecipeYield(String(stdY));
      setGivenYield(String(parseFloat((stdY * bNum).toFixed(4))));
    } else {
      const gNum = parseFloat(givenYield);
      if (stdY > 0 && !isNaN(gNum) && gNum > 0) {
        setNoOfBatches(String(parseFloat((gNum / stdY).toFixed(4))));
      }
    }
  };

  const previewRows = useMemo(() => {
    if (!activeRecipe || !Array.isArray(activeRecipe.ingredients)) return [];
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe) || 1;
    const bNum = Math.max(0, parseFloat(noOfBatches) || 0);
    const gNum = Math.max(0, parseFloat(givenYield) || 0);
    const scaleFactor = calcBasis === 'YIELD' ? (stdY > 0 ? gNum / stdY : 0) : bNum;

    return activeRecipe.ingredients.map((ing, idx) => {
      const u = String(ing.unit || 'kg').trim().toLowerCase();
      const unitMult = u === 'g' || u === 'gm' || u === 'ml' ? 0.001 : 1;
      const baseEdibleKg = (Number(ing.edibleQuantity) || 0) * unitMult;
      const lossFactor = Number(ing.lossFactor) || 1.0;
      const baseGrossKg = baseEdibleKg * lossFactor;

      const kitchenQtyKg = parseFloat((baseEdibleKg * scaleFactor).toFixed(4));
      const storeScaledQtyKg = parseFloat((baseGrossKg * scaleFactor).toFixed(4));
      const displayUnit = u === 'g' || u === 'gm' ? 'kg' : u === 'ml' ? 'L' : ing.unit || 'kg';

      return {
        idx: idx + 1,
        materialName: ing.materialName || '',
        materialCode: ing.materialCode || '',
        edibleQuantity: Number(ing.edibleQuantity) || 0,
        lossFactor,
        baseEdibleKg: parseFloat(baseEdibleKg.toFixed(4)),
        baseGrossKg: parseFloat(baseGrossKg.toFixed(4)),
        kitchenQtyKg,
        storeScaledQtyKg,
        unit: displayUnit,
        rawUnit: ing.unit || 'kg'
      };
    });
  }, [activeRecipe, calcBasis, noOfBatches, recipeYield, givenYield]);

  const effectiveTargetYieldKg = useMemo(() => {
    if (!activeRecipe) return 0;
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe);
    if (calcBasis === 'YIELD') return parseFloat(givenYield) || 0;
    const bNum = parseFloat(noOfBatches) || 0;
    return parseFloat((stdY * bNum).toFixed(4));
  }, [activeRecipe, calcBasis, noOfBatches, recipeYield, givenYield]);

  const totals = useMemo(() => {
    const kitchenTotal = previewRows.reduce((s, r) => s + r.kitchenQtyKg, 0);
    const storeBaseTotal = previewRows.reduce((s, r) => s + r.baseGrossKg, 0);
    const storeScaledTotal = previewRows.reduce((s, r) => s + r.storeScaledQtyKg, 0);
    return {
      kitchenTotal: parseFloat(kitchenTotal.toFixed(4)),
      storeBaseTotal: parseFloat(storeBaseTotal.toFixed(4)),
      storeScaledTotal: parseFloat(storeScaledTotal.toFixed(4))
    };
  }, [previewRows]);

  const buildPayload = () => {
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe) || 100;
    const bNum = parseFloat(noOfBatches) || 1;
    const gNum = parseFloat(givenYield) || stdY;
    return {
      recipeId: activeRecipe._id,
      productName: activeRecipe.productName,
      buyerName: activeRecipe.buyerName || '',
      calcBasis,
      batches: bNum,
      recipeYieldKg: stdY,
      givenYieldKg: gNum,
      dateStr: formatDateDMY(slipDate),
      issueSlipNo: issueSlipNo.trim(),
      batchNo: batchNo.trim(),
      ingredients: (activeRecipe.ingredients || []).map((ing) => ({
        materialName: ing.materialName,
        materialCode: ing.materialCode || '',
        edibleQuantity: ing.edibleQuantity,
        lossFactor: ing.lossFactor || 1.0,
        unit: ing.unit || 'kg'
      }))
    };
  };

  const triggerSlipDownload = async (type) => {
    if (!activeRecipe) {
      toast.warn('Please select a recipe first');
      return;
    }
    const isKR = type === 'KITCHEN_REQ';
    const endpoint = isKR
      ? `${INVENTORY_MRP_URL}/slips/kitchen-requisition`
      : `${INVENTORY_MRP_URL}/slips/store-slip`;
    const safeProd = (activeRecipe.productName || 'Recipe')
      .replace(/[^a-zA-Z0-9_\- ]/g, '')
      .trim()
      .replace(/\s+/g, '_');
    const filename = isKR
      ? `Kitchen_Requisition_${safeProd}.xlsx`
      : `Store_Slip_${safeProd}.xlsx`;

    try {
      if (isKR) setDownloadingKR(true);
      else setDownloadingSS(true);

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(buildPayload())
      });

      if (!response.ok) {
        throw new Error(`Failed to generate ${isKR ? 'Kitchen Requisition' : 'Store Slip'} Excel`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      toast.success(
        `Downloaded ${isKR ? 'Kitchen Requisition' : 'Store Slip'} (${filename})`
      );
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Excel export failed');
    } finally {
      if (isKR) setDownloadingKR(false);
      else setDownloadingSS(false);
    }
  };

  const handleDownloadBoth = async () => {
    if (!activeRecipe) {
      toast.warn('Please select a recipe first');
      return;
    }
    await triggerSlipDownload('KITCHEN_REQ');
    setTimeout(() => {
      triggerSlipDownload('STORE_SLIP');
    }, 350);
  };

  if (loading) return <Loader />;

  return (
    <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
      <div className="w-full space-y-6 text-start">
        {/* Back to Dashboard */}
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-white transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 text-primary group-hover:-translate-x-1 transition-transform" />
          Back to Dashboard
        </button>

        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                Raw Materials &amp; MRP
              </span>
              <span className="text-zinc-500 text-xs font-mono">&bull; Standardized Slip Generator</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
              <FileSpreadsheet className="w-7 h-7 text-primary" />
              Slip Issue
            </h1>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Generate exact-format <strong className="text-emerald-400">Kitchen Requisition (Without Factor)</strong> and{' '}
              <strong className="text-primary">Store Slip (After Factor)</strong> Excel sheets straight from Recipe Master.
            </p>
          </div>

          {/* One-click Export Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!activeRecipe || downloadingKR}
              onClick={() => triggerSlipDownload('KITCHEN_REQ')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ClipboardList className="w-4 h-4" />
              {downloadingKR ? 'Generating...' : 'Kitchen Requisition (.xlsx)'}
            </button>

            <button
              type="button"
              disabled={!activeRecipe || downloadingSS}
              onClick={() => triggerSlipDownload('STORE_SLIP')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold shadow-lg shadow-primary/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ReceiptText className="w-4 h-4" />
              {downloadingSS ? 'Generating...' : 'Store Slip (.xlsx)'}
            </button>

            <button
              type="button"
              disabled={!activeRecipe || downloadingKR || downloadingSS}
              onClick={handleDownloadBoth}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4 text-primary" />
              Download Both
            </button>
            <button
              type="button"
              onClick={fetchRecipes}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-300 hover:text-white text-xs font-semibold transition-all"
              title="Refresh recipe list from Recipe Master"
            >
              <RefreshCw className="w-3.5 h-3.5 text-primary" />
              Refresh ({recipes.length})
            </button>
          </div>
        </div>

        {/* Configuration Card */}
        <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/90 p-5 sm:p-6 space-y-5 shadow-2xl backdrop-blur-xl">
          {/* Row 1: Buyer, Search, Recipe Selector */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                Filter by Buyer
              </label>
              <select
                value={selectedBuyer}
                onChange={(e) => {
                  setSelectedBuyer(e.target.value);
                  setRecipeSearch('');
                  setSelectedRecipeId('');
                  setActiveRecipe(null);
                }}
                className="w-full bg-black border border-white/15 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-primary"
              >
                <option value="" className="bg-[#111111] text-white">
                  All Buyers ({buyers.length}) — {recipes.length} Recipes
                </option>
                {buyers.map((b) => (
                  <option key={b} value={b} className="bg-[#111111] text-white">
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-primary" />
                Search Recipe
              </label>
              <div className="relative">
                <input
                  type="text"
                  autoComplete="off"
                  name="slip-recipe-search-filter"
                  placeholder="Type product or buyer name..."
                  value={recipeSearch}
                  onChange={(e) => setRecipeSearch(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl pl-3.5 pr-8 py-2.5 text-xs sm:text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-primary"
                />
                {recipeSearch && (
                  <button
                    type="button"
                    onClick={() => setRecipeSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    title="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-primary" />
                Select Recipe / Product *
              </label>
              <select
                value={selectedRecipeId}
                onChange={(e) => handleSelectRecipe(e.target.value)}
                className="w-full bg-black border border-primary/40 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white font-semibold focus:outline-none focus:border-primary"
              >
                <option value="" className="bg-[#111111] text-white">
                  -- Choose Recipe ({filteredRecipes.length}) --
                </option>
                {filteredRecipes.map((r) => (
                  <option key={r._id} value={r._id} className="bg-[#111111] text-white">
                    {r.buyerName ? `[${r.buyerName}] ` : ''}
                    {r.productName} ({formatQty(getRecipeStandardYieldKg(r))} kg)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Calculation Basis (By Batch / By Yield) + Slip Metadata */}
          {activeRecipe && (
            <div className="pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              {/* Toggle Basis */}
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Scale By
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-black p-1 rounded-xl border border-white/10">
                  <button
                    type="button"
                    onClick={() => handleCalcBasisChange('BATCH')}
                    className={`py-2 rounded-lg text-xs font-bold transition-all ${
                      calcBasis === 'BATCH'
                        ? 'bg-primary text-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    By Batch
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCalcBasisChange('YIELD')}
                    className={`py-2 rounded-lg text-xs font-bold transition-all ${
                      calcBasis === 'YIELD'
                        ? 'bg-emerald-500 text-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    By Yield
                  </button>
                </div>
              </div>

              {/* Batch or Yield Input */}
              {calcBasis === 'BATCH' ? (
                <div>
                  <label className="block text-xs font-medium text-primary mb-1.5">
                    No. of Batches
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={noOfBatches}
                    onChange={(e) => setNoOfBatches(e.target.value)}
                    className="w-full bg-black border border-primary/40 rounded-xl px-3.5 py-2 text-sm text-primary font-mono font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                      Recipe Yield (kg)
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      value={recipeYield}
                      onChange={(e) => setRecipeYield(e.target.value)}
                      className="w-full bg-black border border-white/15 rounded-xl px-2.5 py-2 text-xs text-zinc-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-400 mb-1.5">
                      Given Yield (kg)
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      value={givenYield}
                      onChange={(e) => setGivenYield(e.target.value)}
                      className="w-full bg-black border border-emerald-500/50 rounded-xl px-2.5 py-2 text-xs text-emerald-300 font-mono font-bold focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              )}

              {/* Date */}
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  Date (on Slip)
                </label>
                <input
                  type="date"
                  value={slipDate}
                  onChange={(e) => setSlipDate(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-primary"
                />
              </div>

              {/* Issue Slip No */}
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5 flex items-center gap-1.5">
                  <FileCheck2 className="w-3.5 h-3.5 text-primary" />
                  Issue Slip No. (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. SLIP-01"
                  value={issueSlipNo}
                  onChange={(e) => setIssueSlipNo(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-zinc-600 focus:outline-none focus:border-primary"
                />
              </div>

              {/* Batch No. (B.NO.) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-zinc-400 flex items-center gap-1">
                    <Hash className="w-3.5 h-3.5 text-primary" />
                    Batch No. (B.NO.)
                  </label>
                  <button
                    type="button"
                    onClick={() => setBatchNo(buildAgBatchCode(slipDate))}
                    className="text-[10px] font-mono text-primary hover:underline"
                    title="Auto-fill AG{YY}{MonthLetter}{DD} batch code"
                  >
                    + {buildAgBatchCode(slipDate)}
                  </button>
                </div>
                <input
                  type="text"
                  placeholder={`e.g. ${buildAgBatchCode(slipDate)}`}
                  value={batchNo}
                  onChange={(e) => setBatchNo(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono uppercase placeholder-zinc-600 focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}
        </div>

        {/* Live Side-by-Side Slip Preview OR Clickable All Recipes Grid */}
        {!activeRecipe ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-zinc-200 flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                Available Recipes ({filteredRecipes.length} of {recipes.length})
              </h2>
              {(selectedBuyer || recipeSearch) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBuyer('');
                    setRecipeSearch('');
                  }}
                  className="text-xs text-primary hover:underline font-semibold"
                >
                  Show All {recipes.length} Recipes
                </button>
              )}
            </div>

            {filteredRecipes.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/70 p-12 text-center space-y-2">
                <FileSpreadsheet className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
                <p className="text-base font-bold text-zinc-300">No Matching Recipes Found</p>
                <p className="text-xs text-zinc-500">
                  Clear the buyer filter or search text above, or add recipes in Recipe Master &amp; BOM.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredRecipes.map((r) => (
                  <button
                    key={r._id}
                    type="button"
                    onClick={() => handleSelectRecipe(r._id)}
                    className="text-left p-4 rounded-xl bg-[#0d0d0d]/90 hover:bg-[#16161b] border border-white/10 hover:border-primary/50 transition-all group space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-primary/15 text-primary border border-primary/30 truncate">
                        {r.buyerName || 'General'}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                        {(r.ingredients || []).length} ing.
                      </span>
                    </div>
                    <div className="text-sm font-bold text-white group-hover:text-primary transition-colors line-clamp-2">
                      {r.productName}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400 flex items-center justify-between pt-1 border-t border-white/5">
                      <span>Yield: {formatQty(getRecipeStandardYieldKg(r))} kg</span>
                      <span className="text-primary opacity-70 group-hover:opacity-100">Open →</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-white/[0.03] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <span>{activeRecipe.productName}</span>
                  {activeRecipe.buyerName && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-primary/15 text-primary border border-primary/30">
                      {activeRecipe.buyerName}
                    </span>
                  )}
                </h2>
                <p className="text-[11px] text-zinc-400 font-mono mt-0.5">
                  {previewRows.length} Ingredients &bull; Target Batch Yield:{' '}
                  <strong className="text-white">{formatQty(effectiveTargetYieldKg)} kg</strong> &bull;
                  Kitchen Req = <span className="text-emerald-400">Edible Qty (No Factor)</span> &bull;
                  Store Slip = <span className="text-primary">Gross Qty (After Loss Factor)</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectRecipe('')}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-zinc-300 hover:text-white font-semibold transition-all"
              >
                All Recipes ({recipes.length})
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#141414] border-b border-white/10 text-zinc-400 font-mono">
                    <th className="py-3.5 px-4 w-12 text-center">S.No</th>
                    <th className="py-3.5 px-4">Ingredient / Material Description</th>
                    <th className="py-3.5 px-3 text-center">AGPL Code</th>
                    <th className="py-3.5 px-3 text-center text-orange-400">Loss Factor</th>
                    <th className="py-3.5 px-4 text-right text-emerald-400 font-bold">
                      Kitchen Requisition Qty
                      <span className="block text-[10px] font-normal text-emerald-400/70">
                        (Without Factor)
                      </span>
                    </th>
                    <th className="py-3.5 px-4 text-right text-zinc-300">
                      Store Slip Base (Col F)
                      <span className="block text-[10px] font-normal text-zinc-500">
                        (1-Batch After Factor)
                      </span>
                    </th>
                    <th className="py-3.5 px-4 text-right text-primary font-bold">
                      Store Slip Req Qty (Col G)
                      <span className="block text-[10px] font-normal text-primary/70">
                        (Scaled After Factor)
                      </span>
                    </th>
                    <th className="py-3.5 px-3 text-center">Unit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {previewRows.map((row) => (
                    <tr key={row.idx} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-zinc-500">{row.idx}</td>
                      <td className="py-3 px-4 font-semibold text-white">{row.materialName}</td>
                      <td className="py-3 px-3 text-center font-mono text-zinc-400">
                        {row.materialCode || '—'}
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-orange-400">
                        {formatQty(row.lossFactor)}x
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                        {formatQty(row.kitchenQtyKg)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-zinc-300">
                        {formatQty(row.baseGrossKg)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-primary">
                        {formatQty(row.storeScaledQtyKg)}
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-zinc-400">{row.unit}</td>
                    </tr>
                  ))}

                  {/* Totals Row */}
                  <tr className="bg-[#141414] border-t-2 border-white/20 font-mono text-xs font-bold text-white">
                    <td colSpan={4} className="py-3.5 px-4 text-primary uppercase">
                      Total Ingredient Weight (Avg. Yield/Batch: {formatQty(effectiveTargetYieldKg)} kg)
                    </td>
                    <td className="py-3.5 px-4 text-right text-emerald-400">
                      {formatQty(totals.kitchenTotal)} kg
                    </td>
                    <td className="py-3.5 px-4 text-right text-zinc-300">
                      {formatQty(totals.storeBaseTotal)} kg
                    </td>
                    <td className="py-3.5 px-4 text-right text-primary">
                      {formatQty(totals.storeScaledTotal)} kg
                    </td>
                    <td className="py-3.5 px-3 text-center text-zinc-400">kg</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SlipIssue;
