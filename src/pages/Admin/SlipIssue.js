import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  FileSpreadsheet,
  ClipboardList,
  ReceiptText,
  Printer,
  Download,
  Loader2,
  Hash,
  FileCheck2
} from 'lucide-react';
import { INVENTORY_MRP_URL } from '../../redux/Utils/constants';
import { toast } from 'react-toastify';
import MaterialIssue from './MaterialIssue';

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

  const [slipContext, setSlipContext] = useState({
    activeRecipe: null,
    activeOrder: null,
    calcBasis: 'BATCH',
    noOfBatches: '1',
    recipeYield: '',
    givenYield: '',
    issueDate: new Date().toISOString().split('T')[0],
    issueItems: []
  });

  const [issueSlipNo, setIssueSlipNo] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [downloadingKR, setDownloadingKR] = useState(false);
  const [downloadingSS, setDownloadingSS] = useState(false);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const printMenuRef = useRef(null);
  const downloadMenuRef = useRef(null);
  const batchInputRef = useRef(null);

  const isDownloading = downloadingKR || downloadingSS;

  const handleSlipContextChange = useCallback((ctx) => {
    setSlipContext(ctx);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (printMenuRef.current && !printMenuRef.current.contains(e.target)) {
        setShowPrintMenu(false);
      }
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target)) {
        setShowDownloadMenu(false);
      }
    };
    if (showPrintMenu || showDownloadMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showPrintMenu, showDownloadMenu]);

  const {
    activeRecipe,
    activeOrder,
    calcBasis,
    noOfBatches,
    recipeYield,
    givenYield,
    issueDate,
    issueItems
  } = slipContext;

  const hasSelection = Boolean(activeRecipe || (issueItems && issueItems.length > 0));
  const resolvedProductName =
    activeRecipe?.productName || activeOrder?.items?.[0]?.productName || '';
  const resolvedBuyerName =
    activeRecipe?.buyerName || activeOrder?.buyerName || activeOrder?.items?.[0]?.recipe?.buyerName || '';

  // Build slip rows directly from live Kitchen Store Issue items (reflecting any Scale/Recycle ingredient swaps!)
  const slipRows = useMemo(() => {
    if (!hasSelection) return [];
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe) || 1;
    const bNum = Math.max(0, parseFloat(noOfBatches) || 0);
    const gNum = Math.max(0, parseFloat(givenYield) || 0);
    const scaleFactor = calcBasis === 'YIELD' ? (stdY > 0 ? gNum / stdY : 0) : bNum;

    if (Array.isArray(issueItems) && issueItems.length > 0) {
      return issueItems.map((it, idx) => {
        const unitMult = Number(it.unitMultiplier) || 1;
        const baseEdibleKg = (Number(it.edibleBase) || 0) * unitMult;
        const lossFactor = Number(it.lossFactor) || 1.0;
        const baseGrossKg = baseEdibleKg * lossFactor;
        const kitchenQtyKg =
          it.theoreticalEdibleQty !== undefined
            ? Number(it.theoreticalEdibleQty) || 0
            : parseFloat((baseEdibleKg * scaleFactor).toFixed(4));
        const storeScaledQtyKg =
          it.theoreticalGrossQty !== undefined
            ? Number(it.theoreticalGrossQty) || 0
            : parseFloat((baseGrossKg * scaleFactor).toFixed(4));
        const origIng = activeRecipe?.ingredients?.[it.sourceIngIdx];

        return {
          idx: idx + 1,
          materialName: it.materialName || '',
          materialCode: origIng?.materialCode || '',
          edibleQuantity: baseEdibleKg,
          lossFactor,
          baseEdibleKg: parseFloat(baseEdibleKg.toFixed(4)),
          baseGrossKg: parseFloat(baseGrossKg.toFixed(4)),
          kitchenQtyKg: parseFloat(kitchenQtyKg.toFixed(4)),
          storeScaledQtyKg: parseFloat(storeScaledQtyKg.toFixed(4)),
          unit: it.recipeUnit || 'kg'
        };
      });
    }

    return (activeRecipe?.ingredients || []).map((ing, idx) => {
      const u = String(ing.unit || 'kg').trim().toLowerCase();
      const unitMult = u === 'g' || u === 'gm' || u === 'ml' ? 0.001 : 1;
      const baseEdibleKg = (Number(ing.edibleQuantity) || 0) * unitMult;
      const lossFactor = Number(ing.lossFactor) || 1.0;
      const baseGrossKg = baseEdibleKg * lossFactor;
      const displayUnit = u === 'g' || u === 'gm' ? 'kg' : u === 'ml' ? 'L' : ing.unit || 'kg';

      return {
        idx: idx + 1,
        materialName: ing.materialName || '',
        materialCode: ing.materialCode || '',
        edibleQuantity: baseEdibleKg,
        lossFactor,
        baseEdibleKg: parseFloat(baseEdibleKg.toFixed(4)),
        baseGrossKg: parseFloat(baseGrossKg.toFixed(4)),
        kitchenQtyKg: parseFloat((baseEdibleKg * scaleFactor).toFixed(4)),
        storeScaledQtyKg: parseFloat((baseGrossKg * scaleFactor).toFixed(4)),
        unit: displayUnit
      };
    });
  }, [hasSelection, issueItems, activeRecipe, calcBasis, noOfBatches, recipeYield, givenYield]);

  const effectiveTargetYieldKg = useMemo(() => {
    if (!hasSelection) return 0;
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe);
    if (calcBasis === 'YIELD') return parseFloat(givenYield) || 0;
    const bNum = parseFloat(noOfBatches) || 0;
    return parseFloat((stdY * bNum).toFixed(4));
  }, [hasSelection, activeRecipe, calcBasis, noOfBatches, recipeYield, givenYield]);

  const totals = useMemo(() => {
    const kitchenTotal = slipRows.reduce((s, r) => s + r.kitchenQtyKg, 0);
    const storeBaseTotal = slipRows.reduce((s, r) => s + r.baseGrossKg, 0);
    const storeScaledTotal = slipRows.reduce((s, r) => s + r.storeScaledQtyKg, 0);
    return {
      kitchenTotal: parseFloat(kitchenTotal.toFixed(4)),
      storeBaseTotal: parseFloat(storeBaseTotal.toFixed(4)),
      storeScaledTotal: parseFloat(storeScaledTotal.toFixed(4))
    };
  }, [slipRows]);

  const buildPayload = () => {
    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe) || 100;
    const bNum = parseFloat(noOfBatches) || 1;
    const gNum = parseFloat(givenYield) || stdY;
    return {
      recipeId: activeRecipe?._id || null,
      productName: resolvedProductName || 'Recipe',
      buyerName: resolvedBuyerName || '',
      calcBasis,
      batches: bNum,
      recipeYieldKg: stdY,
      givenYieldKg: gNum,
      dateStr: formatDateDMY(issueDate),
      issueSlipNo: issueSlipNo.trim(),
      batchNo: batchNo.trim(),
      ingredients: slipRows.map((r) => ({
        materialName: r.materialName,
        materialCode: r.materialCode || '',
        edibleQuantity: r.edibleQuantity,
        lossFactor: r.lossFactor || 1.0,
        unit: r.unit || 'kg'
      }))
    };
  };

  const triggerSlipDownload = async (type) => {
    if (!hasSelection || slipRows.length === 0) {
      toast.warn('Please select a recipe first');
      return;
    }
    const isKR = type === 'KITCHEN_REQ';
    const endpoint = isKR
      ? `${INVENTORY_MRP_URL}/slips/kitchen-requisition`
      : `${INVENTORY_MRP_URL}/slips/store-slip`;
    const safeProd = (resolvedProductName || 'Recipe')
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

  const handleDownloadChoice = async (mode) => {
    setShowDownloadMenu(false);
    if (mode === 'BOTH') {
      await triggerSlipDownload('KITCHEN_REQ');
      await new Promise((resolve) => setTimeout(resolve, 350));
      await triggerSlipDownload('STORE_SLIP');
      return;
    }
    await triggerSlipDownload(mode);
  };

  const escapeHtml = (val) =>
    String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const formatFixed3 = (val) => {
    const n = Number(val);
    if (isNaN(n)) return '0.000';
    return n.toFixed(3);
  };

  const handleDirectPrint = (mode = 'BOTH') => {
    setShowPrintMenu(false);
    if (!hasSelection || slipRows.length === 0) {
      toast.warn('Please select a recipe first');
      return;
    }

    const includeKR = mode === 'KITCHEN_REQ' || mode === 'BOTH';
    const includeSS = mode === 'STORE_SLIP' || mode === 'BOTH';

    const stdY = parseFloat(recipeYield) || getRecipeStandardYieldKg(activeRecipe) || 100;
    const bNum = parseFloat(noOfBatches) || 1;
    const gNum = parseFloat(givenYield) || stdY;
    const baseRef = calcBasis === 'YIELD' ? stdY : 1;
    const targetRef = calcBasis === 'YIELD' ? gNum : bNum;
    const dateLabel = formatDateDMY(issueDate);
    const prodName = escapeHtml(resolvedProductName || '');
    const buyName = escapeHtml(resolvedBuyerName || '');
    const slipNoStr = escapeHtml(issueSlipNo.trim());
    const batchNoStr = escapeHtml(batchNo.trim());

    const krRowsHtml = slipRows
      .map(
        (r) => `
        <tr class="ing-row">
          <td class="c med-l">${r.idx}</td>
          <td class="l">${escapeHtml(r.materialName)}</td>
          <td class="c">${escapeHtml(r.materialCode)}</td>
          <td class="r">${formatFixed3(r.kitchenQtyKg)}</td>
          <td class="c">${escapeHtml(r.unit)}</td>
          <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
          <td class="med-r"></td>
        </tr>`
      )
      .join('');

    const ssRowsHtml = slipRows
      .map(
        (r) => `
        <tr>
          <td class="c med-l">${r.idx}</td>
          <td class="l calibri">${escapeHtml(r.materialName)}</td>
          <td></td>
          <td></td>
          <td></td>
          <td class="c">${formatFixed3(r.baseGrossKg)}</td>
          <td class="c">${formatFixed3(r.storeScaledQtyKg)}</td>
          <td class="c unit-sm">${escapeHtml(r.unit)}</td>
          <td></td>
          <td class="med-r"></td>
        </tr>`
      )
      .join('');

    const krSectionHtml = includeKR
      ? `
  <div class="page kr-wrap">
    <table class="kr-table">
      <colgroup>
        <col style="width:4.5%" />
        <col style="width:19%" />
        <col style="width:7%" />
        <col style="width:9%" />
        <col style="width:4%" />
        <col style="width:10%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:4.5%" />
        <col style="width:6%" />
      </colgroup>
      <tr>
        <td colspan="16" class="kr-title med-l med-r" style="border-top:2px solid #000;">ALIMENTS GLOBAL PRIVATE LIMITED</td>
      </tr>
      <tr>
        <td colspan="16" class="kr-title med-l med-r">Process Check List</td>
      </tr>
      <tr>
        <td colspan="10" class="kr-meta med-l">Date: ${escapeHtml(dateLabel)}</td>
        <td colspan="6" class="kr-meta med-r">Product Name: ${prodName}</td>
      </tr>
      <tr>
        <th rowspan="4" class="kr-th med-l">S.No.</th>
        <th rowspan="4" class="kr-th">Ingredients</th>
        <th rowspan="4" class="kr-th">AGPL CODE</th>
        <th rowspan="4" class="kr-th">Quantity as per Recipe</th>
        <th rowspan="4" class="kr-th">Unit</th>
        <th class="kr-th">Batch No.</th>
        <th class="kr-th">1</th><th class="kr-th">2</th><th class="kr-th">3</th><th class="kr-th">4</th><th class="kr-th">5</th><th class="kr-th">6</th><th class="kr-th">7</th><th class="kr-th">8</th><th class="kr-th">9</th>
        <th class="kr-th med-r">Remark</th>
      </tr>
      <tr>
        <th class="kr-th">COOKING TEMP.</th>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr>
        <th class="kr-th">COOKING START TIME</th>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr>
        <th class="kr-th">COOKING END TIME</th>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      ${krRowsHtml}
      <tr class="buf-row">
        <td class="med-l"></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr class="sum-row">
        <td class="med-l"></td>
        <td class="l">Total Ingredient Wt.</td>
        <td></td>
        <td class="r">${formatFixed3(totals.kitchenTotal)}</td>
        <td class="c">kg</td>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr class="sum-row">
        <td class="med-l"></td>
        <td class="l">Avg. Yield/Batch</td>
        <td></td>
        <td class="r">${formatFixed3(effectiveTargetYieldKg)}</td>
        <td class="c">kg</td>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr class="sum-row">
        <td class="med-l"></td>
        <td class="l">Signed By Cook</td>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr class="sum-row med-b">
        <td class="med-l"></td>
        <td class="l">Recepie checked by Kitchen Incharge</td>
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
    </table>
    <div class="kr-footer">
      <span>REC-AGPL-QA-01-07</span>
      <span>Issue No: 01</span>
      <span>Revision No.: 01</span>
      <span>Issue Date: 04/11/2022</span>
    </div>
  </div>`
      : '';

    const ssSectionHtml = includeSS
      ? `
  <div class="page ss-wrap">
    <table class="ss-table">
      <colgroup>
        <col style="width:5.5%" />
        <col style="width:20%" />
        <col style="width:10.5%" />
        <col style="width:10%" />
        <col style="width:8%" />
        <col style="width:8%" />
        <col style="width:9%" />
        <col style="width:6.5%" />
        <col style="width:9.5%" />
        <col style="width:13%" />
      </colgroup>
      <tr>
        <td colspan="10" class="ss-company">ALIMENTS GLOBAL PRIVATE LIMITED</td>
      </tr>
      <tr>
        <td colspan="10" class="ss-sub">REQUISITION SLIP</td>
      </tr>
      <tr class="ss-meta">
        <td colspan="2" class="l med-l">Product Name:- ${prodName}</td>
        <td colspan="2" class="c">Order<br/>Reference : ${buyName}</td>
        <td class="c">No.Of Batch</td>
        <td class="c">${formatQty(baseRef)}</td>
        <td class="c">${formatQty(targetRef)}</td>
        <td class="l">Issue Slip No:</td>
        <td class="c">${slipNoStr}</td>
        <td class="l med-r">Date: ${escapeHtml(dateLabel)}</td>
      </tr>
      <tr class="ss-bno">
        <td colspan="10" class="l">B.NO. - ${batchNoStr}</td>
      </tr>
      <tr class="ss-th">
        <th class="med-l">S. No.</th>
        <th>Material Description</th>
        <th>GRN No.</th>
        <th>Batch Code</th>
        <th>Best Before</th>
        <th>Required Quantity</th>
        <th>Required Quantity</th>
        <th>Unit</th>
        <th>Issued Qty</th>
        <th class="med-r">Remark</th>
      </tr>
      ${ssRowsHtml}
      <tr>
        <td class="med-l"></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="med-r"></td>
      </tr>
      <tr class="ss-sig">
        <td class="med-l"></td>
        <td colspan="2" class="l">Required by:</td>
        <td colspan="4" class="l">Issued By:</td>
        <td colspan="3" class="l med-r">Received By:</td>
      </tr>
    </table>
    <div class="ss-footer">
      <span>REC-AGPL-STR-02-05</span>
      <span>Issue No: 01</span>
      <span>Revision No.: 00</span>
      <span>Issue Date: 04/10/2022</span>
    </div>
  </div>`
      : '';

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${prodName} - ${
      mode === 'KITCHEN_REQ'
        ? 'Kitchen Requisition'
        : mode === 'STORE_SLIP'
        ? 'Store Slip'
        : 'Kitchen Requisition & Store Slip'
    }</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; color: #000; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { width: 100%; page-break-after: always; }
    .page:last-child { page-break-after: auto; }

    .kr-wrap { font-family: Arial, sans-serif; font-size: 11px; }
    .kr-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .kr-table td, .kr-table th { border: 1px solid #000; padding: 3px 5px; vertical-align: middle; word-wrap: break-word; }
    .kr-title { text-align: center; font-weight: 700; font-size: 13px; padding: 4px !important; }
    .kr-meta { font-weight: 700; font-size: 11px; padding: 4px 6px !important; }
    .kr-th { text-align: center; font-weight: 700; font-size: 10.5px; }
    .kr-table tr.ing-row td { height: 22px; font-size: 11px; }
    .kr-table tr.buf-row td { height: 20px; }
    .kr-table tr.sum-row td { height: 22px; font-weight: 700; font-size: 11px; }
    .kr-footer { width: 100%; margin-top: 8px; display: flex; justify-content: space-between; font-family: Cambria, Georgia, serif; font-size: 11px; font-weight: 700; }

    .ss-wrap { font-family: "Times New Roman", Times, serif; font-size: 12px; }
    .ss-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .ss-table td, .ss-table th { border: 1px solid #000; padding: 3px 6px; vertical-align: middle; word-wrap: break-word; }
    .ss-company { text-align: center; font-weight: 700; font-size: 20px; border-top: 2px solid #000 !important; border-left: 2px solid #000 !important; border-right: 2px solid #000 !important; padding: 5px !important; }
    .ss-sub { text-align: center; font-weight: 700; font-size: 16px; border-left: 2px solid #000 !important; border-right: 2px solid #000 !important; padding: 4px !important; }
    .ss-meta td { font-weight: 700; font-size: 12px; padding: 4px 6px; }
    .ss-bno td { font-weight: 700; font-size: 11.5px; padding: 3px 6px; border-left: 2px solid #000 !important; border-right: 2px solid #000 !important; }
    .ss-th th { text-align: center; font-weight: 700; font-size: 12px; padding: 5px 4px; }
    .ss-table tr td { height: 21px; }
    .ss-sig td { height: 48px; vertical-align: top !important; font-weight: 700; font-size: 11.5px; padding-top: 5px !important; border-bottom: 2px solid #000 !important; }
    .ss-footer { width: 100%; margin-top: 10px; display: flex; justify-content: space-between; font-family: "Times New Roman", Times, serif; font-size: 12px; font-weight: 700; }

    .c { text-align: center; }
    .l { text-align: left; }
    .r { text-align: right; }
    .calibri { font-family: Calibri, Arial, sans-serif; font-size: 11.5px; }
    .unit-sm { font-family: Arial, sans-serif; font-size: 10px; }
    .med-l { border-left: 2px solid #000 !important; }
    .med-r { border-right: 2px solid #000 !important; }
    .med-b td { border-bottom: 2px solid #000 !important; }
  </style>
</head>
<body>
  ${krSectionHtml}
  ${ssSectionHtml}
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('Print error:', err);
        toast.error('Failed to open print dialog');
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 200);
  };

  const slipControls = (
    <div>
      <label className="block text-xs font-medium text-gray-300 mb-1">
        Slip No. &amp; Batch Code <span className="text-rose-400">*</span>
      </label>
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <FileCheck2 className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Slip No."
            value={issueSlipNo}
            onChange={(e) => setIssueSlipNo(e.target.value)}
            className="w-full h-[38px] bg-black border border-white/10 rounded-xl pl-8 pr-2 text-xs text-white font-mono placeholder-zinc-600 focus:outline-none focus:border-primary"
            title="Optional Issue Slip No."
          />
        </div>

        <div className="relative flex-1 min-w-0">
          <Hash className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={batchInputRef}
            type="text"
            required
            placeholder={`${buildAgBatchCode(issueDate)} *`}
            value={batchNo}
            onChange={(e) => setBatchNo(e.target.value)}
            onDoubleClick={() => setBatchNo(buildAgBatchCode(issueDate))}
            className={`w-full h-[38px] bg-black border rounded-xl pl-8 pr-2 text-xs text-white font-mono uppercase placeholder-zinc-600 focus:outline-none focus:border-primary ${
              !batchNo.trim() ? 'border-amber-500/40' : 'border-white/10'
            }`}
            title={`Batch Code is required for Confirm Issue (Double-click for ${buildAgBatchCode(issueDate)})`}
          />
        </div>

        <div ref={printMenuRef} className="relative shrink-0">
          <button
            type="button"
            disabled={!hasSelection || slipRows.length === 0}
            onClick={() => {
              setShowDownloadMenu(false);
              setShowPrintMenu((prev) => !prev);
            }}
            className={`h-[38px] w-[38px] inline-flex items-center justify-center rounded-xl border transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              showPrintMenu
                ? 'bg-cyan-500 text-black border-cyan-400 shadow-lg shadow-cyan-500/20'
                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300'
            }`}
            title="Print Slip"
          >
            <Printer className="w-4 h-4" />
          </button>

          {showPrintMenu && hasSelection && slipRows.length > 0 && (
            <div className="absolute right-0 mt-2 w-48 z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl p-1.5 space-y-1">
              <button
                type="button"
                onClick={() => handleDirectPrint('KITCHEN_REQ')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-2 transition-colors"
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                Kitchen Requisition
              </button>
              <button
                type="button"
                onClick={() => handleDirectPrint('STORE_SLIP')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-primary hover:bg-primary/15 flex items-center gap-2 transition-colors"
              >
                <ReceiptText className="w-3.5 h-3.5 shrink-0" />
                Store Slip
              </button>
              <button
                type="button"
                onClick={() => handleDirectPrint('BOTH')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-cyan-300 hover:bg-cyan-500/15 flex items-center gap-2 transition-colors border-t border-white/10 pt-2"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                Both
              </button>
            </div>
          )}
        </div>

        <div ref={downloadMenuRef} className="relative shrink-0">
          <button
            type="button"
            disabled={!hasSelection || slipRows.length === 0 || isDownloading}
            onClick={() => {
              setShowPrintMenu(false);
              setShowDownloadMenu((prev) => !prev);
            }}
            className={`h-[38px] w-[38px] inline-flex items-center justify-center rounded-xl border transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              showDownloadMenu
                ? 'bg-emerald-500 text-black border-emerald-400 shadow-lg shadow-emerald-500/20'
                : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
            }`}
            title="Download Excel"
          >
            {isDownloading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>

          {showDownloadMenu && hasSelection && slipRows.length > 0 && (
            <div className="absolute right-0 mt-2 w-48 z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl p-1.5 space-y-1">
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => handleDownloadChoice('KITCHEN_REQ')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-2 transition-colors disabled:opacity-40"
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                Kitchen Requisition
              </button>
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => handleDownloadChoice('STORE_SLIP')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-primary hover:bg-primary/15 flex items-center gap-2 transition-colors disabled:opacity-40"
              >
                <ReceiptText className="w-3.5 h-3.5 shrink-0" />
                Store Slip
              </button>
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => handleDownloadChoice('BOTH')}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-2 transition-colors border-t border-white/10 pt-2 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Both
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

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
        <div className="border-b border-white/10 pb-5">
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
              Raw Materials &amp; MRP
            </span>
            <span className="text-zinc-500 text-xs font-mono">&bull; Kitchen Store Issue &amp; Slips</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
            <FileSpreadsheet className="w-7 h-7 text-primary" />
            Slip Issue
          </h1>
          <p className="text-zinc-400 text-xs sm:text-sm mt-1">
            Issue kitchen stock and generate exact-format <strong className="text-emerald-400">Kitchen Requisition (Without Factor)</strong> &amp;{' '}
            <strong className="text-primary">Store Slip (After Factor)</strong>.
          </p>
        </div>

        {/* Full Kitchen Store Issue Workspace */}
        <MaterialIssue
          embedded
          onSlipContextChange={handleSlipContextChange}
          slipControls={slipControls}
          batchCode={batchNo}
          onBatchCodeReset={() => setBatchNo('')}
          onRequireBatchFocus={() => batchInputRef.current?.focus()}
        />
      </div>
    </div>
  );
};

export default SlipIssue;
