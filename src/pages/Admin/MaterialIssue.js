import React, { useState, useEffect, useRef } from 'react';
import {
  UtensilsCrossed,
  CheckCircle2,
  History,
  ArrowLeft,
  AlertTriangle,
  Calendar,
  Users,
  ChevronDown,
  ChevronRight,
  Trash2,
  Scale,
  Recycle,
  Search,
  X,
  ThermometerSnowflake,
  Package,
  Plus
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { INVENTORY_MRP_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { toast } from 'react-toastify';

const format3Decimals = (val) => {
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

// Same pouch-per-batch logic as Purchase Planner
const getNominalPouchYield = (rec, packSizeVal) => {
  if (!rec) return 250;
  const pSize = Number(packSizeVal);
  if (Number(rec.batchCookedWeightKg) > 0 && pSize > 0) {
    return Number(rec.batchCookedWeightKg) / pSize;
  }
  const stdY = getRecipeStandardYieldKg(rec);
  if (stdY > 0 && pSize > 0) {
    return stdY / pSize;
  }
  return Number(rec.nominalBatchYieldPouches) || 250;
};

const getRecipePackSizes = (rec) => {
  if (!rec || !Array.isArray(rec.packSizes)) return [];
  const seen = new Set();
  const list = [];
  rec.packSizes.forEach((ps) => {
    const n = Number(ps);
    if (!isNaN(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      list.push(n);
    }
  });
  return list;
};

const formatPackSizeOption = (ps) => {
  const n = Number(ps);
  if (isNaN(n) || n <= 0) return String(ps || '');
  return n >= 1 ? `${n} kg` : `${Math.round(n * 1000)} g`;
};

const isNonStandardUnit = (unit) => {
  if (!unit) return false;
  const u = String(unit).trim().toLowerCase();
  if (!u) return false;
  return !['kg', 'kgs', 'g', 'gm', 'gms', 'l', 'ltr', 'ml'].includes(u);
};

const getMaterialVariants = (mat) => {
  if (!mat) return [];
  const arr = Array.isArray(mat.unitWeightVariants)
    ? mat.unitWeightVariants.map(Number).filter((n) => !isNaN(n) && n > 0)
    : [];
  if (arr.length === 0 && mat.unitWeightKg && Number(mat.unitWeightKg) > 0) {
    arr.push(Number(mat.unitWeightKg));
  }
  return arr;
};

const formatGrnLabel = (grnNo) => {
  const s = String(grnNo || '').trim();
  if (!s) return 'GRN';
  return /^grn/i.test(s) ? s : `GRN ${s}`;
};

const getLocalDateStr = (d = new Date()) => {
  const dateObj = d instanceof Date ? d : new Date(d);
  if (isNaN(dateObj.getTime())) return '';
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const allocateGrnsFifo = (activeGrns = [], targetQty = 0, usedByGrnMap = new Map(), preselectBlankIfZero = false) => {
  const available = (activeGrns || [])
    .map((g) => {
      const usedBefore = usedByGrnMap.get(String(g.ledgerId)) || 0;
      const availForRow = Math.max(0, parseFloat(((Number(g.remainingQty) || 0) - usedBefore).toFixed(4)));
      return { ...g, availForRow };
    })
    .filter((g) => g.availForRow > 0);

  if (available.length === 0) return [];

  if (targetQty <= 0) {
    if (!preselectBlankIfZero) return [];
    const first = available[0];
    return [
      {
        ledgerId: first.ledgerId,
        grnNumber: first.grnNumber,
        lotNumber: first.lotNumber || '',
        maxQty: first.availForRow,
        unit: first.unit || 'kg',
        quantity: ''
      }
    ];
  }

  let remNeed = parseFloat(Number(targetQty).toFixed(4));
  const allocations = [];
  for (const g of available) {
    if (remNeed <= 0) break;
    const take = Math.min(g.availForRow, remNeed);
    const roundedTake = parseFloat(take.toFixed(4));
    if (roundedTake > 0) {
      allocations.push({
        ledgerId: g.ledgerId,
        grnNumber: g.grnNumber,
        lotNumber: g.lotNumber || '',
        maxQty: g.availForRow,
        unit: g.unit || 'kg',
        quantity: String(roundedTake)
      });
      usedByGrnMap.set(String(g.ledgerId), (usedByGrnMap.get(String(g.ledgerId)) || 0) + roundedTake);
      remNeed = parseFloat((remNeed - roundedTake).toFixed(4));
    }
  }
  return allocations;
};

const ING_HISTORY_STORAGE_KEY = 'agpl_recipe_ing_history_v1';
const MAX_ING_HISTORY = 5;

const loadStoredIngHistory = () => {
  try {
    const raw = localStorage.getItem(ING_HISTORY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveStoredIngHistory = (mapObj) => {
  try {
    localStorage.setItem(ING_HISTORY_STORAGE_KEY, JSON.stringify(mapObj));
  } catch {
    // ignore storage errors
  }
};

const MaterialIssue = ({
  embedded = false,
  onSlipContextChange = null,
  slipControls = null,
  batchCode = '',
  onBatchCodeReset = null,
  onRequireBatchFocus = null
}) => {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [issues, setIssues] = useState([]);
  const [expandedIssueId, setExpandedIssueId] = useState(null);
  const [issueMode, setIssueMode] = useState('RECIPE'); // 'RECIPE' or 'ORDER'
  const [orderDateFilter, setOrderDateFilter] = useState('TODAY'); // 'TODAY', 'TOMORROW', 'ALL'
  const [selectedBuyer, setSelectedBuyer] = useState('');
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [recipeSearch, setRecipeSearch] = useState('');
  const [recipeDropdownOpen, setRecipeDropdownOpen] = useState(false);
  const [recipeSearchDirty, setRecipeSearchDirty] = useState(false);
  const [recipeHighlightIdx, setRecipeHighlightIdx] = useState(0);
  const recipeComboboxRef = useRef(null);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [activeRecipe, setActiveRecipe] = useState(null);
  const [activeOrder, setActiveOrder] = useState(null);
  const [calcBasis, setCalcBasis] = useState('BATCH'); // 'BATCH', 'YIELD', or 'POUCHES'
  const [noOfBatches, setNoOfBatches] = useState('1');
  const [recipeYield, setRecipeYield] = useState('');
  const [givenYield, setGivenYield] = useState('');
  const [pouchPackSize, setPouchPackSize] = useState('');
  const [targetPouches, setTargetPouches] = useState('');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [localBatchCode, setLocalBatchCode] = useState('');
  const [issueItems, setIssueItems] = useState([]);
  const [substitutedRmByRow, setSubstitutedRmByRow] = useState({});
  const [ingHistoryMap, setIngHistoryMap] = useState(() => loadStoredIngHistory());
  const [swapModalRowIdx, setSwapModalRowIdx] = useState(null);
  const [swapPopoverPos, setSwapPopoverPos] = useState({ top: 100, left: 100, width: 310 });
  const [swapSearch, setSwapSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStartDate, setHistoryStartDate] = useState('');
  const [historyEndDate, setHistoryEndDate] = useState('');

  useEffect(() => {
    fetchInitialData();
  }, []);

  useEffect(() => {
    const handleOutside = (e) => {
      if (recipeComboboxRef.current && !recipeComboboxRef.current.contains(e.target)) {
        setRecipeDropdownOpen(false);
        setRecipeSearchDirty(false);
        if (activeRecipe) {
          setRecipeSearch(
            `${activeRecipe.productName}${activeRecipe.buyerName ? ` (${activeRecipe.buyerName})` : ''}`
          );
        } else if (!selectedRecipeId) {
          setRecipeSearch('');
        }
      }
    };
    if (recipeDropdownOpen) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [recipeDropdownOpen, activeRecipe, selectedRecipeId]);

  useEffect(() => {
    if (typeof onSlipContextChange === 'function') {
      const resolvedRecipe = activeRecipe || activeOrder?.items?.[0]?.recipe || null;
      onSlipContextChange({
        activeRecipe: resolvedRecipe,
        activeOrder,
        calcBasis,
        noOfBatches,
        recipeYield,
        givenYield,
        pouchPackSize,
        targetPouches,
        issueDate,
        issueItems
      });
    }
  }, [
    onSlipContextChange,
    activeRecipe,
    activeOrder,
    calcBasis,
    noOfBatches,
    recipeYield,
    givenYield,
    pouchPackSize,
    targetPouches,
    issueDate,
    issueItems
  ]);

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const [orderRes, issueRes, rmRes, recRes] = await Promise.all([
        apiConnector(`${INVENTORY_MRP_URL}/production-orders?status=PLANNED`, 'GET'),
        apiConnector(`${INVENTORY_MRP_URL}/material-issues`, 'GET'),
        apiConnector(`${INVENTORY_MRP_URL}/raw-materials?includeGrns=true`, 'GET'),
        apiConnector(`${INVENTORY_MRP_URL}/recipes`, 'GET')
      ]);

      if (orderRes.data?.success) setOrders(orderRes.data.data);
      if (issueRes.data?.success) setIssues(issueRes.data.data);
      if (rmRes.data?.success) setRawMaterials(rmRes.data.data);
      if (recRes.data?.success) setRecipes(recRes.data.data);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load kitchen issue data');
    } finally {
      setLoading(false);
    }
  };

  const buyers = Array.from(new Set(recipes.map((r) => r.buyerName?.trim()).filter(Boolean))).sort();

  const filteredRecipes = (selectedBuyer
    ? recipes.filter((r) => (r.buyerName || '').trim().toLowerCase() === selectedBuyer.trim().toLowerCase())
    : recipes
  )
    .slice()
    .sort((a, b) => (a.productName || '').localeCompare(b.productName || ''));

  const suggestedRecipes =
    recipeSearchDirty && recipeSearch.trim()
      ? filteredRecipes.filter((r) => {
          const q = recipeSearch.trim().toLowerCase();
          const pName = (r.productName || '').toLowerCase();
          const bName = (r.buyerName || '').toLowerCase();
          return pName.includes(q) || bName.includes(q) || `${pName} (${bName})`.includes(q);
        })
      : filteredRecipes;

  const isToday = (dateStr) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  };

  const isTomorrow = (dateStr) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    const tom = new Date();
    tom.setDate(tom.getDate() + 1);
    return (
      d.getFullYear() === tom.getFullYear() &&
      d.getMonth() === tom.getMonth() &&
      d.getDate() === tom.getDate()
    );
  };

  const getFilteredOrders = (filter) => {
    if (filter === 'TODAY') return orders.filter((o) => isToday(o.productionDate));
    if (filter === 'TOMORROW') return orders.filter((o) => isTomorrow(o.productionDate));
    return orders;
  };

  const getOrderCount = (filter) => {
    return getFilteredOrders(filter).length;
  };

  const filteredOrders = getFilteredOrders(orderDateFilter);

  const handleModeSwitch = (newMode) => {
    setIssueMode(newMode);
    setSelectedRecipeId('');
    setRecipeSearch('');
    setRecipeDropdownOpen(false);
    setRecipeSearchDirty(false);
    setSelectedOrderId('');
    setActiveRecipe(null);
    setActiveOrder(null);
    setIssueItems([]);
    setSubstitutedRmByRow({});
    setNoOfBatches('1');
    setRecipeYield('');
    setGivenYield('');
    setPouchPackSize('');
    setTargetPouches('');
  };

  const handleRecipeSelect = (recId) => {
    setSelectedRecipeId(recId);
    setSubstitutedRmByRow({});
    setRecipeDropdownOpen(false);
    setRecipeSearchDirty(false);
    if (!recId) {
      setActiveRecipe(null);
      setRecipeSearch('');
      setIssueItems([]);
      setRecipeYield('');
      setGivenYield('');
      setPouchPackSize('');
      setTargetPouches('');
      return;
    }
    const rec = recipes.find((r) => r._id === recId);
    setActiveRecipe(rec);
    setRecipeSearch(rec ? `${rec.productName}${rec.buyerName ? ` (${rec.buyerName})` : ''}` : '');
    setActiveOrder(null);
    setSelectedOrderId('');
    const stdYield = getRecipeStandardYieldKg(rec);
    const recPackSizes = getRecipePackSizes(rec);
    const defPackSize = recPackSizes.length > 0 ? String(recPackSizes[0]) : '';
    const nomPouches = getNominalPouchYield(rec, defPackSize);
    setRecipeYield(String(stdYield));
    setGivenYield(String(stdYield));
    setPouchPackSize(defPackSize);
    setTargetPouches(nomPouches > 0 ? String(Math.round(nomPouches)) : '');
    setNoOfBatches('1'); // single batch by default
    recalculateIssueItems(rec, null, 1, rawMaterials, calcBasis, stdYield, stdYield, {});
  };

  const handleOrderSelect = (ordId) => {
    setSelectedOrderId(ordId);
    setSubstitutedRmByRow({});
    if (!ordId) {
      setActiveOrder(null);
      setIssueItems([]);
      setRecipeYield('');
      setGivenYield('');
      setPouchPackSize('');
      setTargetPouches('');
      return;
    }
    const ord = orders.find((o) => o._id === ordId);
    setActiveRecipe(null);
    setActiveOrder(ord);
    setSelectedRecipeId('');
    const firstItem = ord?.items?.[0];
    const batchCount = firstItem?.batches ? String(firstItem.batches) : '1';
    const bNum = parseFloat(batchCount) || 1;
    const ordRec = firstItem?.recipe;
    const stdYield = getRecipeStandardYieldKg(ordRec);
    const targetOrderYield = parseFloat((stdYield * bNum).toFixed(4));
    const ordRecPackSizes = getRecipePackSizes(ordRec);
    const defPackSize = firstItem?.packSize
      ? String(firstItem.packSize)
      : ordRecPackSizes.length > 0
      ? String(ordRecPackSizes[0])
      : '';
    const nomPouches = getNominalPouchYield(ordRec, defPackSize);
    const defPouches = firstItem?.targetPouches
      ? String(firstItem.targetPouches)
      : nomPouches > 0
      ? String(Math.round(bNum * nomPouches))
      : '';
    setRecipeYield(String(stdYield));
    setGivenYield(String(targetOrderYield));
    setPouchPackSize(defPackSize);
    setTargetPouches(defPouches);
    setNoOfBatches(batchCount);
    recalculateIssueItems(null, ord, bNum, rawMaterials, calcBasis, stdYield, targetOrderYield, {});
  };

  const buildIssueRow = (
    ing,
    rowKey,
    validBatches,
    materials,
    cumulativeIssuedByRm,
    usedByGrnMap,
    basis = 'BATCH',
    rYieldVal = 0,
    gYieldVal = 0,
    subMap = {},
    sourceRecipeId = null,
    sourceIngIdx = null
  ) => {
    let unitMultiplier = 1;
    const ingUnitLower = String(ing.unit || 'kg').trim().toLowerCase();
    if (ingUnitLower === 'g' || ingUnitLower === 'gm') unitMultiplier = 0.001;
    if (ingUnitLower === 'ml') unitMultiplier = 0.001;

    const baseEdibleKg = Number(ing.edibleQuantity || 0) * unitMultiplier;
    const baseGrossKg = baseEdibleKg * (Number(ing.lossFactor) || 1.0);

    let recipeEdibleKg = 0;
    let recipeGrossKg = 0;

    if (basis === 'YIELD') {
      const rY = parseFloat(rYieldVal) || 0;
      const gY = parseFloat(gYieldVal) || 0;
      // First divide by yield in recipe, then multiply by given yield:
      // Ingredient A = Qty of A * (Given Yield / Recipe Yield)
      if (rY > 0 && gY >= 0) {
        recipeEdibleKg = parseFloat(((baseEdibleKg / rY) * gY).toFixed(4));
        recipeGrossKg = parseFloat(((baseGrossKg / rY) * gY).toFixed(4));
      }
    } else {
      // By Batch: simply multiply by number of batches
      recipeEdibleKg = parseFloat((baseEdibleKg * validBatches).toFixed(4));
      recipeGrossKg = parseFloat((baseGrossKg * validBatches).toFixed(4));
    }

    const targetUnit =
      ingUnitLower === 'g' || ingUnitLower === 'gm'
        ? 'kg'
        : ingUnitLower === 'ml'
        ? 'L'
        : ing.unit || 'kg';

    const defaultMatchedRm = materials.find(
      (rm) =>
        (ing.rawMaterial && String(rm._id) === String(ing.rawMaterial)) ||
        rm.name.trim().toLowerCase() === ing.materialName.trim().toLowerCase()
    );

    const substitutedRm = subMap && subMap[rowKey] ? subMap[rowKey] : null;
    const matchedRm = substitutedRm || defaultMatchedRm;

    const rmKey = matchedRm ? String(matchedRm._id) : ing.materialName.trim().toLowerCase();
    const availStock = matchedRm ? matchedRm.currentStock || 0 : 0;
    const stockUnit = matchedRm ? matchedRm.baseUnit : targetUnit;
    const variants = getMaterialVariants(matchedRm);
    const isRmNonStd = isNonStandardUnit(stockUnit);

    const selectedVariantKg =
      isRmNonStd && variants.length > 0
        ? Number(variants[0])
        : isRmNonStd && matchedRm?.unitWeightKg
        ? Number(matchedRm.unitWeightKg)
        : null;

    // Recipe quantities ALWAYS remain in the recipe's own unit (kg)
    const theoreticalEdibleQty = recipeEdibleKg;
    const theoreticalGrossQty = recipeGrossKg;

    const activeGrns = Array.isArray(matchedRm?.activeGrns) ? matchedRm.activeGrns : [];
    const grnAllocations = allocateGrnsFifo(
      activeGrns,
      isRmNonStd ? 0 : theoreticalGrossQty,
      usedByGrnMap,
      isRmNonStd
    );
    const allocatedGrnSum = grnAllocations.reduce((s, a) => s + (parseFloat(a.quantity) || 0), 0);

    // If material has non-zero GRNs, prefill Issue Stock from auto-allocated GRNs; otherwise fall back to theoreticalGrossQty
    const actualIssued = isRmNonStd
      ? ''
      : activeGrns.length > 0
      ? parseFloat(allocatedGrnSum.toFixed(4))
      : theoreticalGrossQty;
    const actualIssuedNum = parseFloat(actualIssued) || 0;
    const previouslyIssued = cumulativeIssuedByRm.get(rmKey) || 0;
    const remaining = parseFloat((availStock - previouslyIssued - actualIssuedNum).toFixed(4));
    cumulativeIssuedByRm.set(rmKey, previouslyIssued + actualIssuedNum);

    return {
      rowKey,
      sourceRecipeId,
      sourceIngIdx,
      rawMaterialId: matchedRm ? matchedRm._id : ing.rawMaterial,
      materialName: matchedRm ? matchedRm.name : ing.materialName,
      originalMaterialName: defaultMatchedRm ? defaultMatchedRm.name : ing.materialName,
      isSubstituted: Boolean(
        substitutedRm &&
          String(substitutedRm._id) !== String(defaultMatchedRm?._id || ing.rawMaterial || '')
      ),
      edibleBase: Number(ing.edibleQuantity || 0),
      lossFactor: Number(ing.lossFactor) || 1.0,
      unitMultiplier,
      recipeEdibleKg,
      recipeGrossKg,
      variants,
      unitWeightKg: selectedVariantKg,
      theoreticalEdibleQty,
      theoreticalGrossQty,
      availableStock: availStock,
      activeGrns,
      grnAllocations,
      actualIssuedQty: actualIssued,
      remainingStock: remaining,
      unit: stockUnit,
      stockUnit,
      recipeUnit: targetUnit,
      notes: ing.notes || ''
    };
  };

  const recalculateIssueItems = (
    rec,
    ord,
    batchesVal,
    currentMaterials,
    basisOverride,
    recipeYieldOverride,
    givenYieldOverride,
    subMapOverride
  ) => {
    const materials = currentMaterials || rawMaterials;
    const basis = basisOverride || calcBasis;
    const bNum = parseFloat(batchesVal);
    const validBatches = isNaN(bNum) || bNum < 0 ? 0 : bNum;
    const rYieldVal = recipeYieldOverride !== undefined ? recipeYieldOverride : recipeYield;
    const gYieldVal = givenYieldOverride !== undefined ? givenYieldOverride : givenYield;
    const activeSubMap = subMapOverride !== undefined ? subMapOverride : substitutedRmByRow;
    const items = [];
    const cumulativeIssuedByRm = new Map();
    const usedByGrnMap = new Map();

    if (rec && rec.ingredients) {
      const effectiveRecipeYield = parseFloat(rYieldVal) || getRecipeStandardYieldKg(rec);
      rec.ingredients.forEach((ing, ingIdx) => {
        const rmKey = ing.rawMaterial || ing.materialName.trim().toLowerCase();
        items.push(
          buildIssueRow(
            ing,
            `${rmKey}_${ingIdx}`,
            validBatches,
            materials,
            cumulativeIssuedByRm,
            usedByGrnMap,
            basis,
            effectiveRecipeYield,
            gYieldVal,
            activeSubMap,
            rec._id,
            ingIdx
          )
        );
      });
    } else if (ord && ord.items) {
      ord.items.forEach((item, ordItemIdx) => {
        const recipe = item.recipe;
        if (!recipe || !recipe.ingredients) return;
        const effectiveRecipeYield = parseFloat(rYieldVal) || getRecipeStandardYieldKg(recipe);

        recipe.ingredients.forEach((ing, ingIdx) => {
          const rmKey = ing.rawMaterial || ing.materialName.trim().toLowerCase();
          items.push(
            buildIssueRow(
              ing,
              `${rmKey}_${ordItemIdx}_${ingIdx}`,
              validBatches,
              materials,
              cumulativeIssuedByRm,
              usedByGrnMap,
              basis,
              effectiveRecipeYield,
              gYieldVal,
              activeSubMap,
              recipe._id,
              ingIdx
            )
          );
        });
      });
    }

    setIssueItems(items);
  };

  const computePopoverPosition = (triggerEl) => {
    if (!triggerEl || typeof window === 'undefined') {
      return { top: 120, left: 120, width: 300 };
    }
    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sideMargin = 14;
    const topMargin = 72;
    const bottomMargin = 56;
    const popWidth = Math.min(310, vw - sideMargin * 2);
    const popHeight = 330;

    // Open right beside the icon; if not enough horizontal room, clamp within viewport
    let left = rect.right + 10;
    if (left + popWidth > vw - sideMargin) {
      left = Math.max(sideMargin, Math.min(rect.left, vw - popWidth - sideMargin));
    }

    // Center vertically beside the clicked ingredient row (shifted slightly above),
    // and keep a comfortable gap above the bottom edge of the screen
    const iconCenterY = rect.top + rect.height / 2;
    let top = Math.round(iconCenterY - popHeight * 0.55);
    if (top + popHeight > vh - bottomMargin) {
      top = Math.max(topMargin, vh - popHeight - bottomMargin);
    }
    if (top < topMargin) {
      top = topMargin;
    }

    return { top, left, width: popWidth };
  };

  const getSlotKey = (sourceRecipeId, sourceIngIdx, rowKey) => {
    if (sourceRecipeId && sourceIngIdx !== null && sourceIngIdx !== undefined) {
      return `${sourceRecipeId}_${sourceIngIdx}`;
    }
    return rowKey || 'default_slot';
  };

  const getSlotHistory = (sourceRecipeId, sourceIngIdx, rowKey, ingObj, mapOverride) => {
    const activeMap = mapOverride || ingHistoryMap;
    const slotKey = getSlotKey(sourceRecipeId, sourceIngIdx, rowKey);
    const localList = Array.isArray(activeMap[slotKey]) ? activeMap[slotKey] : [];
    const dbList = Array.isArray(ingObj?.ingredientHistory) ? ingObj.ingredientHistory : [];

    const merged = [];
    const seen = new Set();

    const pushUnique = (entry) => {
      if (!entry || !entry.materialName) return;
      const normName = String(entry.materialName).trim().toLowerCase();
      if (!normName || seen.has(normName)) return;
      seen.add(normName);
      merged.push({
        rawMaterial: entry.rawMaterial || entry.rawMaterialId || null,
        materialName: String(entry.materialName).trim(),
        materialCode: entry.materialCode || '',
        storageType: entry.storageType || 'Ambient'
      });
    };

    // Prioritize local history (which may include unconfirmed session swaps), then DB history, then current recipe ingredient
    localList.forEach(pushUnique);
    dbList.forEach(pushUnique);
    if (ingObj && ingObj.materialName) {
      pushUnique({
        rawMaterial: ingObj.rawMaterial || ingObj.rawMaterialId || null,
        materialName: ingObj.materialName,
        materialCode: ingObj.materialCode || '',
        storageType: ingObj.storageType || 'Ambient'
      });
    }

    return merged.slice(0, MAX_ING_HISTORY);
  };

  const applyRmToIssueRow = (rowIdx, newRm, nextSubMapOverride) => {
    if (rowIdx === null || rowIdx === undefined || !issueItems[rowIdx] || !newRm) return;
    const targetRow = issueItems[rowIdx];
    const nextSubMap =
      nextSubMapOverride !== undefined
        ? nextSubMapOverride
        : {
            ...substitutedRmByRow,
            [targetRow.rowKey]: newRm
          };
    setSubstitutedRmByRow(nextSubMap);

    const stockUnit = newRm.baseUnit || 'kg';
    const variants = getMaterialVariants(newRm);
    const isRmNonStd = isNonStandardUnit(stockUnit);
    const selectedVariantKg =
      isRmNonStd && variants.length > 0
        ? Number(variants[0])
        : isRmNonStd && newRm.unitWeightKg
        ? Number(newRm.unitWeightKg)
        : null;

    const activeGrns = Array.isArray(newRm.activeGrns) ? newRm.activeGrns : [];
    const grnAllocations = allocateGrnsFifo(
      activeGrns,
      isRmNonStd ? 0 : targetRow.theoreticalGrossQty,
      new Map(),
      isRmNonStd
    );
    const allocatedSum = grnAllocations.reduce((s, a) => s + (parseFloat(a.quantity) || 0), 0);

    const updated = [...issueItems];
    updated[rowIdx] = {
      ...targetRow,
      rawMaterialId: newRm._id,
      materialName: newRm.name,
      isSubstituted:
        newRm.name.trim().toLowerCase() !==
        (targetRow.originalMaterialName || '').trim().toLowerCase(),
      availableStock: newRm.currentStock || 0,
      unit: stockUnit,
      stockUnit,
      variants,
      unitWeightKg: selectedVariantKg,
      activeGrns,
      grnAllocations,
      actualIssuedQty: isRmNonStd
        ? ''
        : activeGrns.length > 0
        ? parseFloat(allocatedSum.toFixed(4))
        : targetRow.theoreticalGrossQty
    };

    // Recalculate remainingStock progressively across all rows
    const cumulative = new Map();
    updated.forEach((it) => {
      const rmKey = String(it.rawMaterialId || it.materialName).trim().toLowerCase();
      const usedBefore = cumulative.get(rmKey) || 0;
      const numVal = parseFloat(it.actualIssuedQty);
      const thisIssued = isNaN(numVal) ? 0 : numVal;
      it.remainingStock = parseFloat(((it.availableStock || 0) - usedBefore - thisIssued).toFixed(4));
      cumulative.set(rmKey, usedBefore + thisIssued);
    });

    setIssueItems(updated);
  };

  const openIngredientSwapModal = (idx, e) => {
    if (e) e.stopPropagation();
    if (swapModalRowIdx === idx) {
      setSwapModalRowIdx(null);
      return;
    }
    if (e?.currentTarget) {
      setSwapPopoverPos(computePopoverPosition(e.currentTarget));
    }
    setSwapModalRowIdx(idx);
    setSwapSearch('');
  };

  const handleSelectSubstituteIngredient = (newRm) => {
    if (swapModalRowIdx === null || !issueItems[swapModalRowIdx] || !newRm) return;
    const targetRow = issueItems[swapModalRowIdx];

    // Find source recipe ingredient to merge existing history
    const targetRecipe =
      recipes.find((r) => String(r._id) === String(targetRow.sourceRecipeId)) ||
      (activeRecipe && String(activeRecipe._id) === String(targetRow.sourceRecipeId)
        ? activeRecipe
        : null) ||
      activeOrder?.items?.find(
        (it) => it.recipe && String(it.recipe._id) === String(targetRow.sourceRecipeId)
      )?.recipe;
    const sourceIng = targetRecipe?.ingredients?.[targetRow.sourceIngIdx] || {
      rawMaterial: targetRow.rawMaterialId,
      materialName: targetRow.originalMaterialName || targetRow.materialName
    };

    const existingHistory = getSlotHistory(
      targetRow.sourceRecipeId,
      targetRow.sourceIngIdx,
      targetRow.rowKey,
      sourceIng
    );

    const newEntry = {
      rawMaterial: newRm._id,
      materialName: newRm.name,
      materialCode: newRm.code || '',
      storageType: newRm.storageType || 'Ambient'
    };
    const currentEntry = {
      rawMaterial: targetRow.rawMaterialId,
      materialName: targetRow.materialName,
      materialCode: '',
      storageType: 'Ambient'
    };

    // Place newRm at index 0, followed by current ingredient and existing history (deduplicated, max 5)
    const combined = [newEntry, currentEntry, ...existingHistory];
    const deduped = [];
    const seen = new Set();
    combined.forEach((entry) => {
      if (!entry || !entry.materialName) return;
      const key = entry.materialName.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      deduped.push(entry);
    });
    const nextSlotHistory = deduped.slice(0, MAX_ING_HISTORY);

    const slotKey = getSlotKey(targetRow.sourceRecipeId, targetRow.sourceIngIdx, targetRow.rowKey);
    const nextHistoryMap = {
      ...ingHistoryMap,
      [slotKey]: nextSlotHistory
    };
    setIngHistoryMap(nextHistoryMap);
    saveStoredIngHistory(nextHistoryMap);

    applyRmToIssueRow(swapModalRowIdx, newRm);
    setSwapModalRowIdx(null);
    setSwapSearch('');
  };

  const handleRecycleIngredient = (idx, e) => {
    if (e) e.stopPropagation();
    const targetRow = issueItems[idx];
    if (!targetRow) return;

    const targetRecipe =
      recipes.find((r) => String(r._id) === String(targetRow.sourceRecipeId)) ||
      (activeRecipe && String(activeRecipe._id) === String(targetRow.sourceRecipeId)
        ? activeRecipe
        : null) ||
      activeOrder?.items?.find(
        (it) => it.recipe && String(it.recipe._id) === String(targetRow.sourceRecipeId)
      )?.recipe;
    const sourceIng = targetRecipe?.ingredients?.[targetRow.sourceIngIdx] || {
      rawMaterial: targetRow.rawMaterialId,
      materialName: targetRow.originalMaterialName || targetRow.materialName
    };

    const history = getSlotHistory(
      targetRow.sourceRecipeId,
      targetRow.sourceIngIdx,
      targetRow.rowKey,
      sourceIng
    );
    if (history.length <= 1) return;

    const currNameLower = (targetRow.materialName || '').trim().toLowerCase();
    const currIdx = history.findIndex(
      (h) => (h.materialName || '').trim().toLowerCase() === currNameLower
    );
    const nextIdx = currIdx >= 0 ? (currIdx + 1) % history.length : 0;
    const nextEntry = history[nextIdx];
    if (!nextEntry) return;

    const matchedRm =
      rawMaterials.find(
        (rm) =>
          (nextEntry.rawMaterial && String(rm._id) === String(nextEntry.rawMaterial)) ||
          rm.name.trim().toLowerCase() === nextEntry.materialName.trim().toLowerCase()
      ) || {
        _id: nextEntry.rawMaterial,
        name: nextEntry.materialName,
        code: nextEntry.materialCode || '',
        storageType: nextEntry.storageType || 'Ambient',
        baseUnit: 'kg',
        currentStock: 0
      };

    applyRmToIssueRow(idx, matchedRm);
  };

  const handleVariantChange = (idx, newVariantVal) => {
    const variantKg = parseFloat(newVariantVal);
    if (isNaN(variantKg) || variantKg <= 0) return;

    const updated = [...issueItems];
    updated[idx] = {
      ...updated[idx],
      unitWeightKg: variantKg
    };

    setIssueItems(updated);
  };

  const handleCalcBasisChange = (newBasis) => {
    setCalcBasis(newBasis);
    const rec = activeRecipe || activeOrder?.items?.[0]?.recipe;
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(rec);
    const bNum = parseFloat(noOfBatches) || 1;
    const gY = givenYield !== '' ? parseFloat(givenYield) : parseFloat((stdY * bNum).toFixed(4));
    if (!recipeYield && stdY > 0) setRecipeYield(String(stdY));
    if (givenYield === '' && gY > 0) setGivenYield(String(gY));

    if (newBasis === 'POUCHES') {
      const recPackSizes = getRecipePackSizes(rec);
      const defPackSize =
        pouchPackSize || (recPackSizes.length > 0 ? String(recPackSizes[0]) : '');
      const nomY = getNominalPouchYield(rec, defPackSize);
      const tPouches =
        targetPouches !== '' && !isNaN(parseFloat(targetPouches))
          ? parseFloat(targetPouches)
          : Math.round(bNum * nomY);
      if (defPackSize && !pouchPackSize) setPouchPackSize(defPackSize);
      if (targetPouches === '' && tPouches > 0) setTargetPouches(String(tPouches));
      const eqBatches = nomY > 0 ? parseFloat((tPouches / nomY).toFixed(4)) : 0;
      const eqYield = parseFloat((stdY * eqBatches).toFixed(4));
      setNoOfBatches(String(eqBatches));
      setGivenYield(String(eqYield));
      if (activeRecipe || activeOrder) {
        recalculateIssueItems(activeRecipe, activeOrder, eqBatches, rawMaterials, 'POUCHES', stdY, eqYield);
      }
      return;
    }

    if (activeRecipe || activeOrder) {
      recalculateIssueItems(activeRecipe, activeOrder, bNum, rawMaterials, newBasis, stdY, gY);
    }
  };

  const handleBatchesChange = (newVal) => {
    setNoOfBatches(newVal);
    const bNum = parseFloat(newVal);
    const rec = activeRecipe || activeOrder?.items?.[0]?.recipe;
    if (!isNaN(bNum) && bNum >= 0 && (activeRecipe || activeOrder)) {
      const nomY = getNominalPouchYield(rec, pouchPackSize);
      if (nomY > 0) setTargetPouches(String(Math.round(bNum * nomY)));
      recalculateIssueItems(activeRecipe, activeOrder, bNum, rawMaterials, 'BATCH', recipeYield, givenYield);
    }
  };

  const handleRecipeYieldChange = (newVal) => {
    setRecipeYield(newVal);
    const rNum = parseFloat(newVal);
    const gNum = parseFloat(givenYield);
    if (!isNaN(rNum) && rNum > 0 && !isNaN(gNum) && gNum >= 0 && (activeRecipe || activeOrder)) {
      const eqBatches = parseFloat((gNum / rNum).toFixed(4));
      setNoOfBatches(String(eqBatches));
      recalculateIssueItems(activeRecipe, activeOrder, eqBatches, rawMaterials, 'YIELD', rNum, gNum);
    }
  };

  const handleGivenYieldChange = (newVal) => {
    setGivenYield(newVal);
    const gNum = parseFloat(newVal);
    const rNum = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe || activeOrder?.items?.[0]?.recipe);
    if (!isNaN(gNum) && gNum >= 0 && rNum > 0 && (activeRecipe || activeOrder)) {
      const eqBatches = parseFloat((gNum / rNum).toFixed(4));
      setNoOfBatches(String(eqBatches));
      recalculateIssueItems(activeRecipe, activeOrder, eqBatches, rawMaterials, 'YIELD', rNum, gNum);
    }
  };

  const handlePouchPackSizeChange = (newPackSize) => {
    setPouchPackSize(newPackSize);
    const rec = activeRecipe || activeOrder?.items?.[0]?.recipe;
    const pNum = parseFloat(targetPouches);
    const nomY = getNominalPouchYield(rec, newPackSize);
    if (!isNaN(pNum) && pNum >= 0 && nomY > 0 && (activeRecipe || activeOrder)) {
      const eqBatches = parseFloat((pNum / nomY).toFixed(4));
      const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(rec);
      const eqYield = parseFloat((stdY * eqBatches).toFixed(4));
      setNoOfBatches(String(eqBatches));
      setGivenYield(String(eqYield));
      recalculateIssueItems(activeRecipe, activeOrder, eqBatches, rawMaterials, 'POUCHES', stdY, eqYield);
    }
  };

  const handleTargetPouchesChange = (newVal) => {
    setTargetPouches(newVal);
    const rec = activeRecipe || activeOrder?.items?.[0]?.recipe;
    const pNum = parseFloat(newVal);
    const nomY = getNominalPouchYield(rec, pouchPackSize);
    if (!isNaN(pNum) && pNum >= 0 && nomY > 0 && (activeRecipe || activeOrder)) {
      const eqBatches = parseFloat((pNum / nomY).toFixed(4));
      const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(rec);
      const eqYield = parseFloat((stdY * eqBatches).toFixed(4));
      setNoOfBatches(String(eqBatches));
      setGivenYield(String(eqYield));
      recalculateIssueItems(activeRecipe, activeOrder, eqBatches, rawMaterials, 'POUCHES', stdY, eqYield);
    }
  };

  const recalculateAllRemainingStock = (updated) => {
    const cumulative = new Map();
    updated.forEach((it) => {
      const rmKey = String(it.rawMaterialId || it.materialName).trim().toLowerCase();
      const usedBefore = cumulative.get(rmKey) || 0;
      const numVal = parseFloat(it.actualIssuedQty);
      const thisIssued = isNaN(numVal) ? 0 : numVal;
      it.remainingStock = parseFloat(((it.availableStock || 0) - usedBefore - thisIssued).toFixed(4));
      cumulative.set(rmKey, usedBefore + thisIssued);
    });
    return updated;
  };

  const syncRowIssueFromGrns = (row) => {
    const allocs = row.grnAllocations || [];
    if (allocs.length === 0) {
      return row;
    }
    const sum = allocs.reduce((s, a) => {
      const n = parseFloat(a.quantity);
      return s + (isNaN(n) || n < 0 ? 0 : n);
    }, 0);
    return {
      ...row,
      actualIssuedQty: parseFloat(sum.toFixed(4))
    };
  };

  const handleGrnSelectChange = (rowIdx, allocIdx, newLedgerId) => {
    const updated = [...issueItems];
    const row = { ...updated[rowIdx] };

    if (!newLedgerId) {
      const nextAllocs = [...(row.grnAllocations || [])];
      nextAllocs[allocIdx] = {
        ...nextAllocs[allocIdx],
        ledgerId: '',
        grnNumber: '',
        lotNumber: '',
        maxQty: 0,
        quantity: ''
      };
      row.grnAllocations = nextAllocs;
      updated[rowIdx] = syncRowIssueFromGrns(row);
      recalculateAllRemainingStock(updated);
      setIssueItems(updated);
      return;
    }

    const grns = row.activeGrns || [];
    const chosen = grns.find((g) => String(g.ledgerId) === String(newLedgerId));
    if (!chosen) return;

    const usedInOtherRows = updated.reduce((acc, it, idx) => {
      if (idx === rowIdx) return acc;
      (it.grnAllocations || []).forEach((a) => {
        if (String(a.ledgerId) === String(newLedgerId)) {
          acc += parseFloat(a.quantity) || 0;
        }
      });
      return acc;
    }, 0);

    const maxForThisRow = Math.max(0, parseFloat(((Number(chosen.remainingQty) || 0) - usedInOtherRows).toFixed(4)));
    const nextAllocs = [...(row.grnAllocations || [])];
    const prevQty = parseFloat(nextAllocs[allocIdx]?.quantity);
    let initialQty = '';
    if (!isNaN(prevQty) && prevQty > 0) {
      initialQty = String(parseFloat(Math.min(prevQty, maxForThisRow).toFixed(4)));
    } else if (!isNonStandardUnit(row.stockUnit || row.unit)) {
      const otherAllocatedSum = nextAllocs.reduce(
        (sum, a, i) => (i === allocIdx ? sum : sum + (parseFloat(a.quantity) || 0)),
        0
      );
      const unmet = Math.max(0, parseFloat(((Number(row.theoreticalGrossQty) || 0) - otherAllocatedSum).toFixed(4)));
      if (unmet > 0) {
        initialQty = String(parseFloat(Math.min(maxForThisRow, unmet).toFixed(4)));
      }
    }

    nextAllocs[allocIdx] = {
      ledgerId: chosen.ledgerId,
      grnNumber: chosen.grnNumber,
      lotNumber: chosen.lotNumber || '',
      maxQty: maxForThisRow,
      unit: chosen.unit || row.stockUnit || 'kg',
      quantity: initialQty
    };
    row.grnAllocations = nextAllocs;
    updated[rowIdx] = syncRowIssueFromGrns(row);
    recalculateAllRemainingStock(updated);
    setIssueItems(updated);
  };

  const handleGrnQtyChange = (rowIdx, allocIdx, val) => {
    const updated = [...issueItems];
    const row = { ...updated[rowIdx] };
    const nextAllocs = [...(row.grnAllocations || [])];
    const alloc = nextAllocs[allocIdx];
    if (!alloc) return;

    const rmKey = String(row.rawMaterialId || row.materialName).trim().toLowerCase();
    const usedInPriorRows = updated.slice(0, rowIdx).reduce((sum, it) => {
      const itKey = String(it.rawMaterialId || it.materialName).trim().toLowerCase();
      if (itKey !== rmKey) return sum;
      const n = parseFloat(it.actualIssuedQty);
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    const otherAllocsInRow = nextAllocs.reduce(
      (sum, a, i) => (i === allocIdx ? sum : sum + (parseFloat(a.quantity) || 0)),
      0
    );
    const rmAvailCap = Math.max(0, parseFloat(((Number(row.availableStock) || 0) - usedInPriorRows - otherAllocsInRow).toFixed(4)));
    const grnAvailCap = Math.max(0, Number(alloc.maxQty) || 0);
    const maxAllowed = Math.min(grnAvailCap, rmAvailCap);

    let sanitizedVal = val;
    if (val !== '') {
      const parsed = parseFloat(val);
      if (!isNaN(parsed)) {
        if (parsed < 0) {
          sanitizedVal = '0';
        } else if (parsed > maxAllowed) {
          sanitizedVal = String(parseFloat(maxAllowed.toFixed(4)));
        }
      }
    }

    nextAllocs[allocIdx] = {
      ...alloc,
      quantity: sanitizedVal
    };
    row.grnAllocations = nextAllocs;
    updated[rowIdx] = syncRowIssueFromGrns(row);
    recalculateAllRemainingStock(updated);
    setIssueItems(updated);
  };

  const handleAddGrnAllocation = (rowIdx) => {
    const updated = [...issueItems];
    const row = { ...updated[rowIdx] };
    const activeGrns = row.activeGrns || [];
    const existingAllocs = row.grnAllocations || [];
    const hasPendingBlank = existingAllocs.some((a) => !a.ledgerId);
    if (hasPendingBlank) return;

    const existingIds = new Set(existingAllocs.filter((a) => a.ledgerId).map((a) => String(a.ledgerId)));
    const hasAvailable = activeGrns.some((g) => !existingIds.has(String(g.ledgerId)));
    if (!hasAvailable) return;

    row.grnAllocations = [
      ...existingAllocs,
      {
        ledgerId: '',
        grnNumber: '',
        lotNumber: '',
        maxQty: 0,
        unit: row.stockUnit || 'kg',
        quantity: ''
      }
    ];
    updated[rowIdx] = syncRowIssueFromGrns(row);
    recalculateAllRemainingStock(updated);
    setIssueItems(updated);
  };

  const handleRemoveGrnAllocation = (rowIdx, allocIdx) => {
    const updated = [...issueItems];
    const row = { ...updated[rowIdx] };
    const nextAllocs = (row.grnAllocations || []).filter((_, i) => i !== allocIdx);
    row.grnAllocations = nextAllocs;
    if (nextAllocs.length > 0) {
      updated[rowIdx] = syncRowIssueFromGrns(row);
    } else {
      updated[rowIdx] = {
        ...row,
        actualIssuedQty: ''
      };
    }
    recalculateAllRemainingStock(updated);
    setIssueItems(updated);
  };

  const handleActualQtyChange = (idx, value) => {
    const updated = [...issueItems];
    const row = { ...updated[idx], actualIssuedQty: value };
    const numVal = parseFloat(value);

    // If this ingredient uses GRN allocations, keep FIFO GRN breakdown synced when Issue Stock is typed directly
    if ((row.activeGrns || []).length > 0 && (row.grnAllocations || []).length > 0) {
      if (!isNaN(numVal) && numVal >= 0) {
        const usedByOthers = new Map();
        updated.forEach((it, rIdx) => {
          if (rIdx === idx) return;
          (it.grnAllocations || []).forEach((a) => {
            const q = parseFloat(a.quantity) || 0;
            if (a.ledgerId && q > 0) {
              usedByOthers.set(String(a.ledgerId), (usedByOthers.get(String(a.ledgerId)) || 0) + q);
            }
          });
        });
        row.grnAllocations = allocateGrnsFifo(row.activeGrns, numVal, usedByOthers, false);
      } else {
        row.grnAllocations = (row.grnAllocations || []).map((a) => ({ ...a, quantity: '' }));
      }
    }

    updated[idx] = row;
    recalculateAllRemainingStock(updated);
    setIssueItems(updated);
  };

  const handleDeleteIssue = async (issueId, issueNumber) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete Kitchen Issue #${issueNumber}? This will revert and restore all warehouse raw material stock deductions caused by this issue.`
    );
    if (!confirmed) return;

    try {
      setDeletingId(issueId);
      const res = await apiConnector(`${INVENTORY_MRP_URL}/material-issues/${issueId}`, 'DELETE');
      if (res.data?.success) {
        toast.success(`Kitchen Issue #${issueNumber} deleted and stock restored!`);
        fetchInitialData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete kitchen issue');
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmIssue = async (e) => {
    e.preventDefault();
    if ((!activeRecipe && !selectedOrderId) || issueItems.length === 0) {
      toast.error('Please select an active recipe or production order with ingredients');
      return;
    }

    const resolvedBatchCode = String(embedded ? batchCode : localBatchCode).trim().toUpperCase();
    if (!resolvedBatchCode) {
      toast.error('Batch code is required');
      if (typeof onRequireBatchFocus === 'function') onRequireBatchFocus();
      return;
    }

    const activeRecObj = activeRecipe || activeOrder?.items?.[0]?.recipe;
    const rYNum = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecObj) || 1;
    const gYNum = parseFloat(givenYield) || 0;
    const pNum = parseFloat(targetPouches) || 0;
    const nomPouchY = getNominalPouchYield(activeRecObj, pouchPackSize);
    const bCount =
      calcBasis === 'YIELD' && rYNum > 0
        ? parseFloat((gYNum / rYNum).toFixed(4))
        : calcBasis === 'POUCHES' && nomPouchY > 0
        ? parseFloat((pNum / nomPouchY).toFixed(4))
        : parseFloat((parseFloat(noOfBatches) || 1).toFixed(4));

    if (bCount <= 0) {
      toast.error(
        calcBasis === 'YIELD'
          ? 'Given yield must be greater than 0'
          : calcBasis === 'POUCHES'
          ? 'Target pouches must be greater than 0'
          : 'Number of batches must be greater than 0'
      );
      return;
    }

    for (const it of issueItems) {
      for (const alloc of (it.grnAllocations || [])) {
        const qtyVal = parseFloat(alloc.quantity) || 0;
        if (qtyVal <= 0) continue;
        const maxVal = Number(alloc.maxQty) || 0;
        if (qtyVal > maxVal + 0.0001) {
          toast.error(
            `${it.materialName}: ${formatGrnLabel(alloc.grnNumber)} only has ${format3Decimals(maxVal)} ${alloc.unit || it.stockUnit || 'kg'} available`
          );
          return;
        }
      }
    }

    try {
      setIssuing(true);
      const packSizeSuffix = pouchPackSize ? ` (${formatPackSizeOption(pouchPackSize)})` : '';
      const supervisorLabel =
        calcBasis === 'YIELD'
          ? `By Yield: ${format3Decimals(gYNum)} kg / ${format3Decimals(rYNum)} kg (${bCount}b)`
          : calcBasis === 'POUCHES'
          ? `By Pouches: ${pNum}p${packSizeSuffix} (${bCount}b)`
          : `Batch: ${bCount}`;

      const payload = {
        productionOrderId: selectedOrderId || null,
        recipeId: activeRecipe ? activeRecipe._id : null,
        batches: bCount,
        issueDate: issueDate || new Date().toISOString().split('T')[0],
        batchCode: resolvedBatchCode,
        buyerName: activeRecipe?.buyerName || activeOrder?.buyerName || activeOrder?.items?.[0]?.recipe?.buyerName || 'General',
        productName: activeRecipe?.productName || activeOrder?.items?.[0]?.productName || 'Recipe Issue',
        kitchenSupervisor: supervisorLabel,
        items: issueItems.map((it) => ({
          ...it,
          openingStock: it.availableStock !== undefined ? parseFloat(Number(it.availableStock).toFixed(4)) : undefined,
          closingStock: it.remainingStock !== undefined ? parseFloat(Number(it.remainingStock).toFixed(4)) : undefined,
          actualIssuedQty: parseFloat((Number(it.actualIssuedQty) || 0).toFixed(4)),
          grnAllocations: (it.grnAllocations || [])
            .filter((a) => a && a.ledgerId && parseFloat(a.quantity) > 0)
            .map((a) => ({
              ledgerId: a.ledgerId,
              grnNumber: a.grnNumber,
              lotNumber: a.lotNumber || '',
              quantity: parseFloat(Number(a.quantity).toFixed(4))
            }))
        })),
        notes:
          calcBasis === 'YIELD'
            ? `[Issued by Yield: ${format3Decimals(gYNum)}kg of ${format3Decimals(rYNum)}kg recipe yield]`
            : calcBasis === 'POUCHES'
            ? `[Issued by Pouches: ${pNum} pouches${packSizeSuffix} (${bCount} batch eq.)]`
            : ''
      };

      const res = await apiConnector(`${INVENTORY_MRP_URL}/material-issues`, 'POST', payload);
      if (res.data?.success) {
        // Persist any changed ingredients (and their up-to-5 history) into the original Recipe(s) in DB
        // ONLY now that Confirm Issue & Deduct Stock has succeeded
        const changesByRecipeId = new Map();
        const updatedHistoryMap = { ...ingHistoryMap };

        issueItems.forEach((it) => {
          if (
            !it.sourceRecipeId ||
            it.sourceIngIdx === null ||
            it.sourceIngIdx === undefined
          ) {
            return;
          }
          const recIdStr = String(it.sourceRecipeId);
          const targetRecipe =
            recipes.find((r) => String(r._id) === recIdStr) ||
            (activeRecipe && String(activeRecipe._id) === recIdStr ? activeRecipe : null) ||
            activeOrder?.items?.find(
              (ordIt) => ordIt.recipe && String(ordIt.recipe._id) === recIdStr
            )?.recipe;
          const sourceIng = targetRecipe?.ingredients?.[it.sourceIngIdx];
          if (!sourceIng) return;

          const existingHist = getSlotHistory(
            it.sourceRecipeId,
            it.sourceIngIdx,
            it.rowKey,
            sourceIng,
            updatedHistoryMap
          );
          const wasChangedThisIssue =
            (it.materialName || '').trim().toLowerCase() !==
            (it.originalMaterialName || '').trim().toLowerCase();

          if (wasChangedThisIssue || existingHist.length > 1) {
            const matchedRm = rawMaterials.find(
              (rm) =>
                (it.rawMaterialId && String(rm._id) === String(it.rawMaterialId)) ||
                rm.name.trim().toLowerCase() === (it.materialName || '').trim().toLowerCase()
            );
            const activeEntry = {
              rawMaterial: matchedRm?._id || it.rawMaterialId || null,
              materialName: matchedRm?.name || it.materialName,
              materialCode: matchedRm?.code || '',
              storageType: matchedRm?.storageType || sourceIng.storageType || 'Ambient'
            };

            // Keep active confirmed ingredient at index 0 of history (up to 5 max)
            const combined = [activeEntry, ...existingHist];
            const deduped = [];
            const seen = new Set();
            combined.forEach((entry) => {
              if (!entry || !entry.materialName) return;
              const k = entry.materialName.trim().toLowerCase();
              if (!k || seen.has(k)) return;
              seen.add(k);
              deduped.push(entry);
            });
            const finalHist = deduped.slice(0, MAX_ING_HISTORY);
            const slotKey = getSlotKey(it.sourceRecipeId, it.sourceIngIdx, it.rowKey);
            updatedHistoryMap[slotKey] = finalHist;

            if (wasChangedThisIssue) {
              if (!changesByRecipeId.has(recIdStr)) {
                changesByRecipeId.set(recIdStr, {
                  recipe: targetRecipe,
                  slotUpdates: new Map()
                });
              }
              changesByRecipeId.get(recIdStr).slotUpdates.set(it.sourceIngIdx, {
                activeEntry,
                finalHist
              });
            }
          }
        });

        setIngHistoryMap(updatedHistoryMap);
        saveStoredIngHistory(updatedHistoryMap);

        if (changesByRecipeId.size > 0) {
          await Promise.all(
            Array.from(changesByRecipeId.entries()).map(async ([recIdStr, info]) => {
              const { recipe, slotUpdates } = info;
              if (!recipe || !Array.isArray(recipe.ingredients)) return;
              const updatedIngredients = recipe.ingredients.map((ing, i) => {
                const slotUpd = slotUpdates.get(i);
                if (!slotUpd) return ing;
                return {
                  ...ing,
                  rawMaterial: slotUpd.activeEntry.rawMaterial,
                  materialName: slotUpd.activeEntry.materialName,
                  materialCode: slotUpd.activeEntry.materialCode,
                  storageType: slotUpd.activeEntry.storageType,
                  ingredientHistory: slotUpd.finalHist
                };
              });
              try {
                await apiConnector(`${INVENTORY_MRP_URL}/recipes/${recIdStr}`, 'PUT', {
                  ingredients: updatedIngredients
                });
              } catch (recErr) {
                console.error('Failed to persist recipe ingredient update on confirm issue:', recErr);
              }
            })
          );
        }

        toast.success(
          calcBasis === 'YIELD'
            ? `Materials successfully issued for ${format3Decimals(gYNum)} kg yield (${bCount} batch eq.)!`
            : calcBasis === 'POUCHES'
            ? `Materials successfully issued for ${pNum} pouches (${bCount} batch eq.)!`
            : `Materials successfully issued for ${bCount} batch(es)!`
        );
        setSelectedRecipeId('');
        setRecipeSearch('');
        setRecipeDropdownOpen(false);
        setRecipeSearchDirty(false);
        setSelectedOrderId('');
        setActiveRecipe(null);
        setActiveOrder(null);
        setIssueItems([]);
        if (embedded && typeof onBatchCodeReset === 'function') {
          onBatchCodeReset();
        } else {
          setLocalBatchCode('');
        }
        setSubstitutedRmByRow({});
        setNoOfBatches('1');
        setRecipeYield('');
        setGivenYield('');
        setPouchPackSize('');
        setTargetPouches('');
        fetchInitialData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to issue materials');
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div className={embedded ? 'w-full text-white' : 'w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8'}>
      {!embedded && (
        <>
          {/* Back to Dashboard */}
          <button
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-white transition-colors mb-6 group"
          >
            <ArrowLeft className="w-4 h-4 text-primary group-hover:-translate-x-1 transition-transform" />
            Back to Dashboard
          </button>

          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-3">
                <UtensilsCrossed className="w-8 h-8 text-primary" />
                <h1 className="text-3xl font-bold tracking-tight">Kitchen Store Issue</h1>
              </div>
              <p className="text-gray-400 text-sm mt-1">
                Hand off prep ingredients to kitchen kettles, track real-time warehouse available and remaining stock
              </p>
            </div>
          </div>
        </>
      )}

      {/* Issue Material Form */}
      <div className="relative z-30 bg-secondary/15 border border-white/10 rounded-2xl p-6 lg:p-8 mb-10 backdrop-blur-sm">
        <form onSubmit={(e) => e.preventDefault()} className="space-y-6">
          {/* Step 1: Mode Switcher (Left Top: Issue From | Right Top: Issued On) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-gray-400">Issue From:</span>
              <button
                type="button"
                onClick={() => handleModeSwitch('RECIPE')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  issueMode === 'RECIPE'
                    ? 'bg-primary text-black shadow-md shadow-primary/20'
                    : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5" />
                Select Recipe (Single Batch)
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('ORDER')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  issueMode === 'ORDER'
                    ? 'bg-primary text-black shadow-md shadow-primary/20'
                    : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                Planned Production Order
              </button>
            </div>

            {/* Right Top of Box: Issued On Date Picker (+ Order Filter if in ORDER mode) */}
            <div className="flex flex-wrap items-center gap-4 ml-auto">
              {issueMode === 'ORDER' && (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400 font-medium mr-1">Filter POs:</span>
                  {[
                    { id: 'TODAY', label: 'Today' },
                    { id: 'TOMORROW', label: 'Tomorrow' },
                    { id: 'ALL', label: 'All Orders' }
                  ].map((df) => {
                    const count = getOrderCount(df.id);
                    return (
                      <button
                        key={df.id}
                        type="button"
                        onClick={() => {
                          setOrderDateFilter(df.id);
                          setSelectedOrderId('');
                          setActiveOrder(null);
                          setIssueItems([]);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                          orderDateFilter === df.id
                            ? 'bg-primary/20 border border-primary text-primary font-semibold'
                            : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                        }`}
                      >
                        {df.label} <span className="font-mono text-[11px] opacity-80">({count})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-gray-400 flex items-center gap-1.5 whitespace-nowrap">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  Issued On:
                </label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="bg-black border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          </div>

          {/* Calculation Basis Toggle: By Batch / By Yield / By Pouches */}
          {(() => {
            const currentRec = activeRecipe || activeOrder?.items?.[0]?.recipe;
            const currentNominalPouches = getNominalPouchYield(currentRec, pouchPackSize);
            const currentPouchBatches =
              currentNominalPouches > 0 && parseFloat(targetPouches) >= 0
                ? parseFloat((parseFloat(targetPouches) / currentNominalPouches).toFixed(4))
                : 0;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-black/50 border border-white/10">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-gray-300 uppercase tracking-wider mr-1">
                    Issue Calculation Basis:
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCalcBasisChange('BATCH')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      calcBasis === 'BATCH'
                        ? 'bg-primary text-black shadow-md shadow-primary/20'
                        : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    By Batch
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCalcBasisChange('YIELD')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      calcBasis === 'YIELD'
                        ? 'bg-emerald-500 text-black shadow-md shadow-emerald-500/20'
                        : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    By Yield
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCalcBasisChange('POUCHES')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      calcBasis === 'POUCHES'
                        ? 'bg-cyan-500 text-black shadow-md shadow-cyan-500/20'
                        : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    By Pouches
                  </button>
                </div>

                <div className="text-[11px] font-mono text-gray-400">
                  {calcBasis === 'BATCH' ? (
                    <span>
                      Formula: <strong className="text-primary">Ingredient A = Qty of A × No. of Batches</strong>
                    </span>
                  ) : calcBasis === 'YIELD' ? (
                    <span>
                      Formula:{' '}
                      <strong className="text-emerald-400">
                        Ingredient A = Qty of A × (Given Yield ÷ Recipe Yield)
                      </strong>
                      {parseFloat(recipeYield) > 0 && parseFloat(givenYield) >= 0 && (
                        <span className="ml-2 text-white">
                          [Multiplier: {format3Decimals(parseFloat(givenYield) / parseFloat(recipeYield))}x]
                        </span>
                      )}
                    </span>
                  ) : (
                    <span>
                      Formula:{' '}
                      <strong className="text-cyan-400">
                        Batches = Target Pouches ÷ Pouches/Batch
                      </strong>
                      {currentRec && currentNominalPouches > 0 && (
                        <span className="ml-2 text-white">
                          [1b = {Math.round(currentNominalPouches)}p
                          {targetPouches !== '' && !isNaN(parseFloat(targetPouches))
                            ? ` • ${format3Decimals(currentPouchBatches)}b`
                            : ''}
                          ]
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Step 2: Form Controls */}
          {issueMode === 'RECIPE' ? (
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
                slipControls ? 'lg:grid-cols-[1fr_1.15fr_0.95fr_1.35fr]' : 'lg:grid-cols-3'
              }`}
            >
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1 flex items-center gap-1">
                  <Users className="w-3 h-3 text-primary" />
                  Select Buyer
                </label>
                <select
                  value={selectedBuyer}
                  onChange={(e) => {
                    setSelectedBuyer(e.target.value);
                    setSelectedRecipeId('');
                    setRecipeSearch('');
                    setRecipeDropdownOpen(false);
                    setRecipeSearchDirty(false);
                    setActiveRecipe(null);
                    setIssueItems([]);
                    setPouchPackSize('');
                    setTargetPouches('');
                  }}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                >
                  <option value="">-- All Buyers ({buyers.length}) --</option>
                  {buyers.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div ref={recipeComboboxRef} className="relative">
                <label className="block text-xs font-medium text-gray-300 mb-1 flex items-center gap-1">
                  <UtensilsCrossed className="w-3 h-3 text-primary" />
                  Select Recipe *
                </label>
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder={`Search recipe (${filteredRecipes.length})...`}
                    value={recipeSearch}
                    onFocus={() => {
                      setRecipeDropdownOpen(true);
                      setRecipeSearchDirty(false);
                      setRecipeHighlightIdx(0);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRecipeSearch(val);
                      setRecipeSearchDirty(true);
                      setRecipeDropdownOpen(true);
                      setRecipeHighlightIdx(0);
                      if (!val.trim()) {
                        handleRecipeSelect('');
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setRecipeDropdownOpen(true);
                        setRecipeHighlightIdx((prev) =>
                          suggestedRecipes.length > 0 ? (prev + 1) % suggestedRecipes.length : 0
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setRecipeDropdownOpen(true);
                        setRecipeHighlightIdx((prev) =>
                          suggestedRecipes.length > 0
                            ? (prev - 1 + suggestedRecipes.length) % suggestedRecipes.length
                            : 0
                        );
                      } else if (e.key === 'Enter') {
                        if (recipeDropdownOpen && suggestedRecipes.length > 0) {
                          e.preventDefault();
                          const pick = suggestedRecipes[recipeHighlightIdx] || suggestedRecipes[0];
                          if (pick) handleRecipeSelect(pick._id);
                        }
                      } else if (e.key === 'Escape') {
                        setRecipeDropdownOpen(false);
                        setRecipeSearchDirty(false);
                      }
                    }}
                    className="w-full h-[38px] bg-black border border-white/10 rounded-xl pl-8 pr-14 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-primary"
                  />
                  <div className="absolute right-2 flex items-center gap-0.5">
                    {(recipeSearch || selectedRecipeId) && (
                      <button
                        type="button"
                        onClick={() => {
                          handleRecipeSelect('');
                          setRecipeDropdownOpen(true);
                        }}
                        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                        title="Clear recipe"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRecipeSearchDirty(false);
                        setRecipeDropdownOpen((prev) => !prev);
                      }}
                      className="p-1 rounded-md text-zinc-400 hover:text-white transition-colors"
                      title="Show recipes"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${recipeDropdownOpen ? 'rotate-180 text-primary' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                {recipeDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5">
                    {suggestedRecipes.length === 0 ? (
                      <div className="px-3.5 py-3 text-xs text-zinc-500 text-center">
                        No recipes matching &ldquo;{recipeSearch}&rdquo;
                      </div>
                    ) : (
                      suggestedRecipes.map((r, idx) => {
                        const isSelected = String(r._id) === String(selectedRecipeId);
                        const isHighlighted = idx === recipeHighlightIdx;
                        const stdYield = getRecipeStandardYieldKg(r);
                        return (
                          <button
                            key={r._id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleRecipeSelect(r._id);
                            }}
                            onMouseEnter={() => setRecipeHighlightIdx(idx)}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-primary/20 text-primary'
                                : isHighlighted
                                ? 'bg-white/10 text-white'
                                : 'text-zinc-200 hover:bg-white/5'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">{r.productName}</div>
                              {r.buyerName && (
                                <div className="text-[10px] text-zinc-400 truncate">{r.buyerName}</div>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                              {stdYield} kg
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {calcBasis === 'BATCH' ? (
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">
                    No of Batches (up to 4 decimals) *
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    required
                    placeholder="e.g. 1, 0.5, 1.25, 2.5"
                    value={noOfBatches}
                    onChange={(e) => handleBatchesChange(e.target.value)}
                    className="w-full h-[38px] bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              ) : calcBasis === 'YIELD' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1">
                      Recipe Yield (kg) *
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder="Recipe Yield"
                      value={recipeYield}
                      onChange={(e) => handleRecipeYieldChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-3 py-2 text-sm text-gray-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-400 mb-1">
                      Given Yield (kg) *
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder="Target Yield"
                      value={givenYield}
                      onChange={(e) => handleGivenYieldChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-emerald-500/50 rounded-xl px-3 py-2 text-sm text-emerald-300 font-mono font-bold focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              ) : (() => {
                const recPackSizes = getRecipePackSizes(activeRecipe);
                const hasMultipleSizes = recPackSizes.length > 1;
                const singleSize = recPackSizes.length === 1 ? recPackSizes[0] : null;
                return hasMultipleSizes ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-gray-400 mb-1">
                        Pack Size
                      </label>
                      <select
                        value={pouchPackSize || String(recPackSizes[0])}
                        onChange={(e) => handlePouchPackSizeChange(e.target.value)}
                        className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-2.5 py-2 text-sm text-gray-200 font-mono focus:outline-none focus:border-cyan-500"
                      >
                        {recPackSizes.map((ps, psIdx) => (
                          <option key={psIdx} value={ps}>
                            {formatPackSizeOption(ps)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-cyan-400 mb-1">
                        Target Pouches *
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        required
                        placeholder="e.g. 600"
                        value={targetPouches}
                        onChange={(e) => handleTargetPouchesChange(e.target.value)}
                        className="w-full h-[38px] bg-black border border-cyan-500/50 rounded-xl px-3 py-2 text-sm text-cyan-300 font-mono font-bold focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-cyan-400 mb-1 flex items-center justify-between gap-2">
                      <span>Target Pouches *</span>
                      {singleSize && (
                        <span className="font-mono text-[11px] text-zinc-400">
                          {formatPackSizeOption(singleSize)}
                        </span>
                      )}
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      required
                      placeholder="e.g. 600"
                      value={targetPouches}
                      onChange={(e) => handleTargetPouchesChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-cyan-500/50 rounded-xl px-3.5 py-2 text-sm text-cyan-300 font-mono font-bold focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                );
              })()}

              {slipControls || (
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">
                    Batch Code <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. AG26L01"
                    value={localBatchCode}
                    onChange={(e) => setLocalBatchCode(e.target.value)}
                    className="w-full h-[38px] bg-black border border-white/10 rounded-xl px-3.5 text-xs text-white font-mono uppercase placeholder-zinc-600 focus:outline-none focus:border-primary"
                  />
                </div>
              )}
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 gap-4 ${
                slipControls ? 'md:grid-cols-[1.2fr_0.95fr_1.25fr]' : 'md:grid-cols-3'
              }`}
            >
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-primary" />
                  Select Planned Production Order ({orderDateFilter === 'TODAY' ? 'Today' : orderDateFilter === 'TOMORROW' ? 'Tomorrow' : 'All'}) *
                </label>
                <select
                  required
                  value={selectedOrderId}
                  onChange={(e) => handleOrderSelect(e.target.value)}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                >
                  <option value="">-- Choose Production Order ({filteredOrders.length}) --</option>
                  {filteredOrders.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.orderNumber} ({new Date(o.productionDate).toLocaleDateString()}) - {o.items.map((i) => `${i.productName} (${i.batches}b)`).join(', ')}
                    </option>
                  ))}
                </select>
              </div>

              {calcBasis === 'BATCH' ? (
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">
                    No of Batches (up to 4 decimals) *
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    required
                    placeholder="e.g. 1, 0.5, 1.5, 2.5"
                    value={noOfBatches}
                    onChange={(e) => handleBatchesChange(e.target.value)}
                    className="w-full h-[38px] bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              ) : calcBasis === 'YIELD' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1">
                      Recipe Yield (kg) *
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder="Recipe Yield"
                      value={recipeYield}
                      onChange={(e) => handleRecipeYieldChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-3 py-2 text-sm text-gray-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-400 mb-1">
                      Given Yield (kg) *
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder="Target Yield"
                      value={givenYield}
                      onChange={(e) => handleGivenYieldChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-emerald-500/50 rounded-xl px-3 py-2 text-sm text-emerald-300 font-mono font-bold focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>
              ) : (() => {
                const ordRec = activeOrder?.items?.[0]?.recipe;
                const recPackSizes = getRecipePackSizes(ordRec);
                const hasMultipleSizes = recPackSizes.length > 1;
                const singleSize =
                  recPackSizes.length === 1
                    ? recPackSizes[0]
                    : pouchPackSize
                    ? Number(pouchPackSize)
                    : null;
                return hasMultipleSizes ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-gray-400 mb-1">
                        Pack Size
                      </label>
                      <select
                        value={pouchPackSize || String(recPackSizes[0])}
                        onChange={(e) => handlePouchPackSizeChange(e.target.value)}
                        className="w-full h-[38px] bg-black border border-white/15 rounded-xl px-2.5 py-2 text-sm text-gray-200 font-mono focus:outline-none focus:border-cyan-500"
                      >
                        {recPackSizes.map((ps, psIdx) => (
                          <option key={psIdx} value={ps}>
                            {formatPackSizeOption(ps)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-cyan-400 mb-1">
                        Target Pouches *
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        required
                        placeholder="e.g. 600"
                        value={targetPouches}
                        onChange={(e) => handleTargetPouchesChange(e.target.value)}
                        className="w-full h-[38px] bg-black border border-cyan-500/50 rounded-xl px-3 py-2 text-sm text-cyan-300 font-mono font-bold focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-cyan-400 mb-1 flex items-center justify-between gap-2">
                      <span>Target Pouches *</span>
                      {singleSize && (
                        <span className="font-mono text-[11px] text-zinc-400">
                          {formatPackSizeOption(singleSize)}
                        </span>
                      )}
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      required
                      placeholder="e.g. 600"
                      value={targetPouches}
                      onChange={(e) => handleTargetPouchesChange(e.target.value)}
                      className="w-full h-[38px] bg-black border border-cyan-500/50 rounded-xl px-3.5 py-2 text-sm text-cyan-300 font-mono font-bold focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                );
              })()}

              {slipControls || (
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">
                    Batch Code <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. AG26L01"
                    value={localBatchCode}
                    onChange={(e) => setLocalBatchCode(e.target.value)}
                    className="w-full h-[38px] bg-black border border-white/10 rounded-xl px-3.5 text-xs text-white font-mono uppercase placeholder-zinc-600 focus:outline-none focus:border-primary"
                  />
                </div>
              )}
            </div>
          )}

          {/* Dynamic Issue Table */}
          {issueItems.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Store Stock Verification & Issue Handoff
                </span>
                <span className="text-xs text-gray-400">
                  Remaining stock updates dynamically as issuing quantities are entered
                </span>
              </div>

              <div className="bg-black/50 border border-white/10 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-white/5 border-b border-white/10 text-gray-400">
                      <th className="py-3 px-3 w-10 text-center font-mono text-gray-400">#</th>
                      <th className="py-3 px-4">Ingredient Name</th>
                      <th className="py-3 px-4">GRN Batch Select</th>
                      <th className="py-3 px-4 text-right">Required Qty</th>
                      <th className="py-3 px-4 text-right font-semibold text-cyan-300">Available Stock</th>
                      <th className="py-3 px-4 text-right font-bold text-white">Issue Stock</th>
                      <th className="py-3 px-4 text-right font-semibold text-gray-200">Remaining Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {issueItems.map((item, idx) => {
                      const isNegative = Number(item.remainingStock) < 0;
                      const stockUnit = item.stockUnit || item.unit || 'kg';
                      const recipeUnit = item.recipeUnit || 'kg';
                      const isNonStd = isNonStandardUnit(stockUnit);
                      const hasVariants = Array.isArray(item.variants) && item.variants.length > 0;
                      const activeVariantKg = Number(item.unitWeightKg) || 0;
                      const issuedUnitsNum = Number(item.actualIssuedQty) || 0;
                      const issuedKgVal = isNonStd && activeVariantKg > 0 ? issuedUnitsNum * activeVariantKg : issuedUnitsNum;

                      return (
                        <tr key={item.rowKey || idx} className="hover:bg-white/5">
                          <td className="py-3 px-3 text-center font-mono text-gray-500">{idx + 1}</td>
                          <td className="py-3 px-4 font-medium text-white">
                            {(() => {
                              const targetRecipe =
                                recipes.find((r) => String(r._id) === String(item.sourceRecipeId)) ||
                                (activeRecipe && String(activeRecipe._id) === String(item.sourceRecipeId)
                                  ? activeRecipe
                                  : null) ||
                                activeOrder?.items?.find(
                                  (ordIt) =>
                                    ordIt.recipe && String(ordIt.recipe._id) === String(item.sourceRecipeId)
                                )?.recipe;
                              const sourceIng = targetRecipe?.ingredients?.[item.sourceIngIdx] || {
                                rawMaterial: item.rawMaterialId,
                                materialName: item.originalMaterialName || item.materialName
                              };
                              const slotHistory = getSlotHistory(
                                item.sourceRecipeId,
                                item.sourceIngIdx,
                                item.rowKey,
                                sourceIng
                              );
                              const hasChangedBefore = slotHistory.length > 1;
                              const currIdx = slotHistory.findIndex(
                                (h) =>
                                  (h.materialName || '').trim().toLowerCase() ===
                                  (item.materialName || '').trim().toLowerCase()
                              );
                              const nextIdx = currIdx >= 0 ? (currIdx + 1) % slotHistory.length : 0;
                              const nextHistItem = slotHistory[nextIdx];

                              return (
                                <>
                                  <div className="flex items-center gap-1.5">
                                    <span>{item.materialName}</span>
                                    <button
                                      type="button"
                                      onClick={(e) => openIngredientSwapModal(idx, e)}
                                      title="Change ingredient from Live Stock Ledger (updates recipe on Confirm Issue)"
                                      className="p-1 rounded hover:bg-white/10 text-gray-500 hover:text-primary transition-colors"
                                    >
                                      <Scale className="w-3 h-3" />
                                    </button>
                                    {hasChangedBefore && (
                                      <button
                                        type="button"
                                        onClick={(e) => handleRecycleIngredient(idx, e)}
                                        title={`Revert / toggle previous ingredient${
                                          nextHistItem ? `: ${nextHistItem.materialName}` : ''
                                        } (History: ${slotHistory
                                          .map((h) => h.materialName)
                                          .join(' → ')})`}
                                        className="p-1 rounded hover:bg-emerald-500/15 text-emerald-400 hover:text-emerald-300 transition-colors"
                                      >
                                        <Recycle className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                  {item.isSubstituted && item.originalMaterialName && (
                                    <div className="text-[10px] text-amber-400/90 font-normal mt-0.5">
                                      Previous in recipe: <span className="font-mono">{item.originalMaterialName}</span> (updates on Confirm Issue)
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-3 align-top">
                            {(() => {
                              const activeGrns = item.activeGrns || [];
                              const allocs = item.grnAllocations || [];
                              const reqCompareQty =
                                isNonStd && activeVariantKg > 0
                                  ? parseFloat(((Number(item.theoreticalGrossQty) || 0) / activeVariantKg).toFixed(4))
                                  : Number(item.theoreticalGrossQty) || 0;
                              const allocSum = allocs.reduce(
                                (sum, a) => sum + (parseFloat(a.quantity) || 0),
                                0
                              );
                              const effectiveIssuedForCompare =
                                allocs.length > 0 ? allocSum : (Number(item.actualIssuedQty) || 0);
                              const shortfallQty = parseFloat(
                                (reqCompareQty - effectiveIssuedForCompare).toFixed(4)
                              );
                              const excessQty = parseFloat(
                                (effectiveIssuedForCompare - reqCompareQty).toFixed(4)
                              );
                              const needsMore = reqCompareQty > 0 && shortfallQty > 0.0001;
                              const exceedsRequired = reqCompareQty > 0 && excessQty > 0.0001;

                              if (activeGrns.length === 0) {
                                return (
                                  <div className="space-y-1">
                                    <span className="text-[11px] font-mono text-zinc-500">
                                      No active GRN
                                    </span>
                                    {exceedsRequired && (
                                      <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-400 text-[10px] font-mono font-semibold">
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                        Exceeds required (+{format3Decimals(excessQty)} {stockUnit})
                                      </div>
                                    )}
                                  </div>
                                );
                              }
                              const selectedElsewhere = new Set(
                                allocs.filter((a) => a.ledgerId).map((a) => String(a.ledgerId))
                              );
                              const hasPendingBlank = allocs.some((a) => !a.ledgerId);
                              const hasMoreGrns =
                                !hasPendingBlank &&
                                activeGrns.some((g) => !selectedElsewhere.has(String(g.ledgerId)));

                              return (
                                <div className="space-y-1.5 min-w-[260px]">
                                  {allocs.map((alloc, allocIdx) => {
                                    const otherIds = new Set(
                                      allocs
                                        .filter((a, i) => i !== allocIdx && a.ledgerId)
                                        .map((a) => String(a.ledgerId))
                                    );
                                    const optionsForSlot = activeGrns.filter(
                                      (g) =>
                                        (alloc.ledgerId && String(g.ledgerId) === String(alloc.ledgerId)) ||
                                        !otherIds.has(String(g.ledgerId))
                                    );
                                    const isLastRow = allocIdx === allocs.length - 1;

                                    return (
                                      <div key={`${alloc.ledgerId || 'new'}_${allocIdx}`} className="flex flex-wrap items-center gap-1.5">
                                        <select
                                          value={alloc.ledgerId}
                                          onChange={(e) => handleGrnSelectChange(idx, allocIdx, e.target.value)}
                                          className={`flex-1 min-w-[130px] bg-black border rounded-lg px-2 py-1 text-[11px] font-mono focus:outline-none focus:border-primary cursor-pointer ${
                                            alloc.ledgerId
                                              ? 'border-white/15 text-amber-300'
                                              : 'border-primary/60 text-white'
                                          }`}
                                        >
                                          <option value="">-- Select GRN --</option>
                                          {optionsForSlot.map((g) => (
                                            <option key={g.ledgerId} value={g.ledgerId}>
                                              {formatGrnLabel(g.grnNumber)} - {format3Decimals(g.remainingQty)} {g.unit}
                                            </option>
                                          ))}
                                        </select>
                                        <input
                                          type="number"
                                          step="0.0001"
                                          min="0"
                                          max={alloc.ledgerId ? alloc.maxQty : undefined}
                                          disabled={!alloc.ledgerId}
                                          placeholder="Qty"
                                          value={alloc.quantity}
                                          onChange={(e) => handleGrnQtyChange(idx, allocIdx, e.target.value)}
                                          title={
                                            alloc.ledgerId
                                              ? `Available in ${formatGrnLabel(alloc.grnNumber)}: ${format3Decimals(alloc.maxQty)} ${alloc.unit || stockUnit}`
                                              : 'Select a GRN first'
                                          }
                                          className="w-16 bg-black border border-white/15 text-white text-right rounded-lg px-1.5 py-1 text-[11px] font-mono font-bold focus:outline-none focus:border-primary disabled:opacity-40"
                                        />
                                        <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                          {alloc.unit || stockUnit}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveGrnAllocation(idx, allocIdx)}
                                          title="Remove GRN"
                                          className="p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>

                                        {isLastRow && needsMore && (
                                          <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap">
                                            (+{format3Decimals(shortfallQty)} {stockUnit} more req.)
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}

                                  <div className="flex flex-wrap items-center gap-2">
                                    {hasMoreGrns && (
                                      <button
                                        type="button"
                                        onClick={() => handleAddGrnAllocation(idx)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 hover:bg-primary/20 border border-primary/25 text-primary text-[10px] font-semibold transition-colors"
                                      >
                                        <Plus className="w-3 h-3" />
                                        Add GRN
                                      </button>
                                    )}

                                    {allocs.length === 0 && needsMore && (
                                      <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap">
                                        (+{format3Decimals(shortfallQty)} {stockUnit} more req.)
                                      </span>
                                    )}

                                    {exceedsRequired && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-400 text-[10px] font-mono font-semibold">
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                        Exceeds required (+{format3Decimals(excessQty)} {stockUnit})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-gray-200">
                            {format3Decimals(item.theoreticalGrossQty)} {recipeUnit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-cyan-300">
                            {isNonStd && activeVariantKg > 0 ? (
                              <div>
                                <div>{format3Decimals(item.availableStock * activeVariantKg)} kg</div>
                                <div className="text-[10px] text-cyan-400/75 font-normal">
                                  ({format3Decimals(activeVariantKg)} kg × {format3Decimals(item.availableStock)} {stockUnit})
                                </div>
                              </div>
                            ) : (
                              <div>
                                {format3Decimals(item.availableStock)} {stockUnit}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isNonStd ? (
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                  {hasVariants ? (
                                    <select
                                      value={activeVariantKg || item.variants[0]}
                                      onChange={(e) => handleVariantChange(idx, e.target.value)}
                                      className="bg-black border border-emerald-500/50 rounded-lg px-2 py-1 text-xs text-emerald-300 font-mono font-semibold focus:outline-none focus:border-primary cursor-pointer"
                                      title={`Select ${stockUnit} weight variant (in kg)`}
                                    >
                                      {item.variants.map((v, vIdx) => (
                                        <option key={vIdx} value={v}>
                                          {format3Decimals(v)} kg / {stockUnit}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="number"
                                        step="any"
                                        min="0.001"
                                        placeholder="Wt (kg)"
                                        value={item.unitWeightKg || ''}
                                        onChange={(e) => handleVariantChange(idx, e.target.value)}
                                        className="w-20 bg-black border border-emerald-500/50 text-right rounded-lg px-2 py-1 text-xs text-emerald-300 font-mono focus:outline-none focus:border-primary"
                                      />
                                      <span className="text-[10px] font-mono text-gray-400">kg/{stockUnit}</span>
                                    </div>
                                  )}
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    required
                                    placeholder={`Qty (${stockUnit})`}
                                    value={item.actualIssuedQty}
                                    onChange={(e) => handleActualQtyChange(idx, e.target.value)}
                                    className="w-24 bg-black border border-primary/50 text-right rounded-lg px-2.5 py-1 text-xs text-primary font-mono font-bold focus:outline-none focus:border-primary"
                                  />
                                  <span className="text-[11px] font-mono text-gray-300">{stockUnit}</span>
                                </div>
                                {activeVariantKg > 0 && (
                                  <span className="text-[10px] font-mono text-emerald-400">
                                    {format3Decimals(activeVariantKg)} kg × {format3Decimals(issuedUnitsNum)} {stockUnit} ={' '}
                                    <strong>{format3Decimals(issuedKgVal)} kg</strong>
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  step="0.0001"
                                  min="0"
                                  required
                                  value={item.actualIssuedQty}
                                  onChange={(e) => handleActualQtyChange(idx, e.target.value)}
                                  className="w-28 bg-black border border-primary/50 text-right rounded-lg px-2.5 py-1 text-xs text-primary font-mono font-bold focus:outline-none focus:border-primary"
                                />
                                <span className="text-[11px] font-mono text-gray-400">{stockUnit}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold">
                            {isNegative ? (
                              <span className="inline-flex items-center gap-1 text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded">
                                <AlertTriangle className="w-3 h-3" />
                                {isNonStd && activeVariantKg > 0
                                  ? `${format3Decimals(item.remainingStock * activeVariantKg)} kg (${format3Decimals(item.remainingStock)} ${stockUnit})`
                                  : `${format3Decimals(item.remainingStock)} ${stockUnit}`}{' '}
                                (Deficit)
                              </span>
                            ) : isNonStd && activeVariantKg > 0 ? (
                              <div className="flex flex-col items-end">
                                <span className="text-emerald-400">
                                  {format3Decimals(item.remainingStock * activeVariantKg)} kg
                                </span>
                                <span className="text-[10px] text-emerald-400/75 font-normal">
                                  ({format3Decimals(activeVariantKg)} kg × {format3Decimals(item.remainingStock)} {stockUnit})
                                </span>
                              </div>
                            ) : (
                              <span className="text-emerald-400">
                                {format3Decimals(item.remainingStock)} {stockUnit}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-end gap-3 pt-6 border-t border-white/10 mt-6">
                <button
                  type="button"
                  onClick={handleConfirmIssue}
                  disabled={issuing}
                  className="px-6 py-2.5 rounded-xl bg-primary text-black font-semibold hover:bg-primary/90 disabled:opacity-50 text-sm shadow-lg shadow-primary/20 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {issuing ? 'Deducting Stock...' : 'Confirm Issue'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Previous Issues Audit Trail */}
      {(() => {
        const hasHistoryFilter = Boolean(historySearch.trim() || historyStartDate || historyEndDate);
        const isWithinLast5Days = (dateVal) => {
          if (!dateVal) return false;
          const d = new Date(dateVal);
          if (isNaN(d.getTime())) return false;
          const cutoff = new Date();
          cutoff.setHours(0, 0, 0, 0);
          cutoff.setDate(cutoff.getDate() - 4); // Today + previous 4 days = last 5 days
          return d >= cutoff;
        };

        const filteredIssues = !hasHistoryFilter
          ? (() => {
              const recent = issues.filter((iss) => isWithinLast5Days(iss.issueDate || iss.createdAt));
              return recent.length >= 7 ? recent : issues.slice(0, 7);
            })()
          : issues.filter((iss) => {
              const dtVal = iss.issueDate || iss.createdAt;
              const dtStr = dtVal ? getLocalDateStr(dtVal) : '';
              if (historyStartDate && (!dtStr || dtStr < historyStartDate)) return false;
              if (historyEndDate && (!dtStr || dtStr > historyEndDate)) return false;

              if (!historySearch.trim()) return true;
              const q = historySearch.trim().toLowerCase();
              const itemMatches = (iss.items || []).some(
                (it) =>
                  (it.materialName && it.materialName.toLowerCase().includes(q)) ||
                  (it.grnAllocations || []).some(
                    (ga) => ga.grnNumber && ga.grnNumber.toLowerCase().includes(q)
                  )
              );
              return (
                (iss.issueNumber && iss.issueNumber.toLowerCase().includes(q)) ||
                (iss.batchCode && iss.batchCode.toLowerCase().includes(q)) ||
                (iss.productName && iss.productName.toLowerCase().includes(q)) ||
                (iss.buyerName && iss.buyerName.toLowerCase().includes(q)) ||
                (iss.notes && iss.notes.toLowerCase().includes(q)) ||
                (iss.kitchenSupervisor && iss.kitchenSupervisor.toLowerCase().includes(q)) ||
                (iss.productionOrder?.orderNumber && iss.productionOrder.orderNumber.toLowerCase().includes(q)) ||
                itemMatches
              );
            });

        return (
          <div className="relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <History className="w-5 h-5 text-primary" />
                  Issue History
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-initial w-full sm:w-[240px] min-w-0">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl pl-9 pr-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-primary transition-colors"
                  />
                </div>
                <input
                  type="date"
                  value={historyStartDate}
                  onChange={(e) => setHistoryStartDate(e.target.value)}
                  title="From"
                  className="flex-1 sm:flex-initial min-w-0 bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-primary"
                />
                <input
                  type="date"
                  value={historyEndDate}
                  onChange={(e) => setHistoryEndDate(e.target.value)}
                  title="To"
                  className="flex-1 sm:flex-initial min-w-0 bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-primary"
                />
                {hasHistoryFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistorySearch('');
                      setHistoryStartDate('');
                      setHistoryEndDate('');
                    }}
                    className="text-xs text-gray-400 hover:text-white underline font-medium"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="py-12 flex justify-center">
                <Loader />
              </div>
            ) : issues.length === 0 ? (
              <div className="bg-secondary/10 border border-white/10 rounded-2xl p-8 text-center text-gray-400 text-sm">
                No previous kitchen material issues logged yet.
              </div>
            ) : filteredIssues.length === 0 ? (
              <div className="bg-secondary/10 border border-white/10 rounded-2xl p-8 text-center text-gray-400 text-sm">
                {hasHistoryFilter
                  ? 'No kitchen issues found matching active search / date filters.'
                  : 'No kitchen issues recorded in the last 5 days. Use the search bar or date filters to view older issues.'}
                {hasHistoryFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistorySearch('');
                      setHistoryStartDate('');
                      setHistoryEndDate('');
                    }}
                    className="block mx-auto mt-2 text-xs text-primary hover:underline font-semibold"
                  >
                    Clear Search Filter
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-secondary/10 border border-white/10 rounded-2xl overflow-hidden backdrop-blur-md">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/5 border-b border-white/10 text-gray-400 font-semibold uppercase tracking-wider">
                        <th className="py-3 px-3 w-8 text-center"></th>
                        <th className="py-3 px-4">Issue No</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Recipe / Product</th>
                        <th className="py-3 px-4 text-center">Batches</th>
                        <th className="py-3 px-4 text-center">Items Handed Over</th>
                        <th className="py-3 px-4">Notes</th>
                        <th className="py-3 px-4 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredIssues.map((iss) => {
                    const isExpanded = expandedIssueId === iss._id;
                    const totalQty = iss.totalIssuedKg || (iss.items || []).reduce((s, it) => s + (it.actualIssuedQty || 0), 0);

                    return (
                      <React.Fragment key={iss._id}>
                        <tr
                          onClick={() => setExpandedIssueId(isExpanded ? null : iss._id)}
                          className={`hover:bg-white/10 cursor-pointer transition-colors ${
                            isExpanded ? 'bg-white/10 border-b border-primary/30' : ''
                          }`}
                          title="Click to view issued materials with opening & closing stock"
                        >
                          <td className="py-3 px-3 text-center">
                            <span className="p-1 rounded-lg text-gray-400 hover:text-white inline-flex items-center">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-primary" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-primary">
                            <div>{iss.issueNumber}</div>
                            {iss.batchCode && (
                              <div className="text-[10px] font-mono text-cyan-300/90 mt-0.5">{iss.batchCode}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-gray-300">{new Date(iss.issueDate).toLocaleDateString()}</td>
                          <td className="py-3 px-4 font-mono text-gray-200">
                            {iss.productName || iss.productionOrder?.orderNumber || 'Recipe Issue'}
                          </td>
                          <td className="py-3 px-4 text-center font-mono font-bold text-primary">
                            {iss.batches !== undefined && iss.batches !== null ? `${iss.batches} b` : '1 b'}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                              {iss.items?.length || 0} Materials
                              <span className="text-[10px] text-gray-400">
                                ({isExpanded ? 'Collapse' : 'Click to view'})
                              </span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-gray-400">{iss.notes || '—'}</td>
                          <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleDeleteIssue(iss._id, iss.issueNumber)}
                              disabled={deletingId === iss._id}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 border border-rose-500/25 transition-all text-xs flex items-center gap-1.5 mx-auto disabled:opacity-50"
                              title="Delete issue and undo warehouse stock reductions"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{deletingId === iss._id ? 'Reverting...' : 'Delete'}</span>
                            </button>
                          </td>
                        </tr>

                        {/* Dropdown breakdown row for all materials issued */}
                        {isExpanded && (
                          <tr className="bg-black/60 border-b border-white/15">
                            <td colSpan={8} className="p-3 sm:p-5">
                              <div className="bg-secondary/25 border border-white/10 rounded-xl p-4 shadow-inner">
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-white/10">
                                  <div className="flex items-center gap-2">
                                    <UtensilsCrossed className="w-4 h-4 text-primary" />
                                    <span className="text-xs font-bold text-primary uppercase tracking-wider">
                                      Issued Materials Breakdown ({iss.items?.length || 0} items)
                                    </span>
                                    <span className="text-xs text-gray-400 font-mono ml-2">
                                      Total Issued: <strong className="text-white">{format3Decimals(totalQty)} kg</strong>
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-gray-400">
                                    Click row again to collapse
                                  </span>
                                </div>

                                <div className="overflow-x-auto">
                                  <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                      <tr className="bg-white/5 border-b border-white/10 text-gray-400 uppercase text-[10px] tracking-wider font-semibold">
                                        <th className="py-2.5 px-3">#</th>
                                        <th className="py-2.5 px-4 font-medium">Material Name</th>
                                        <th className="py-2.5 px-4 text-right font-semibold text-cyan-300">
                                          Opening Stock
                                        </th>
                                        <th className="py-2.5 px-4 text-right font-bold text-primary">
                                          Issued Stock
                                        </th>
                                        <th className="py-2.5 px-4 text-right font-semibold text-emerald-400">
                                          Closing Stock
                                        </th>
                                        <th className="py-2.5 px-4 text-right text-gray-400">Theoretical Gross</th>
                                        <th className="py-2.5 px-3 text-center">Unit</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {(iss.items || []).map((item, itIdx) => {
                                        const issuedVal = Number(item.actualIssuedQty) || 0;
                                        const openingVal =
                                          item.openingStock !== undefined && item.openingStock !== null
                                            ? Number(item.openingStock)
                                            : item.closingStock !== undefined && item.closingStock !== null
                                            ? Number(item.closingStock) + issuedVal
                                            : (Number(item.availableStock) || issuedVal);

                                        const closingVal =
                                          item.closingStock !== undefined && item.closingStock !== null
                                            ? Number(item.closingStock)
                                            : Math.max(0, openingVal - issuedVal);

                                        const isItNonStd = isNonStandardUnit(item.unit) && Number(item.unitWeightKg) > 0;
                                        const wtKg = Number(item.unitWeightKg) || 0;

                                        return (
                                          <tr key={itIdx} className="hover:bg-white/5 transition-colors">
                                            <td className="py-2.5 px-3 font-mono text-gray-500">{itIdx + 1}</td>
                                            <td className="py-2.5 px-4 font-medium text-white">
                                              <div>{item.materialName}</div>
                                              {Array.isArray(item.grnAllocations) && item.grnAllocations.length > 0 && (
                                                <div className="text-[10px] font-mono text-amber-300/90 mt-0.5">
                                                  {item.grnAllocations
                                                    .map(
                                                      (ga) =>
                                                        `${formatGrnLabel(ga.grnNumber)}: ${format3Decimals(ga.quantity)} ${item.unit || 'kg'}`
                                                    )
                                                    .join(' | ')}
                                                </div>
                                              )}
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-cyan-300">
                                              {isItNonStd ? (
                                                <div>
                                                  <div>{format3Decimals(openingVal * wtKg)} kg</div>
                                                  <div className="text-[10px] font-normal text-cyan-400/75">
                                                    ({format3Decimals(wtKg)} kg × {format3Decimals(openingVal)} {item.unit})
                                                  </div>
                                                </div>
                                              ) : (
                                                <span>{format3Decimals(openingVal)} {item.unit || 'kg'}</span>
                                              )}
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono font-bold text-primary">
                                              {isItNonStd ? (
                                                <div>
                                                  <div>- {format3Decimals(issuedVal * wtKg)} kg</div>
                                                  <div className="text-[10px] font-normal text-emerald-400">
                                                    ({format3Decimals(wtKg)} kg × {format3Decimals(issuedVal)} {item.unit})
                                                  </div>
                                                </div>
                                              ) : (
                                                <div>- {format3Decimals(issuedVal)} {item.unit || 'kg'}</div>
                                              )}
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-400">
                                              {isItNonStd ? (
                                                <div>
                                                  <div>{format3Decimals(closingVal * wtKg)} kg</div>
                                                  <div className="text-[10px] font-normal text-emerald-400/75">
                                                    ({format3Decimals(wtKg)} kg × {format3Decimals(closingVal)} {item.unit})
                                                  </div>
                                                </div>
                                              ) : (
                                                <span>{format3Decimals(closingVal)} {item.unit || 'kg'}</span>
                                              )}
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-gray-400">
                                              {format3Decimals(item.recipeGrossKg || item.theoreticalGrossQty)} kg
                                            </td>
                                            <td className="py-2.5 px-3 text-center text-gray-400 font-mono">
                                              {item.unit || 'kg'}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
          </div>
        );
      })()}

      {/* MINI POPOVER BESIDE INGREDIENT: Substitute / Change Issue Ingredient from Live Stock Ledger */}
      {swapModalRowIdx !== null && issueItems[swapModalRowIdx] && (
        <>
          {/* Transparent click-away layer (no screen blur or dark overlay) */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setSwapModalRowIdx(null)}
          />
          <div
            style={{
              top: `${swapPopoverPos.top}px`,
              left: `${swapPopoverPos.left}px`,
              width: `${swapPopoverPos.width}px`,
              maxHeight: 'calc(100vh - 110px)'
            }}
            className="fixed z-50 bg-[#141418] border border-white/20 rounded-xl p-3 shadow-2xl space-y-2.5 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-white/10 pb-2">
              <div className="min-w-0 pr-2">
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">Swap: {issueItems[swapModalRowIdx].materialName}</span>
                </h3>
                <p className="text-[10px] text-gray-400 truncate mt-0.5">
                  Updates recipe on Confirm Issue &bull; Deducts selected stock
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwapModalRowIdx(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Search Bar */}
            <div className="relative">
              <Search className="w-3 h-3 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="Search stock ledger..."
                value={swapSearch}
                onChange={(e) => setSwapSearch(e.target.value)}
                className="w-full bg-black border border-white/15 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-primary"
              />
            </div>

            {/* Scrollable Live Stock Ledger Ingredients List */}
            <div className="max-h-52 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-lg bg-black/60">
              {rawMaterials
                .filter((rm) => {
                  if (!swapSearch.trim()) return true;
                  const q = swapSearch.trim().toLowerCase();
                  return (
                    (rm.name && rm.name.toLowerCase().includes(q)) ||
                    (rm.code && rm.code.toLowerCase().includes(q)) ||
                    (rm.baseUnit && rm.baseUnit.toLowerCase().includes(q)) ||
                    (rm.storageType && rm.storageType.toLowerCase().includes(q))
                  );
                })
                .map((rm) => {
                  const isCurrent =
                    String(rm._id) === String(issueItems[swapModalRowIdx].rawMaterialId) ||
                    rm.name.trim().toLowerCase() === issueItems[swapModalRowIdx].materialName.trim().toLowerCase();
                  const isOriginalRecipe =
                    rm.name.trim().toLowerCase() ===
                    (issueItems[swapModalRowIdx].originalMaterialName || '').trim().toLowerCase();
                  const variants = getMaterialVariants(rm);
                  const isNonStd = isNonStandardUnit(rm.baseUnit) && variants.length > 0;
                  const primaryKg = isNonStd ? variants[0] : 0;

                  return (
                    <button
                      key={rm._id}
                      type="button"
                      onClick={() => handleSelectSubstituteIngredient(rm)}
                      className={`w-full text-left px-2.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                        isCurrent
                          ? 'bg-primary/15 text-primary'
                          : 'hover:bg-white/10 text-gray-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold truncate flex items-center gap-1">
                          <span className="truncate">{rm.name}</span>
                          {isOriginalRecipe && (
                            <span className="px-1 py-0.2 rounded text-[8px] font-mono bg-white/10 text-gray-300 shrink-0">
                              Recipe
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[9px] text-gray-400">
                          <span className="inline-flex items-center gap-0.5">
                            {rm.storageType === 'Cold' ? (
                              <ThermometerSnowflake className="w-2.5 h-2.5 text-cyan-400" />
                            ) : (
                              <Package className="w-2.5 h-2.5 text-amber-400" />
                            )}
                            {rm.storageType || 'Ambient'}
                          </span>
                          {isNonStd && (
                            <span className="text-emerald-400 font-mono truncate">
                              ({variants.map((v) => `${format3Decimals(v)}kg`).join('/')})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono">
                        <div className="text-[11px] font-bold text-cyan-300">
                          {isNonStd
                            ? `${format3Decimals((rm.currentStock || 0) * primaryKg)} kg`
                            : `${format3Decimals(rm.currentStock || 0)} ${rm.baseUnit || 'kg'}`}
                        </div>
                        {isNonStd && (
                          <div className="text-[9px] text-gray-400">
                            {format3Decimals(rm.currentStock || 0)} {rm.baseUnit}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default MaterialIssue;
