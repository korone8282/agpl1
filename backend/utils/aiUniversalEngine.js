const Product = require('../models/productModel');
const Category = require('../models/categoryModel');
const Data = require('../models/dataModel');
const Dispatch = require('../models/dispatchModel');
const Packed = require('../models/packedModel');
const Goal = require('../models/goalModel');
const Inventory = require('../models/inventoryModel');
const ProductionOrder = require('../models/productionOrderModel');
const BuyerOrder = require('../models/buyerOrderModel');
const RawMaterial = require('../models/rawMaterialModel');
const StockLedger = require('../models/stockLedgerModel');
const Recipe = require('../models/recipeModel');
const Container = require('../models/containerModel');
const MaterialIssue = require('../models/materialIssueModel');
const MaterialOrder = require('../models/materialOrderModel');
const PurchaseOrder = require('../models/purchaseOrderModel');
const KitchenVariance = require('../models/kitchenVarianceModel');
const UniversalPouch = require('../models/universalPouchModel');
const { getDaysInMonth } = require('./appYear');

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'a', 'an', 'and', 'or', 'but', 'if', 'of', 'at', 'by',
  'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'then', 'once', 'here',
  'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some',
  'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should',
  'now', 'what', 'whats', 'wht', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'tell', 'show', 'give',
  'list', 'get', 'find', 'search', 'check', 'calculate', 'calc', 'much', 'many', 'total', 'data', 'report', 'summary',
  'status', 'details', 'info', 'information', 'please', 'me', 'my', 'our', 'we', 'you', 'your', 'has', 'have', 'had',
  'do', 'does', 'did', 'today', 'yesterday', 'tomorrow', 'week', 'month', 'year', 'last', 'past', 'previous', 'days',
  'day', 'night', 'shift', 'stock', 'pouch', 'pouches', 'batch', 'batches', 'kg', 'kgs', 'gm', 'gms', 'raw', 'material',
  'materials', 'recipe', 'recipes', 'bom', 'container', 'containers', 'buyer', 'buyers', 'product', 'products', 'order',
  'orders', 'grn', 'issue', 'issues', 'variance', 'fg', 'match', 'vs', 'versus', 'compare', 'top', 'highest', 'lowest',
  'best', 'worst', 'value', 'cost', 'costing', 'rate', 'price', 'vendor', 'supplier', 'expiry', 'expiring', 'expired',
  'goal', 'goals', 'target', 'targets', 'kitchen', 'filling', 'dispatch', 'packed', 'filled', 'dispatched', 'leaked',
  'wastage', 'waste', 'boxes', 'box', 'workers', 'worker', 'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr',
  'april', 'may', 'jun', 'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october', 'nov',
  'november', 'dec', 'december'
]);

function formatNum(value, maxDecimals = 4) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  if (Number.isInteger(num)) return num.toLocaleString();
  const clean = parseFloat(num.toFixed(maxDecimals));
  return clean.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals
  });
}

function formatPouch(value) {
  return Math.round(Number(value) || 0).toLocaleString();
}

function formatINR(value) {
  const num = Number(value) || 0;
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatDateShort(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function parsePackSizeKg(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return raw > 10 ? parseFloat((raw / 1000).toFixed(4)) : parseFloat(raw.toFixed(4));
  }
  const str = String(raw).trim().toLowerCase();
  const numMatch = str.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return 0;
  const val = parseFloat(numMatch[1]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (str.includes('g') && !str.includes('kg')) return parseFloat((val / 1000).toFixed(4));
  if (val > 10) return parseFloat((val / 1000).toFixed(4));
  return parseFloat(val.toFixed(4));
}

function getMonthPouchesForYear(doc, year) {
  if (!doc) return [];
  const yKey = String(year);
  if (doc.yearlyPouches) {
    const byMap = typeof doc.yearlyPouches.get === 'function'
      ? doc.yearlyPouches.get(yKey)
      : doc.yearlyPouches[yKey];
    if (Array.isArray(byMap) && byMap.length > 0) return byMap;
  }
  return Array.isArray(doc.pouches) ? doc.pouches : [];
}

function isNonStdUnit(unit) {
  const u = String(unit || 'kg').trim().toLowerCase();
  return !['kg', 'kgs', 'g', 'gm', 'gms', 'l', 'ltr', 'litre', 'liter', 'ml'].includes(u);
}

function getRmVariants(rm) {
  const variants = [];
  if (Array.isArray(rm?.unitWeightVariants)) {
    rm.unitWeightVariants.forEach(v => {
      const n = Number(v);
      if (n > 0 && !variants.includes(n)) variants.push(n);
    });
  }
  if (Number(rm?.unitWeightKg) > 0 && !variants.includes(Number(rm.unitWeightKg))) {
    variants.unshift(Number(rm.unitWeightKg));
  }
  return variants;
}

function getRmStockKg(rm) {
  const rawStock = Number(rm?.currentStock) || 0;
  const vars = getRmVariants(rm);
  if (isNonStdUnit(rm?.baseUnit) && vars.length > 0) {
    return {
      stockKg: parseFloat((rawStock * vars[0]).toFixed(4)),
      isNonStd: true,
      primaryVariantKg: vars[0],
      variants: vars
    };
  }
  return { stockKg: rawStock, isNonStd: false, primaryVariantKg: 1, variants: vars };
}

function decodeAgplBatchCode(code) {
  const m = String(code || '').trim().toUpperCase().match(/^AG(\d{2})([A-L])(\d{2})([A-Z0-9]*)$/);
  if (!m) return null;
  const year = 2000 + parseInt(m[1], 10);
  const monthIdx = m[2].charCodeAt(0) - 65; // A=0 .. L=11
  const day = parseInt(m[3], 10);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  return {
    code: m[0],
    year,
    monthIndex: monthIdx,
    monthName: MONTH_NAMES[monthIdx],
    day,
    formattedDate: `${String(day).padStart(2, '0')} ${MONTH_NAMES[monthIdx].slice(0, 3)} ${year}`
  };
}

function extractKeywords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
}

function findBestRawMaterial(query, materials) {
  const qLower = String(query || '').toLowerCase();
  if (!materials || !materials.length) return null;

  // 1. Exact full name containment (longest name first)
  const sorted = [...materials].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));
  for (const m of sorted) {
    if (m.name && m.name.length >= 3 && qLower.includes(m.name.toLowerCase())) return m;
    if (m.code && m.code.length >= 3 && qLower.includes(m.code.toLowerCase())) return m;
  }

  // 2. Token overlap
  const qTokens = extractKeywords(qLower);
  if (!qTokens.length) return null;
  let best = null;
  let bestScore = 0;
  for (const m of materials) {
    const mTokens = extractKeywords(m.name || '');
    let score = 0;
    for (const qt of qTokens) {
      if (mTokens.some(mt => mt === qt || (qt.length >= 4 && (mt.includes(qt) || qt.includes(mt))))) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return bestScore >= 2 ? best : null;
}

function findBestRecipe(query, recipes, matchedProduct = null) {
  const qLower = String(query || '').toLowerCase();
  if (!recipes || !recipes.length) return null;

  if (matchedProduct) {
    const exactBoth = recipes.find(
      r =>
        (r.productName || '').toLowerCase() === (matchedProduct.name || '').toLowerCase() &&
        (r.buyerName || '').toLowerCase() === (matchedProduct.buyer || '').toLowerCase()
    );
    if (exactBoth) return exactBoth;
    const exactProd = recipes.find(
      r => (r.productName || '').toLowerCase() === (matchedProduct.name || '').toLowerCase()
    );
    if (exactProd) return exactProd;
  }

  // Direct inclusion
  const sorted = [...recipes].sort((a, b) => (b.productName?.length || 0) - (a.productName?.length || 0));
  for (const r of sorted) {
    if (
      r.productName &&
      qLower.includes(r.productName.toLowerCase()) &&
      r.buyerName &&
      qLower.includes(r.buyerName.toLowerCase())
    ) {
      return r;
    }
  }
  for (const r of sorted) {
    if (r.productName && r.productName.length >= 3 && qLower.includes(r.productName.toLowerCase())) {
      return r;
    }
  }

  // Token scoring
  const qTokens = extractKeywords(qLower);
  if (!qTokens.length) return null;
  let best = null;
  let bestScore = 0;
  for (const r of recipes) {
    const pTokens = extractKeywords(r.productName || '');
    const bTokens = extractKeywords(r.buyerName || '');
    let pScore = 0;
    let bScore = 0;
    for (const qt of qTokens) {
      if (pTokens.some(pt => pt === qt || (qt.length >= 4 && (pt.includes(qt) || qt.includes(pt))))) pScore += 2;
      if (bTokens.some(bt => bt === qt)) bScore += 1.5;
    }
    const total = pScore > 0 ? pScore + bScore : 0;
    if (total > bestScore) {
      bestScore = total;
      best = r;
    }
  }
  return bestScore >= 2 ? best : null;
}

// Resolve pronoun / follow-up context from recent chat history
function resolveFollowUpContext(query, history, allProducts, findBestProductMatchFn, findBuyerMatchFn) {
  const qLower = String(query || '').toLowerCase();
  const hasFollowUpCue =
    /\b(it|its|that|this product|same product|same buyer|same recipe|same material|what about|and for|how about|now for|also show)\b/i.test(
      qLower
    ) || qLower.split(/\s+/).length <= 5;

  if (!hasFollowUpCue || !Array.isArray(history) || history.length === 0) {
    return { inheritedProduct: null, inheritedBuyer: null };
  }

  // Scan recent user/assistant turns from newest to oldest
  for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
    const msg = history[i]?.content || '';
    if (!msg) continue;
    const prod = findBestProductMatchFn(msg, allProducts);
    if (prod) {
      return { inheritedProduct: prod, inheritedBuyer: prod.buyer || null };
    }
    const buyer = findBuyerMatchFn(msg, allProducts);
    if (buyer) {
      return { inheritedProduct: null, inheritedBuyer: buyer };
    }
  }
  return { inheritedProduct: null, inheritedBuyer: null };
}

// =========================================================================
// 1. BATCH CODE TRACEABILITY & POUCH MATCH HANDLER
// =========================================================================
async function handleBatchAndPouchMatch(q, matchedProduct, matchedBuyer, timeframe, prefs) {
  const qLower = q.toLowerCase();

  // Extract explicit batch codes (e.g. AG26L01, B101, BATCH-12)
  const agplBatchMatches = q.match(/\bAG\d{2}[A-L]\d{2}[A-Z0-9]*\b/gi) || [];
  const explicitBatchMatch = q.match(/\bbatch(?:\s+code|\s+no\.?|\s+number)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,})\b/i);
  let targetBatch = agplBatchMatches[0] || (explicitBatchMatch ? explicitBatchMatch[1] : null);
  if (targetBatch && ['code', 'codes', 'size', 'sizes', 'list', 'summary', 'report', 'wise', 'history', 'count'].includes(targetBatch.toLowerCase())) {
    targetBatch = null;
  }

  const dateFilter = timeframe.hasExplicitTimeframe
    ? { createdAt: { $gte: timeframe.start, $lte: timeframe.end } }
    : {};

  // Specific Batch Code Deep Traceability across ALL sections
  if (targetBatch) {
    const batchRegex = new RegExp(`^${targetBatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    const [dataDocs, varianceDocs, containers] = await Promise.all([
      Data.find({ 'dataList.batch': batchRegex }).sort({ createdAt: -1 }),
      KitchenVariance.find({ batchCode: batchRegex }).sort({ date: -1 }),
      Container.find({})
    ]);

    const containerStatusMap = new Map();
    containers.forEach(c => {
      containerStatusMap.set(String(c.name || '').trim().toLowerCase(), {
        name: c.name,
        type: c.type || 'Export',
        status: c.status || 'Active',
        dispatchedAt: c.dispatchedAt
      });
    });

    const summary = {
      batchCode: targetBatch.toUpperCase(),
      decoded: decodeAgplBatchCode(targetBatch),
      buyers: new Set(),
      products: new Set(),
      containers: new Set(),
      kitchenBatches: 0,
      kitchenYieldKg: 0,
      pouchFilled: 0,
      emptyWaste: 0,
      filledWastageKg: 0,
      pouchPacked: 0,
      boxes: 0,
      leaked: 0,
      xray: 0,
      pouchLoss: 0,
      logs: []
    };

    dataDocs.forEach(doc => {
      (doc.dataList || []).forEach(item => {
        if (!item.batch || !batchRegex.test(String(item.batch).trim())) return;
        if (item.buyerName) summary.buyers.add(item.buyerName);
        if (item.productName) summary.products.add(item.productName);
        if (item.container) summary.containers.add(String(item.container).trim());

        const sec = doc.sectionMain;
        if (sec === 'Kitchen') {
          summary.kitchenBatches += Number(item.batchQuantity) || 0;
          summary.kitchenYieldKg += (Number(item.batchQuantity) || 0) * (Number(item.yield) || 0);
        } else if (sec === 'Filling') {
          summary.pouchFilled += Number(item.pouchQuantity) || 0;
          summary.emptyWaste += Number(item.empty) || 0;
          summary.filledWastageKg += Number(item.filled) || 0;
        } else if (sec === 'Dispatch') {
          summary.pouchPacked += Number(item.pouchPacked) || 0;
          summary.boxes += Number(item.box) || 0;
          summary.leaked += Number(item.leaked) || 0;
          summary.xray += Number(item.foreignMatter) || 0;
          summary.pouchLoss += Number(item.pouchLoss) || 0;
        }

        summary.logs.push({
          date: formatDateShort(doc.createdAt),
          section: sec,
          shift: doc.dayTime || 'Day',
          buyer: item.buyerName,
          product: item.productName,
          batch: item.batch,
          container: item.container || '—',
          qty:
            sec === 'Kitchen'
              ? `${formatNum(item.batchQuantity || 0, prefs.decimalPlaces)} b (${formatNum((Number(item.batchQuantity) || 0) * (Number(item.yield) || 0), 2)} kg)`
              : sec === 'Filling'
              ? `${formatPouch(item.pouchQuantity)} filled`
              : `${formatPouch(item.pouchPacked)} packed (${formatPouch(item.box)} box)`
        });
      });
    });

    const pouchDiff = summary.pouchFilled - (summary.pouchPacked + summary.leaked + summary.xray + summary.pouchLoss);
    const fgRemaining = summary.pouchFilled - (summary.pouchPacked + summary.leaked + summary.xray);
    const containerInfoList = [...summary.containers].map(cn => {
      const info = containerStatusMap.get(cn.toLowerCase());
      return info || { name: cn, status: 'Active', type: 'Export', dispatchedAt: null };
    });

    const contextData = {
      batchCode: summary.batchCode,
      decoded: summary.decoded,
      buyers: [...summary.buyers],
      products: [...summary.products],
      kitchenBatches: summary.kitchenBatches,
      kitchenYieldKg: summary.kitchenYieldKg,
      pouchFilled: summary.pouchFilled,
      emptyWaste: summary.emptyWaste,
      filledWastageKg: summary.filledWastageKg,
      pouchPacked: summary.pouchPacked,
      boxes: summary.boxes,
      leaked: summary.leaked,
      xray: summary.xray,
      pouchLoss: summary.pouchLoss,
      pouchMatchDifference: pouchDiff,
      fgRemainingStock: fgRemaining,
      containers: containerInfoList,
      varianceCount: varianceDocs.length,
      logs: summary.logs.slice(0, 15)
    };

    let answer = `### 🔍 Complete Batch Traceability: **${summary.batchCode}**\n\n`;
    if (summary.decoded) {
      answer += `📅 **Decoded AGPL Batch Date:** \`${summary.decoded.formattedDate}\` *(Year ${summary.decoded.year}, Month ${summary.decoded.monthName}, Day ${summary.decoded.day})*\n\n`;
    }

    if (summary.logs.length === 0 && varianceDocs.length === 0) {
      answer += `No production, filling, dispatch, or variance records were found for batch code **\`${summary.batchCode}\`**.\n\n`;
      answer += `💡 *Verify the batch spelling in **[Pouch Match](/admin/Pouch-Match)** or **[FG Stock](/admin/FG-Stock)**.*`;
      return { intent: 'BATCH_POUCH_MATCH', answer, contextData };
    }

    answer += `- **Buyer(s):** ${[...summary.buyers].join(', ') || '—'} | **Product(s):** ${[...summary.products].join(', ') || '—'}\n`;
    if (containerInfoList.length > 0) {
      answer += `- **Container(s):** ${containerInfoList
        .map(c => `\`${c.name}\` (${c.status}${c.dispatchedAt ? ` on ${formatDateShort(c.dispatchedAt)}` : ''})`)
        .join(', ')}\n`;
    }
    answer += `\n| Stage / Metric | Value |\n`;
    answer += `| :--- | :--- |\n`;
    answer += `| 🍳 **Kitchen Cooked** | **${formatNum(summary.kitchenBatches, prefs.decimalPlaces)} batches** (${formatNum(summary.kitchenYieldKg, 2)} kg) |\n`;
    answer += `| 📦 **Pouches Filled** | **${formatPouch(summary.pouchFilled)} pouches** *(Empty Waste: ${formatPouch(summary.emptyWaste)}, Filled Wastage: ${formatNum(summary.filledWastageKg, 2)} kg)* |\n`;
    answer += `| 🚚 **Pouches Packed / Dispatched** | **${formatPouch(summary.pouchPacked)} pouches** (**${formatPouch(summary.boxes)} boxes**) |\n`;
    answer += `| ⚠️ **Leaked + X-Ray + Loss** | Leaked: **${formatPouch(summary.leaked)}** | X-Ray: **${formatPouch(summary.xray)}** | Loss: **${formatPouch(summary.pouchLoss)}** |\n`;
    answer += `| 🎯 **Pouch Match Difference** | **${pouchDiff === 0 ? '0 (Exact Match 🟢)' : `${pouchDiff > 0 ? '+' : ''}${formatPouch(pouchDiff)} pouches`}** |\n`;
    answer += `| 📊 **FG Remaining Stock** | **${formatPouch(fgRemaining)} pouches** *(Filled − Dispatched − Leaked − X-Ray)* |\n\n`;

    if (varianceDocs.length > 0) {
      answer += `#### ⚖️ Linked Kitchen Variance Tracker Records:\n`;
      answer += `| Date | Issue # | Issued (kg) | Filled Wt (kg) | Wastage (kg) | Variance % |\n`;
      answer += `| :--- | :--- | :---: | :---: | :---: | :---: |\n`;
      varianceDocs.slice(0, 5).forEach(v => {
        answer += `| ${formatDateShort(v.date)} | \`${v.issueNumber || '—'}\` | ${formatNum(v.totalIssuedKg || 0, 2)} | ${formatNum(v.filledWeightKg || 0, 2)} | ${formatNum(v.wastageKg || 0, 2)} | **${formatNum(v.variancePercent || 0, 2)}%** |\n`;
      });
      answer += `\n`;
    }

    answer += `#### 🧾 Shift Log Entries (${summary.logs.length}):\n`;
    answer += `| Date | Section | Shift | Product | Container | Output |\n`;
    answer += `| :--- | :---: | :---: | :--- | :--- | :--- |\n`;
    summary.logs.slice(0, 10).forEach(l => {
      answer += `| ${l.date} | \`${l.section}\` | ${l.shift} | **${l.product}** | ${l.container} | ${l.qty} |\n`;
    });
    answer += `\n💡 *Inspect full batch reconciliation in **[Pouch Match](/admin/Pouch-Match)** or **[FG Stock](/admin/FG-Stock)**.*`;

    return { intent: 'BATCH_POUCH_MATCH', answer, contextData };
  }

  // Otherwise: Pouch Match Reconciliation / Mismatch Summary
  const docs = await Data.find({
    sectionMain: { $in: ['Filling', 'Dispatch'] },
    ...dateFilter
  }).sort({ createdAt: -1 }).limit(800);

  const batchMap = new Map();
  docs.forEach(doc => {
    const sec = doc.sectionMain;
    (doc.dataList || []).forEach(item => {
      const batch = String(item.batch || '').trim().toUpperCase();
      if (!batch) return;
      if (matchedBuyer && String(item.buyerName || '').toLowerCase() !== matchedBuyer.toLowerCase()) return;
      if (matchedProduct && String(item.productName || '').toLowerCase() !== matchedProduct.name.toLowerCase()) return;

      const key = `${batch}|||${(item.productName || '').toLowerCase()}`;
      if (!batchMap.has(key)) {
        batchMap.set(key, {
          batch,
          buyer: item.buyerName || 'General',
          product: item.productName || 'Unknown',
          filled: 0,
          packed: 0,
          leaked: 0,
          xray: 0,
          loss: 0,
          lastDate: doc.createdAt
        });
      }
      const row = batchMap.get(key);
      if (sec === 'Filling') {
        row.filled += Number(item.pouchQuantity) || 0;
      } else if (sec === 'Dispatch') {
        row.packed += Number(item.pouchPacked) || 0;
        row.leaked += Number(item.leaked) || 0;
        row.xray += Number(item.foreignMatter) || 0;
        row.loss += Number(item.pouchLoss) || 0;
      }
    });
  });

  let rows = [...batchMap.values()].map(r => ({
    ...r,
    defects: r.leaked + r.xray + r.loss,
    diff: r.filled - (r.packed + r.leaked + r.xray + r.loss)
  }));

  const wantsMismatch = qLower.includes('mismatch') || qLower.includes('diff') || qLower.includes('unmatched');
  const wantsLeakage = qLower.includes('leak') || qLower.includes('xray') || qLower.includes('x-ray') || qLower.includes('defect');

  if (wantsMismatch) {
    rows = rows.filter(r => r.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  } else if (wantsLeakage) {
    rows = rows.filter(r => r.defects > 0).sort((a, b) => b.defects - a.defects);
  } else {
    rows.sort((a, b) => new Date(b.lastDate) - new Date(a.lastDate));
  }

  const totals = rows.reduce(
    (acc, r) => {
      acc.filled += r.filled;
      acc.packed += r.packed;
      acc.leaked += r.leaked;
      acc.xray += r.xray;
      acc.loss += r.loss;
      acc.diff += r.diff;
      return acc;
    },
    { filled: 0, packed: 0, leaked: 0, xray: 0, loss: 0, diff: 0 }
  );

  const contextData = {
    timeframe: timeframe.hasExplicitTimeframe ? timeframe.label : 'All Recent Records',
    matchedBuyer,
    matchedProduct: matchedProduct?.name || null,
    totalBatches: rows.length,
    totals,
    sample: rows.slice(0, 20)
  };

  let answer = `### 🎯 Pouch Match & Batch Reconciliation${timeframe.hasExplicitTimeframe ? ` (${timeframe.label})` : ''}\n\n`;
  if (rows.length === 0) {
    answer += `No matching batch records found for this filter.\n\n💡 *Try specifying a batch code like **"Trace batch AG26L01"** or open **[Pouch Match](/admin/Pouch-Match)**.*`;
  } else {
    answer += `Analyzed **${rows.length}** batch(es) — Total Filled: **${formatPouch(totals.filled)}** | Packed: **${formatPouch(totals.packed)}** | Leaked: **${formatPouch(totals.leaked)}** | X-Ray: **${formatPouch(totals.xray)}** | Net Diff: **${formatPouch(totals.diff)}**\n\n`;
    answer += `| Batch Code | Buyer | Product | Filled | Packed | Leaked + X-Ray | Difference |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: | :---: |\n`;
    rows.slice(0, 18).forEach(r => {
      const diffBadge = r.diff === 0 ? '🟢 0' : r.diff > 0 ? `🟡 +${formatPouch(r.diff)}` : `🔴 ${formatPouch(r.diff)}`;
      answer += `| **\`${r.batch}\`** | ${r.buyer} | ${r.product} | ${formatPouch(r.filled)} | ${formatPouch(r.packed)} | ${formatPouch(r.leaked + r.xray)} | **${diffBadge}** |\n`;
    });
    answer += `\n💡 *Ask **"Trace batch ${rows[0].batch}"** for full kitchen-to-container traceability, or open **[Pouch Match](/admin/Pouch-Match)**.*`;
  }

  return { intent: 'BATCH_POUCH_MATCH', answer, contextData };
}

// =========================================================================
// 2. FG STOCK (DISPATCHED CONTAINER BATCHES ONLY)
// =========================================================================
async function handleFGStock(q, matchedProduct, matchedBuyer, timeframe) {
  const dispatchedContainers = await Container.find({ status: 'Dispatched' });
  const dispatchedNames = new Set(
    dispatchedContainers.map(c => String(c.name || '').trim().toLowerCase()).filter(Boolean)
  );

  const dateFilter = timeframe.hasExplicitTimeframe
    ? { createdAt: { $gte: timeframe.start, $lte: timeframe.end } }
    : {};

  const dispatchDocs = await Data.find({ sectionMain: 'Dispatch', ...dateFilter });
  const eligibleBatchKeys = new Set();
  const dispatchedMap = new Map();

  dispatchDocs.forEach(doc => {
    (doc.dataList || []).forEach(item => {
      const containerKey = String(item.container || '').trim().toLowerCase();
      const batch = String(item.batch || '').trim();
      if (!batch || !containerKey || !dispatchedNames.has(containerKey)) return;

      const buyer = String(item.buyerName || '').trim();
      const product = String(item.productName || '').trim();
      if (matchedBuyer && buyer.toLowerCase() !== matchedBuyer.toLowerCase()) return;
      if (matchedProduct && product.toLowerCase() !== matchedProduct.name.toLowerCase()) return;

      const key = `${buyer.toLowerCase()}|||${product.toLowerCase()}|||${batch.toLowerCase()}`;
      eligibleBatchKeys.add(key);

      if (!dispatchedMap.has(key)) {
        dispatchedMap.set(key, {
          buyerName: buyer,
          productName: product,
          batchCode: batch,
          pouchFilled: 0,
          pouchDispatched: 0,
          pouchLeaked: 0,
          containers: new Set()
        });
      }
      const entry = dispatchedMap.get(key);
      entry.pouchDispatched += Number(item.pouchPacked) || 0;
      entry.pouchLeaked += (Number(item.leaked) || 0) + (Number(item.foreignMatter) || 0);
      entry.containers.add(String(item.container).trim());
    });
  });

  if (eligibleBatchKeys.size > 0) {
    const fillingDocs = await Data.find({ sectionMain: 'Filling' });
    fillingDocs.forEach(doc => {
      (doc.dataList || []).forEach(item => {
        const batch = String(item.batch || '').trim();
        if (!batch) return;
        const key = `${String(item.buyerName || '').trim().toLowerCase()}|||${String(item.productName || '').trim().toLowerCase()}|||${batch.toLowerCase()}`;
        if (!dispatchedMap.has(key)) return;
        dispatchedMap.get(key).pouchFilled += Number(item.pouchQuantity) || 0;
      });
    });
  }

  const rows = [...dispatchedMap.values()]
    .map(r => ({
      buyerName: r.buyerName,
      productName: r.productName,
      batchCode: r.batchCode,
      containers: [...r.containers].join(', '),
      pouchFilled: r.pouchFilled,
      pouchDispatched: r.pouchDispatched,
      pouchLeaked: r.pouchLeaked,
      remainingStock: r.pouchFilled - (r.pouchDispatched + r.pouchLeaked)
    }))
    .sort((a, b) => b.remainingStock - a.remainingStock);

  const totals = rows.reduce(
    (acc, r) => {
      acc.filled += r.pouchFilled;
      acc.dispatched += r.pouchDispatched;
      acc.leaked += r.pouchLeaked;
      acc.remaining += r.remainingStock;
      return acc;
    },
    { filled: 0, dispatched: 0, leaked: 0, remaining: 0 }
  );

  const contextData = {
    dispatchedContainersCount: dispatchedContainers.length,
    totalBatches: rows.length,
    totals,
    rows: rows.slice(0, 25)
  };

  let answer = `### 📦 Finished Goods (FG) Stock Report\n\n`;
  answer += `Showing batch-wise FG stock across **${dispatchedContainers.length}** dispatched container(s)${
    matchedProduct ? ` for **${matchedProduct.name}**` : matchedBuyer ? ` for **${matchedBuyer}**` : ''
  }.\n\n`;

  if (rows.length === 0) {
    answer += `No FG Stock entries found. *(FG Stock tracks batches linked to containers marked **Container Dispatched** in **[Export Data](/admin/Container-List)**.)*`;
  } else {
    answer += `- **Total Pouch Filled:** **${formatPouch(totals.filled)}** | **Dispatched:** **${formatPouch(totals.dispatched)}** | **Leaked + X-Ray:** **${formatPouch(totals.leaked)}** | **Remaining FG Stock:** **${formatPouch(totals.remaining)} pouches**\n\n`;
    answer += `| Buyer | Product | Batch Code | Pouch Filled | Dispatched | Leaked + X-Ray | **Remaining Stock** |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: | :---: |\n`;
    rows.slice(0, 20).forEach(r => {
      answer += `| ${r.buyerName} | **${r.productName}** | \`${r.batchCode}\` | ${formatPouch(r.pouchFilled)} | ${formatPouch(r.pouchDispatched)} | ${formatPouch(r.pouchLeaked)} | **${formatPouch(r.remainingStock)}** |\n`;
    });
    answer += `\n💡 *Filter by buyer, product, batch, or timeline in **[FG Stock](/admin/FG-Stock)**.*`;
  }

  return { intent: 'FG_STOCK', answer, contextData };
}

// =========================================================================
// 3. CONTAINERS & DISPATCHED CONTAINER HISTORY
// =========================================================================
async function handleContainersAndExports(q, matchedBuyer) {
  const qLower = q.toLowerCase();
  const allContainers = await Container.find({}).sort({ priority: 1, createdAt: -1 });

  const activeContainers = allContainers.filter(c => c.status !== 'Dispatched');
  const dispatchedContainers = allContainers
    .filter(c => c.status === 'Dispatched')
    .sort((a, b) => new Date(b.dispatchedAt || b.createdAt) - new Date(a.dispatchedAt || a.createdAt));

  // Check if user asked about a specific container by name
  const specificContainer = allContainers.find(
    c => c.name && c.name.trim().length >= 2 && qLower.includes(c.name.trim().toLowerCase())
  );

  if (specificContainer) {
    const dispatchDocs = await Data.find({
      sectionMain: 'Dispatch',
      'dataList.container': new RegExp(`^${specificContainer.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
    });

    const packedBySku = new Map();
    dispatchDocs.forEach(doc => {
      (doc.dataList || []).forEach(it => {
        if (String(it.container || '').trim().toLowerCase() !== specificContainer.name.trim().toLowerCase()) return;
        const k = `${String(it.buyerName || '').trim().toLowerCase()}|||${String(it.productName || '').trim().toLowerCase()}`;
        packedBySku.set(k, (packedBySku.get(k) || 0) + (Number(it.pouchPacked) || 0));
      });
    });

    let totalTarget = 0;
    let totalPacked = 0;
    const skuRows = (specificContainer.list || []).map(it => {
      const k = `${String(it.buyerName || '').trim().toLowerCase()}|||${String(it.productName || '').trim().toLowerCase()}`;
      const target = Number(it.pouch) || 0;
      const packed = packedBySku.get(k) || 0;
      const remain = Math.max(0, target - packed);
      const pct = target > 0 ? Math.min(100, (packed / target) * 100) : 0;
      totalTarget += target;
      totalPacked += packed;
      return { buyerName: it.buyerName, productName: it.productName, target, packed, remain, pct };
    });

    const contextData = {
      container: {
        name: specificContainer.name,
        type: specificContainer.type || 'Export',
        status: specificContainer.status || 'Active',
        priority: specificContainer.priority || 1,
        dispatchedAt: specificContainer.dispatchedAt
      },
      totalTarget,
      totalPacked,
      overallPct: totalTarget > 0 ? parseFloat(((totalPacked / totalTarget) * 100).toFixed(1)) : 0,
      skuRows
    };

    let answer = `### 🚢 Container Manifest: **${specificContainer.name}**\n\n`;
    answer += `- **Type:** \`${specificContainer.type || 'Export'}\` | **Status:** \`${specificContainer.status || 'Active'}\` | **Priority:** #${specificContainer.priority || 1}${
      specificContainer.dispatchedAt ? ` | **Dispatched On:** ${formatDateShort(specificContainer.dispatchedAt)}` : ''
    }\n`;
    answer += `- **Overall Packing Progress:** **${formatPouch(totalPacked)} / ${formatPouch(totalTarget)} pouches** (**${contextData.overallPct}%**)\n\n`;
    answer += `| Buyer | Product | Target Pouches | Packed | Remaining | Progress |\n`;
    answer += `| :--- | :--- | :---: | :---: | :---: | :---: |\n`;
    skuRows.forEach(r => {
      answer += `| ${r.buyerName} | **${r.productName}** | ${formatPouch(r.target)} | ${formatPouch(r.packed)} | ${formatPouch(r.remain)} | ${r.pct.toFixed(1)}% |\n`;
    });
    answer += `\n💡 *Manage container manifests in **[Export Data](/admin/Container-List)**.*`;
    return { intent: 'CONTAINERS', answer, contextData };
  }

  const wantsDispatchedHistory = qLower.includes('dispatched') || qLower.includes('history');
  const wantsDomestic = qLower.includes('domestic') && !qLower.includes('export');
  const wantsExport = qLower.includes('export') && !qLower.includes('domestic');

  const filterList = list =>
    list.filter(c => {
      if (wantsDomestic && c.type !== 'Domestic') return false;
      if (wantsExport && c.type === 'Domestic') return false;
      if (matchedBuyer) {
        return (c.list || []).some(it => String(it.buyerName || '').toLowerCase() === matchedBuyer.toLowerCase());
      }
      return true;
    });

  const filteredActive = filterList(activeContainers);
  const filteredDispatched = filterList(dispatchedContainers);

  const contextData = {
    activeCount: filteredActive.length,
    dispatchedCount: filteredDispatched.length,
    activeContainers: filteredActive.slice(0, 15).map(c => ({
      name: c.name,
      type: c.type || 'Export',
      priority: c.priority || 1,
      skuCount: c.list?.length || 0,
      totalPouches: (c.list || []).reduce((s, it) => s + (Number(it.pouch) || 0), 0)
    })),
    dispatchedContainers: filteredDispatched.slice(0, 15).map(c => ({
      name: c.name,
      type: c.type || 'Export',
      dispatchedAt: c.dispatchedAt,
      skuCount: c.list?.length || 0,
      totalPouches: (c.list || []).reduce((s, it) => s + (Number(it.pouch) || 0), 0)
    }))
  };

  let answer = `### 🚢 Export & Domestic Container Manifests\n\n`;
  answer += `- **Active Containers:** **${filteredActive.length}** | **Dispatched History:** **${filteredDispatched.length}**\n\n`;

  if (!wantsDispatchedHistory || filteredActive.length > 0) {
    answer += `#### 📦 Active Shipping Containers\n`;
    if (filteredActive.length === 0) {
      answer += `*No active containers currently open.*\n\n`;
    } else {
      answer += `| Priority | Container Name | Type | SKUs | Total Target Pouches |\n`;
      answer += `| :---: | :--- | :---: | :---: | :---: |\n`;
      filteredActive.slice(0, 15).forEach(c => {
        const totalP = (c.list || []).reduce((acc, it) => acc + (Number(it.pouch) || 0), 0);
        answer += `| **#${c.priority || 1}** | **${c.name}** | \`${c.type || 'Export'}\` | ${c.list?.length || 0} | **${formatPouch(totalP)}** |\n`;
      });
      answer += `\n`;
    }
  }

  if (wantsDispatchedHistory || filteredDispatched.length > 0) {
    answer += `#### ✅ Dispatched Container History (${filteredDispatched.length})\n`;
    if (filteredDispatched.length === 0) {
      answer += `*No containers marked dispatched yet.*\n`;
    } else {
      answer += `| Container Name | Type | Dispatched Date | SKUs | Target Pouches |\n`;
      answer += `| :--- | :---: | :--- | :---: | :---: |\n`;
      filteredDispatched.slice(0, 12).forEach(c => {
        const totalP = (c.list || []).reduce((acc, it) => acc + (Number(it.pouch) || 0), 0);
        answer += `| **${c.name}** | \`${c.type || 'Export'}\` | ${formatDateShort(c.dispatchedAt || c.createdAt)} | ${c.list?.length || 0} | **${formatPouch(totalP)}** |\n`;
      });
    }
  }

  answer += `\n💡 *Ask about a specific container by name for live SKU packing progress, or open **[Export Data](/admin/Container-List)**.*`;
  return { intent: 'CONTAINERS', answer, contextData };
}

// =========================================================================
// 4. GRN AUDIT TRAIL, ACTIVE GRN LOTS, VENDOR SPEND & PRICE TRENDS
// =========================================================================
async function handleGRNAndStockLedger(q, timeframe, prefs) {
  const qLower = q.toLowerCase();
  const materials = await RawMaterial.find({});
  const matchedRm = findBestRawMaterial(q, materials);

  // Detect explicit GRN number e.g. "GRN-101", "GRN 101", "grn #101"
  const grnMatch = q.match(/\bgrn(?:\s*(?:no\.?|number|#|-))?\s*([A-Z0-9][A-Z0-9/_-]{1,})\b/i);
  let targetGrn = grnMatch ? grnMatch[1] : null;
  if (
    targetGrn &&
    ['list', 'history', 'report', 'trail', 'stock', 'spend', 'today', 'last', 'recent', 'active', 'all', 'for', 'of', 'from', 'batches', 'lots'].includes(
      targetGrn.toLowerCase()
    )
  ) {
    targetGrn = null;
  }

  // Case A: Specific GRN Lookup
  if (targetGrn) {
    const grnRegex = new RegExp(targetGrn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [grnEntries, issuesUsingGrn] = await Promise.all([
      StockLedger.find({ transactionType: 'GRN', grnNumber: grnRegex }).sort({ createdAt: -1 }),
      MaterialIssue.find({
        $or: [
          { 'items.grnAllocations.grnNumber': grnRegex },
          { 'items.lotsUsed.grnNumber': grnRegex }
        ]
      }).sort({ issueDate: -1 })
    ]);

    const contextData = { targetGrn, grnEntries, issuesUsingGrnCount: issuesUsingGrn.length };
    let answer = `### 🧾 GRN Lookup: **\`${targetGrn}\`**\n\n`;
    if (grnEntries.length === 0) {
      answer += `No GRN records found matching **\`${targetGrn}\`**.\n\n💡 *View full GRN history in **[Goods Receipt (GRN)](/admin/Goods-Receipt)**.*`;
      return { intent: 'GRN_LEDGER', answer, contextData };
    }

    const totalAmt = grnEntries.reduce((s, g) => s + (Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0)), 0);
    answer += `Found **${grnEntries.length}** line item(s) — **Total Value:** **${formatINR(totalAmt)}**\n\n`;
    answer += `| GRN # | Date | Material | Received Qty | Remaining Stock | Rate | Total | Vendor | Expiry |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :--- |\n`;
    grnEntries.forEach(g => {
      const rem = g.remainingQuantity !== null && g.remainingQuantity !== undefined ? g.remainingQuantity : g.quantity;
      const amt = Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0);
      answer += `| \`${g.grnNumber}\` | ${formatDateShort(g.createdAt)} | **${g.materialName}** | ${formatNum(g.quantity, prefs.decimalPlaces)} ${g.unit} | **${formatNum(rem, prefs.decimalPlaces)} ${g.unit}** | ${formatINR(g.rate)} | ${formatINR(amt)} | ${g.vendor || '—'} | ${formatDateShort(g.expiryDate)} |\n`;
    });

    if (issuesUsingGrn.length > 0) {
      answer += `\n#### 🍲 Kitchen Issues That Consumed This GRN (${issuesUsingGrn.length}):\n`;
      issuesUsingGrn.slice(0, 8).forEach(iss => {
        answer += `- \`${iss.issueNumber}\` (${formatDateShort(iss.issueDate)}) — **${iss.productName}** (${iss.buyerName || 'General'}), ${formatNum(iss.batches, 2)} batches\n`;
      });
    }
    answer += `\n💡 *Manage GRNs in **[Goods Receipt (GRN)](/admin/Goods-Receipt)**.*`;
    return { intent: 'GRN_LEDGER', answer, contextData };
  }

  // Case B: Specific Raw Material GRN Lots + Price Trend
  if (matchedRm) {
    const grnLots = await StockLedger.find({
      rawMaterial: matchedRm._id,
      transactionType: 'GRN'
    }).sort({ createdAt: -1 }).limit(30);

    const activeLots = grnLots
      .filter(g => {
        const rem = g.remainingQuantity !== null && g.remainingQuantity !== undefined ? Number(g.remainingQuantity) : Number(g.quantity);
        return rem > 0;
      })
      .reverse(); // FIFO oldest first

    const rates = (matchedRm.priceHistory || []).map(p => Number(p.rate)).filter(r => r > 0);
    if (rates.length === 0) {
      grnLots.forEach(g => {
        if (Number(g.rate) > 0) rates.push(Number(g.rate));
      });
    }
    const minRate = rates.length ? Math.min(...rates) : 0;
    const maxRate = rates.length ? Math.max(...rates) : 0;
    const stockInfo = getRmStockKg(matchedRm);
    const totalVal = (Number(matchedRm.currentStock) || 0) * (Number(matchedRm.averagePurchaseRate || matchedRm.lastPurchaseRate) || 0);

    const contextData = {
      material: matchedRm.name,
      currentStock: matchedRm.currentStock,
      baseUnit: matchedRm.baseUnit,
      stockKg: stockInfo.stockKg,
      lastPurchaseRate: matchedRm.lastPurchaseRate,
      averagePurchaseRate: matchedRm.averagePurchaseRate,
      minRate,
      maxRate,
      stockValueINR: totalVal,
      activeLotsCount: activeLots.length,
      activeLots: activeLots.slice(0, 12),
      recentGrns: grnLots.slice(0, 12)
    };

    let answer = `### 📊 GRN Stock & Price Analytics: **${matchedRm.name}**\n\n`;
    answer += `- **Current Stock:** **${formatNum(matchedRm.currentStock, prefs.decimalPlaces)} ${matchedRm.baseUnit}**${
      stockInfo.isNonStd ? ` *(**${formatNum(stockInfo.stockKg, prefs.decimalPlaces)} kg** @ ${stockInfo.primaryVariantKg} kg/${matchedRm.baseUnit})*` : ''
    } | **Stock Value:** **${formatINR(totalVal)}**\n`;
    answer += `- **Latest Rate:** **${formatINR(matchedRm.lastPurchaseRate)}/${matchedRm.baseUnit}** | **Average Rate:** **${formatINR(matchedRm.averagePurchaseRate)}/${matchedRm.baseUnit}**${
      rates.length > 1 ? ` | **Min / Max:** ${formatINR(minRate)} – ${formatINR(maxRate)}` : ''
    }\n`;
    answer += `- **Preferred Supplier:** ${matchedRm.preferredSupplier || '—'} | **Storage:** \`${matchedRm.storageType || 'Ambient'}\`\n\n`;

    if (activeLots.length > 0) {
      answer += `#### 🟢 Active Non-Zero GRN Lots (FIFO Order — ${activeLots.length}):\n`;
      answer += `| GRN # | Date | Received | **Available Balance** | Rate | Vendor | Expiry |\n`;
      answer += `| :--- | :--- | :---: | :---: | :---: | :--- | :--- |\n`;
      activeLots.slice(0, 12).forEach(g => {
        const rem = g.remainingQuantity !== null && g.remainingQuantity !== undefined ? g.remainingQuantity : g.quantity;
        answer += `| \`${g.grnNumber || '—'}\` | ${formatDateShort(g.createdAt)} | ${formatNum(g.quantity, 2)} ${g.unit} | **${formatNum(rem, prefs.decimalPlaces)} ${g.unit}** | ${formatINR(g.rate)} | ${g.vendor || '—'} | ${formatDateShort(g.expiryDate)} |\n`;
      });
      answer += `\n`;
    } else {
      answer += `*No active non-zero GRN lots tracked for this material.*\n\n`;
    }

    if (grnLots.length > 0) {
      answer += `#### 📈 Recent Purchase / Rate History:\n`;
      answer += `| Date | GRN # | Qty | Rate | Total Amount | Vendor |\n`;
      answer += `| :--- | :--- | :---: | :---: | :---: | :--- |\n`;
      grnLots.slice(0, 8).forEach(g => {
        const amt = Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0);
        answer += `| ${formatDateShort(g.createdAt)} | \`${g.grnNumber || '—'}\` | ${formatNum(g.quantity, 2)} ${g.unit} | **${formatINR(g.rate)}** | ${formatINR(amt)} | ${g.vendor || '—'} |\n`;
      });
    }
    answer += `\n💡 *View full ledger in **[Goods Receipt (GRN)](/admin/Goods-Receipt)** or **[Live Stock Ledger](/admin/Raw-Materials)**.*`;
    return { intent: 'GRN_LEDGER', answer, contextData };
  }

  // Case C: Vendor / Purchase Spend / Recent GRNs over Timeframe
  const dateFilter = timeframe.hasExplicitTimeframe
    ? { createdAt: { $gte: timeframe.start, $lte: timeframe.end } }
    : {};

  const grnDocs = await StockLedger.find({
    transactionType: 'GRN',
    ...dateFilter
  }).sort({ createdAt: -1 }).limit(300);

  // Check if user mentioned a specific vendor name
  const vendorNames = [...new Set(grnDocs.map(g => String(g.vendor || '').trim()).filter(Boolean))];
  const matchedVendor = vendorNames.find(v => v.length >= 3 && qLower.includes(v.toLowerCase()));
  const scopedGrns = matchedVendor
    ? grnDocs.filter(g => String(g.vendor || '').trim().toLowerCase() === matchedVendor.toLowerCase())
    : grnDocs;

  let totalSpend = 0;
  const vendorMap = new Map();
  scopedGrns.forEach(g => {
    const amt = Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0);
    totalSpend += amt;
    const vName = String(g.vendor || 'Unspecified Vendor').trim();
    if (!vendorMap.has(vName)) vendorMap.set(vName, { vendor: vName, count: 0, spend: 0, qty: 0 });
    const vRow = vendorMap.get(vName);
    vRow.count += 1;
    vRow.spend += amt;
    vRow.qty += Number(g.quantity) || 0;
  });

  const vendorRows = [...vendorMap.values()].sort((a, b) => b.spend - a.spend);
  const wantsVendor = qLower.includes('vendor') || qLower.includes('supplier') || qLower.includes('spend') || Boolean(matchedVendor);

  const contextData = {
    timeframe: timeframe.hasExplicitTimeframe ? timeframe.label : 'All Recent GRNs',
    matchedVendor: matchedVendor || null,
    grnCount: scopedGrns.length,
    totalSpend,
    vendorSummary: vendorRows.slice(0, 15),
    recentGrns: scopedGrns.slice(0, 15)
  };

  let answer = `### 🧾 GRN Audit Trail & Purchase Spend${timeframe.hasExplicitTimeframe ? ` (${timeframe.label})` : ''}\n\n`;
  if (matchedVendor) answer += `**Filtered Vendor:** \`${matchedVendor}\`\n`;
  answer += `- **Total GRN Receipts:** **${scopedGrns.length}** | **Total Purchase Value:** **${formatINR(totalSpend)}**\n\n`;

  if (scopedGrns.length === 0) {
    answer += `No GRN receipts found for this period.\n\n💡 *Record new receipts in **[Goods Receipt (GRN)](/admin/Goods-Receipt)**.*`;
  } else {
    if (wantsVendor && vendorRows.length > 0) {
      answer += `#### 🏢 Vendor-Wise Purchase Summary:\n`;
      answer += `| Vendor | GRN Count | Total Qty | **Total Spend** |\n`;
      answer += `| :--- | :---: | :---: | :---: |\n`;
      vendorRows.slice(0, 12).forEach(v => {
        answer += `| **${v.vendor}** | ${v.count} | ${formatNum(v.qty, 2)} | **${formatINR(v.spend)}** |\n`;
      });
      answer += `\n`;
    }

    answer += `#### 📋 Recent GRN Receipts:\n`;
    answer += `| Date | GRN # | Material | Received | Remaining | Rate | Total | Vendor |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |\n`;
    scopedGrns.slice(0, 15).forEach(g => {
      const rem = g.remainingQuantity !== null && g.remainingQuantity !== undefined ? g.remainingQuantity : g.quantity;
      const amt = Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0);
      answer += `| ${formatDateShort(g.createdAt)} | \`${g.grnNumber || '—'}\` | **${g.materialName}** | ${formatNum(g.quantity, 2)} ${g.unit} | ${formatNum(rem, 2)} ${g.unit} | ${formatINR(g.rate)} | ${formatINR(amt)} | ${g.vendor || '—'} |\n`;
    });
    answer += `\n💡 *Ask **"Show GRN <number>"** or **"Latest rate of <material>"** for deep lot details.*`;
  }

  return { intent: 'GRN_LEDGER', answer, contextData };
}

// =========================================================================
// 5. EXPIRY / PERISHABLE / FEFO ALERTS
// =========================================================================
async function handleExpiryAndPerishables(q, prefs) {
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 86400000);
  const in30Days = new Date(now.getTime() + 30 * 86400000);

  const [materials, grnLots] = await Promise.all([
    RawMaterial.find({ currentStock: { $gt: 0 } }),
    StockLedger.find({
      transactionType: 'GRN',
      expiryDate: { $ne: null },
      $or: [{ remainingQuantity: { $gt: 0 } }, { remainingQuantity: null, quantity: { $gt: 0 } }]
    }).sort({ expiryDate: 1 })
  ]);

  const expired = [];
  const critical = [];
  const warning = [];
  const seenKeys = new Set();

  grnLots.forEach(lot => {
    const exp = new Date(lot.expiryDate);
    if (Number.isNaN(exp.getTime())) return;
    const rem = lot.remainingQuantity !== null && lot.remainingQuantity !== undefined ? Number(lot.remainingQuantity) : Number(lot.quantity);
    if (rem <= 0) return;

    const daysLeft = Math.ceil((exp.getTime() - now.getTime()) / 86400000);
    const entry = {
      materialName: lot.materialName,
      grnNumber: lot.grnNumber || '—',
      qty: `${formatNum(rem, prefs.decimalPlaces)} ${lot.unit || 'kg'}`,
      storageType: lot.storageType || 'Ambient',
      expiryDate: formatDateShort(exp),
      daysLeft
    };
    seenKeys.add(`${lot.materialName.toLowerCase()}|||${entry.expiryDate}`);
    if (exp < now) expired.push(entry);
    else if (exp <= in7Days) critical.push(entry);
    else if (exp <= in30Days) warning.push(entry);
  });

  materials.forEach(rm => {
    if (!rm.earliestExpiryDate) return;
    const exp = new Date(rm.earliestExpiryDate);
    if (Number.isNaN(exp.getTime())) return;
    const dStr = formatDateShort(exp);
    if (seenKeys.has(`${rm.name.toLowerCase()}|||${dStr}`)) return;
    const daysLeft = Math.ceil((exp.getTime() - now.getTime()) / 86400000);
    const entry = {
      materialName: rm.name,
      grnNumber: 'Master Ledger',
      qty: `${formatNum(rm.currentStock, prefs.decimalPlaces)} ${rm.baseUnit}`,
      storageType: rm.storageType || 'Ambient',
      expiryDate: dStr,
      daysLeft
    };
    if (exp < now) expired.push(entry);
    else if (exp <= in7Days) critical.push(entry);
    else if (exp <= in30Days) warning.push(entry);
  });

  const coldItems = materials.filter(m => m.storageType === 'Cold');

  const contextData = {
    expiredCount: expired.length,
    critical7dCount: critical.length,
    warning30dCount: warning.length,
    coldStorageItemsCount: coldItems.length,
    expired: expired.slice(0, 15),
    critical: critical.slice(0, 15),
    warning: warning.slice(0, 15)
  };

  let answer = `### ⏳ Perishable, Shelf-Life & FEFO Expiry Report\n\n`;
  answer += `- 🔴 **Expired:** **${expired.length}** | 🟠 **Critical (≤ 7 days):** **${critical.length}** | 🟡 **Expiring Soon (≤ 30 days):** **${warning.length}** | ❄️ **Cold Storage Active SKUs:** **${coldItems.length}**\n\n`;

  const allAlerts = [
    ...expired.map(x => ({ ...x, status: `🔴 Expired (${Math.abs(x.daysLeft)}d ago)` })),
    ...critical.map(x => ({ ...x, status: `🟠 ${x.daysLeft}d left` })),
    ...warning.map(x => ({ ...x, status: `🟡 ${x.daysLeft}d left` }))
  ];

  if (allAlerts.length === 0) {
    answer += `✅ No expired or near-expiry raw material batches (within 30 days) found in active stock!\n`;
  } else {
    answer += `| Material | GRN / Source | Remaining Qty | Storage | Expiry Date | Urgency |\n`;
    answer += `| :--- | :--- | :---: | :---: | :--- | :--- |\n`;
    allAlerts.slice(0, 22).forEach(a => {
      answer += `| **${a.materialName}** | \`${a.grnNumber}\` | ${a.qty} | ${a.storageType} | ${a.expiryDate} | **${a.status}** |\n`;
    });
  }

  answer += `\n💡 *Review perishable stock & FEFO rotation in **[Live Stock Ledger](/admin/Raw-Materials)**.*`;
  return { intent: 'EXPIRY_ALERTS', answer, contextData };
}

// =========================================================================
// 6. KITCHEN MATERIAL ISSUE HISTORY (ISS-MMDD01) & MATERIAL CONSUMPTION
// =========================================================================
async function handleMaterialIssueHistory(q, matchedProduct, matchedBuyer, timeframe, prefs) {
  const materials = await RawMaterial.find({});
  const matchedRm = findBestRawMaterial(q, materials);

  // Explicit issue number e.g. ISS-121801 or ISS 121801
  const issMatch = q.match(/\b(ISS[-\s]?\d{4,})\b/i);
  if (issMatch) {
    const rawNum = issMatch[1].replace(/\s+/g, '-').toUpperCase();
    const digits = rawNum.replace(/[^0-9]/g, '');
    const issueDoc = await MaterialIssue.findOne({
      $or: [
        { issueNumber: new RegExp(`^${rawNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        { issueNumber: new RegExp(digits, 'i') }
      ]
    });

    const contextData = { searched: rawNum, found: Boolean(issueDoc), issue: issueDoc };
    let answer = `### 📋 Kitchen Material Issue Slip: **\`${issueDoc?.issueNumber || rawNum}\`**\n\n`;
    if (!issueDoc) {
      answer += `Could not find kitchen issue slip **\`${rawNum}\`**.\n\n💡 *Check recorded issues in **[Slip Issue](/admin/Slip-Issue)**.*`;
      return { intent: 'MATERIAL_ISSUE_HISTORY', answer, contextData };
    }

    answer += `- **Product:** **${issueDoc.productName || '—'}** | **Buyer:** \`${issueDoc.buyerName || 'General'}\` | **Batches:** **${formatNum(issueDoc.batches, prefs.decimalPlaces)}**\n`;
    answer += `- **Issue Date:** ${formatDateShort(issueDoc.issueDate || issueDoc.createdAt)} | **Total Issued Weight:** **${formatNum(issueDoc.totalIssuedKg, 2)} kg** | **Status:** \`${issueDoc.status}\`\n\n`;
    answer += `| Ingredient | Required Qty | Actual Issued | Variance % | GRN Batch(es) Used |\n`;
    answer += `| :--- | :---: | :---: | :---: | :--- |\n`;
    (issueDoc.items || []).forEach(it => {
      const allocs = (it.grnAllocations?.length ? it.grnAllocations : it.lotsUsed || [])
        .map(a => `\`${a.grnNumber || a.lotNumber || 'Lot'}\`: ${formatNum(a.quantity, 2)}`)
        .join(', ');
      answer += `| **${it.materialName}** | ${formatNum(it.theoreticalGrossQty, prefs.decimalPlaces)} ${it.unit} | **${formatNum(it.actualIssuedQty, prefs.decimalPlaces)} ${it.unit}** | ${formatNum(it.variancePercent || 0, 2)}% | ${allocs || '—'} |\n`;
    });
    answer += `\n💡 *View or print slips in **[Slip Issue](/admin/Slip-Issue)**.*`;
    return { intent: 'MATERIAL_ISSUE_HISTORY', answer, contextData };
  }

  const dateFilter = timeframe.hasExplicitTimeframe
    ? { issueDate: { $gte: timeframe.start, $lte: timeframe.end } }
    : {};

  const issues = await MaterialIssue.find(dateFilter).sort({ issueDate: -1, createdAt: -1 }).limit(250);

  const filteredIssues = issues.filter(iss => {
    if (matchedBuyer && String(iss.buyerName || '').toLowerCase() !== matchedBuyer.toLowerCase()) return false;
    if (matchedProduct && String(iss.productName || '').toLowerCase() !== matchedProduct.name.toLowerCase()) return false;
    if (matchedRm) {
      return (iss.items || []).some(it => String(it.materialName || '').toLowerCase() === matchedRm.name.toLowerCase());
    }
    return true;
  });

  // Aggregate raw material consumption across filtered issues
  const matConsumption = new Map();
  let totalBatches = 0;
  let totalIssuedKg = 0;
  filteredIssues.forEach(iss => {
    totalBatches += Number(iss.batches) || 0;
    totalIssuedKg += Number(iss.totalIssuedKg) || 0;
    (iss.items || []).forEach(it => {
      if (matchedRm && String(it.materialName || '').toLowerCase() !== matchedRm.name.toLowerCase()) return;
      const key = String(it.materialName || '').trim();
      if (!matConsumption.has(key)) {
        matConsumption.set(key, { materialName: key, unit: it.unit || 'kg', actual: 0, required: 0, issueCount: 0 });
      }
      const row = matConsumption.get(key);
      row.actual += Number(it.actualIssuedQty) || 0;
      row.required += Number(it.theoreticalGrossQty) || 0;
      row.issueCount += 1;
    });
  });

  const consumptionRows = [...matConsumption.values()].sort((a, b) => b.actual - a.actual);

  const contextData = {
    timeframe: timeframe.hasExplicitTimeframe ? timeframe.label : 'All Recent Issues',
    matchedRm: matchedRm?.name || null,
    matchedProduct: matchedProduct?.name || null,
    matchedBuyer: matchedBuyer || null,
    issueCount: filteredIssues.length,
    totalBatches,
    totalIssuedKg,
    consumptionRows: consumptionRows.slice(0, 20),
    recentIssues: filteredIssues.slice(0, 15).map(i => ({
      issueNumber: i.issueNumber,
      date: formatDateShort(i.issueDate || i.createdAt),
      buyer: i.buyerName,
      product: i.productName,
      batches: i.batches,
      totalIssuedKg: i.totalIssuedKg
    }))
  };

  let answer = `### 🍲 Kitchen Material Issue History & Consumption${timeframe.hasExplicitTimeframe ? ` (${timeframe.label})` : ''}\n\n`;
  if (matchedRm) {
    const rmStat = consumptionRows[0];
    answer += `**Ingredient:** \`${matchedRm.name}\` — Issued **${rmStat ? formatNum(rmStat.actual, prefs.decimalPlaces) : '0'} ${rmStat?.unit || matchedRm.baseUnit}** across **${filteredIssues.length}** kitchen issue(s) *(Theoretical Required: ${rmStat ? formatNum(rmStat.required, prefs.decimalPlaces) : '0'} ${rmStat?.unit || matchedRm.baseUnit})*.\n\n`;
  } else {
    answer += `- **Total Issue Slips:** **${filteredIssues.length}** | **Total Batches:** **${formatNum(totalBatches, 2)}** | **Total Weight Issued:** **${formatNum(totalIssuedKg, 2)} kg**\n\n`;
  }

  if (filteredIssues.length === 0) {
    answer += `No kitchen material issues recorded for this filter.\n\n💡 *Issue raw materials to kitchen in **[Slip Issue](/admin/Slip-Issue)**.*`;
  } else {
    if (!matchedRm && consumptionRows.length > 0) {
      answer += `#### 📦 Top Consumed Raw Materials:\n`;
      answer += `| Material | Issues | Required Qty | **Actual Issued** |\n`;
      answer += `| :--- | :---: | :---: | :---: |\n`;
      consumptionRows.slice(0, 10).forEach(c => {
        answer += `| **${c.materialName}** | ${c.issueCount} | ${formatNum(c.required, 2)} ${c.unit} | **${formatNum(c.actual, 2)} ${c.unit}** |\n`;
      });
      answer += `\n`;
    }

    answer += `#### 🧾 Recent Kitchen Issue Slips:\n`;
    answer += `| Issue # | Date | Buyer | Product | Batches | Total Issued (kg) |\n`;
    answer += `| :--- | :--- | :--- | :--- | :---: | :---: |\n`;
    filteredIssues.slice(0, 12).forEach(iss => {
      answer += `| **\`${iss.issueNumber}\`** | ${formatDateShort(iss.issueDate || iss.createdAt)} | ${iss.buyerName || 'General'} | **${iss.productName}** | ${formatNum(iss.batches, 2)} | **${formatNum(iss.totalIssuedKg, 2)} kg** |\n`;
    });
    answer += `\n💡 *Ask **"Show ${filteredIssues[0].issueNumber}"** to inspect per-ingredient GRN allocations, or open **[Slip Issue](/admin/Slip-Issue)**.*`;
  }

  return { intent: 'MATERIAL_ISSUE_HISTORY', answer, contextData };
}

// =========================================================================
// 7. KITCHEN VARIANCE TRACKER & WASTAGE ANALYTICS
// =========================================================================
async function handleKitchenVariance(q, matchedProduct, matchedBuyer, timeframe, prefs) {
  const dateFilter = timeframe.hasExplicitTimeframe
    ? { date: { $gte: timeframe.start, $lte: timeframe.end } }
    : {};

  const records = await KitchenVariance.find(dateFilter).sort({ date: -1, createdAt: -1 }).limit(300);

  const filtered = records.filter(v => {
    if (matchedBuyer && String(v.buyerName || '').toLowerCase() !== matchedBuyer.toLowerCase()) return false;
    if (matchedProduct && String(v.productName || '').toLowerCase() !== matchedProduct.name.toLowerCase()) return false;
    return true;
  });

  const prodStats = new Map();
  let totalIssued = 0;
  let totalFilledWt = 0;
  let totalWastage = 0;
  let totalPouches = 0;
  let sumAbsVar = 0;

  filtered.forEach(v => {
    const issKg = Number(v.totalIssuedKg) || 0;
    const fillWt = Number(v.filledWeightKg) || 0;
    const wst = Number(v.wastageKg) || 0;
    const pct = Number(v.variancePercent) || 0;
    totalIssued += issKg;
    totalFilledWt += fillWt;
    totalWastage += wst;
    totalPouches += Number(v.pouchesFilled) || 0;
    sumAbsVar += Math.abs(pct);

    const pKey = `${v.buyerName || 'General'} — ${v.productName || 'Unknown'}`;
    if (!prodStats.has(pKey)) {
      prodStats.set(pKey, { product: v.productName, buyer: v.buyerName || 'General', count: 0, issuedKg: 0, wastageKg: 0, sumVar: 0 });
    }
    const ps = prodStats.get(pKey);
    ps.count += 1;
    ps.issuedKg += issKg;
    ps.wastageKg += wst;
    ps.sumVar += pct;
  });

  const prodSummary = [...prodStats.values()]
    .map(p => ({ ...p, avgVariancePct: p.count ? p.sumVar / p.count : 0 }))
    .sort((a, b) => Math.abs(b.avgVariancePct) - Math.abs(a.avgVariancePct));

  const avgAbsVariance = filtered.length ? sumAbsVar / filtered.length : 0;

  const contextData = {
    timeframe: timeframe.hasExplicitTimeframe ? timeframe.label : 'All Recorded Entries',
    count: filtered.length,
    totalIssuedKg: totalIssued,
    totalFilledWeightKg: totalFilledWt,
    totalWastageKg: totalWastage,
    totalPouchesFilled: totalPouches,
    avgAbsVariancePct: parseFloat(avgAbsVariance.toFixed(2)),
    prodSummary: prodSummary.slice(0, 15),
    recent: filtered.slice(0, 15)
  };

  let answer = `### ⚖️ Kitchen Variance Tracker Analytics${timeframe.hasExplicitTimeframe ? ` (${timeframe.label})` : ''}\n\n`;
  if (filtered.length === 0) {
    answer += `No kitchen variance entries found for this filter.\n\n💡 *Log or sync batch variances in **[Kitchen Variance Tracker](/admin/Kitchen-Variance)**.*`;
    return { intent: 'KITCHEN_VARIANCE', answer, contextData };
  }

  answer += `- **Entries Logged:** **${filtered.length}** | **Total Issued:** **${formatNum(totalIssued, 2)} kg** | **Filled Wt:** **${formatNum(totalFilledWt, 2)} kg** | **Total Wastage:** **${formatNum(totalWastage, 2)} kg**\n`;
  answer += `- **Avg |Variance|:** **${formatNum(avgAbsVariance, 2)}%** *(Tolerance: ±${prefs.varianceThreshold}%)* | **Total Pouches Filled:** **${formatPouch(totalPouches)}**\n\n`;

  if (prodSummary.length > 1) {
    answer += `#### 📊 Product-Wise Variance Summary:\n`;
    answer += `| Buyer | Product | Batches | Issued (kg) | Wastage (kg) | Avg Variance % |\n`;
    answer += `| :--- | :--- | :---: | :---: | :---: | :---: |\n`;
    prodSummary.slice(0, 10).forEach(p => {
      const flag = Math.abs(p.avgVariancePct) > prefs.varianceThreshold ? '🔴' : '🟢';
      answer += `| ${p.buyer} | **${p.product}** | ${p.count} | ${formatNum(p.issuedKg, 2)} | ${formatNum(p.wastageKg, 2)} | ${flag} **${formatNum(p.avgVariancePct, 2)}%** |\n`;
    });
    answer += `\n`;
  }

  answer += `#### 🧾 Recent Variance Entries:\n`;
  answer += `| Date | Issue # | Batch | Product | Issued (kg) | Filled Pouches | Wastage (kg) | Variance % |\n`;
  answer += `| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: |\n`;
  filtered.slice(0, 12).forEach(v => {
    const flag = Math.abs(Number(v.variancePercent) || 0) > prefs.varianceThreshold ? '🔴' : '🟢';
    answer += `| ${formatDateShort(v.date)} | \`${v.issueNumber || '—'}\` | \`${v.batchCode || '—'}\` | **${v.productName}** | ${formatNum(v.totalIssuedKg, 2)} | ${formatPouch(v.pouchesFilled)} | ${formatNum(v.wastageKg, 2)} | ${flag} **${formatNum(v.variancePercent, 2)}%** |\n`;
  });
  answer += `\n💡 *Re-sync batch filling data anytime in **[Kitchen Variance Tracker](/admin/Kitchen-Variance)**.*`;

  return { intent: 'KITCHEN_VARIANCE', answer, contextData };
}

// =========================================================================
// 8. MONTHLY DYNAMIC PACK-SIZE REPORT
// =========================================================================
async function handleMonthlyPackSizeReport(q, activeYear, timeframe, prefs) {
  const targetMonthIdx =
    typeof timeframe.monthIndex === 'number' ? timeframe.monthIndex : new Date().getMonth();
  const targetYear = timeframe.start ? timeframe.start.getUTCFullYear() : Number(activeYear) || 2026;
  const days = getDaysInMonth(targetYear, targetMonthIdx + 1);
  const start = new Date(Date.UTC(targetYear, targetMonthIdx, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(targetYear, targetMonthIdx, days, 23, 59, 59, 999));

  const docs = await Data.find({ createdAt: { $gte: start, $lte: end } });

  const sizeMap = new Map();
  let totalKitchenYield = 0;
  let totalWorkers = 0;
  const workerKeysSeen = new Set();

  const ensureSize = ps => {
    const key = String(ps);
    if (!sizeMap.has(key)) {
      sizeMap.set(key, {
        packSizeKg: ps,
        pouchFilled: 0,
        totalKg: 0,
        pouchPacked: 0,
        wasteFilling: 0,
        wasteDispatch: 0,
        wastageKg: 0,
        boxes: 0
      });
    }
    return sizeMap.get(key);
  };

  docs.forEach(doc => {
    const sec = doc.sectionMain;
    const wKey = `${doc._id}`;
    (doc.dataList || []).forEach(it => {
      if (!workerKeysSeen.has(`${wKey}|||${it.section}`) && Number(it.workersQuantity) > 0) {
        totalWorkers += Number(it.workersQuantity) || 0;
        workerKeysSeen.add(`${wKey}|||${it.section}`);
      }
      if (sec === 'Kitchen') {
        totalKitchenYield += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
        return;
      }
      const ps = parsePackSizeKg(it.packSize);
      if (ps <= 0) return;
      const row = ensureSize(ps);
      if (sec === 'Filling') {
        const qty = Number(it.pouchQuantity) || 0;
        row.pouchFilled += qty;
        row.totalKg += qty * ps;
        row.wasteFilling += Number(it.empty) || 0;
        row.wastageKg += Number(it.filled) || 0;
      } else if (sec === 'Dispatch') {
        row.pouchPacked += Number(it.pouchPacked) || 0;
        row.wasteDispatch += (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0) + (Number(it.pouchLoss) || 0);
        row.boxes += Number(it.box) || 0;
      }
    });
  });

  const rows = [...sizeMap.values()].sort((a, b) => a.packSizeKg - b.packSizeKg);
  const grand = rows.reduce(
    (acc, r) => {
      acc.pouchFilled += r.pouchFilled;
      acc.totalKg += r.totalKg;
      acc.pouchPacked += r.pouchPacked;
      acc.wasteFilling += r.wasteFilling;
      acc.wasteDispatch += r.wasteDispatch;
      acc.wastageKg += r.wastageKg;
      acc.boxes += r.boxes;
      return acc;
    },
    { pouchFilled: 0, totalKg: 0, pouchPacked: 0, wasteFilling: 0, wasteDispatch: 0, wastageKg: 0, boxes: 0 }
  );

  const monthLabel = `${MONTH_NAMES[targetMonthIdx]} ${targetYear}`;
  const contextData = { monthLabel, totalKitchenYield, totalWorkers, grand, packSizeBreakdown: rows };

  let answer = `### 📅 Monthly Pack-Size Performance Report — **${monthLabel}**\n\n`;
  if (rows.length === 0 && totalKitchenYield === 0) {
    answer += `No shift logs recorded for **${monthLabel}**.\n\n💡 *Open **[Monthly Report](/admin/Monthly-Data)** to browse other months.*`;
    return { intent: 'MONTHLY_REPORT', answer, contextData };
  }

  answer += `- **Kitchen Total Cooked Yield:** **${formatNum(totalKitchenYield, 2)} kg** | **Active Pack Sizes:** **${rows.length}** | **Total Man-Shifts:** **${totalWorkers.toLocaleString()}**\n\n`;
  answer += `| Pack Size | Pouches Filled | Total Weight (kg) | Pouches Packed | Waste Filling | Waste Dispatch | Wastage (kg) | Boxes |\n`;
  answer += `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |\n`;
  rows.forEach(r => {
    const label = r.packSizeKg < 1 ? `${Math.round(r.packSizeKg * 1000)}g (${r.packSizeKg}kg)` : `${r.packSizeKg} kg`;
    answer += `| **${label}** | **${formatPouch(r.pouchFilled)}** | ${formatNum(r.totalKg, 2)} | ${formatPouch(r.pouchPacked)} | ${formatPouch(r.wasteFilling)} | ${formatPouch(r.wasteDispatch)} | ${formatNum(r.wastageKg, 2)} | ${formatPouch(r.boxes)} |\n`;
  });
  answer += `| **TOTAL** | **${formatPouch(grand.pouchFilled)}** | **${formatNum(grand.totalKg, 2)}** | **${formatPouch(grand.pouchPacked)}** | **${formatPouch(grand.wasteFilling)}** | **${formatPouch(grand.wasteDispatch)}** | **${formatNum(grand.wastageKg, 2)}** | **${formatPouch(grand.boxes)}** |\n`;
  answer += `\n💡 *View interactive charts & full monthly breakdown in **[Monthly Report](/admin/Monthly-Data)**.*`;

  return { intent: 'MONTHLY_REPORT', answer, contextData };
}

// =========================================================================
// 9. DAY VS NIGHT SHIFT COMPARISON
// =========================================================================
async function handleDayVsNight(q, matchedProduct, matchedBuyer, timeframe, prefs) {
  const docs = await Data.find({
    createdAt: { $gte: timeframe.start, $lte: timeframe.end }
  });

  const initBucket = () => ({
    kitchenBatches: 0,
    kitchenKg: 0,
    filledPouches: 0,
    emptyWaste: 0,
    filledWastageKg: 0,
    packedPouches: 0,
    boxes: 0,
    leakedXray: 0,
    workers: 0,
    shiftsLogged: 0
  });

  const stats = { Day: initBucket(), Night: initBucket() };

  docs.forEach(doc => {
    const shift = String(doc.dayTime || 'Day').toLowerCase().includes('night') ? 'Night' : 'Day';
    const b = stats[shift];
    b.shiftsLogged += 1;
    const workerItem = (doc.dataList || []).find(it => Number(it.workersQuantity) > 0);
    if (workerItem) b.workers += Number(workerItem.workersQuantity) || 0;

    (doc.dataList || []).forEach(it => {
      if (matchedBuyer && String(it.buyerName || '').toLowerCase() !== matchedBuyer.toLowerCase()) return;
      if (matchedProduct && String(it.productName || '').toLowerCase() !== matchedProduct.name.toLowerCase()) return;

      if (doc.sectionMain === 'Kitchen') {
        b.kitchenBatches += Number(it.batchQuantity) || 0;
        b.kitchenKg += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
      } else if (doc.sectionMain === 'Filling') {
        b.filledPouches += Number(it.pouchQuantity) || 0;
        b.emptyWaste += Number(it.empty) || 0;
        b.filledWastageKg += Number(it.filled) || 0;
      } else if (doc.sectionMain === 'Dispatch') {
        b.packedPouches += Number(it.pouchPacked) || 0;
        b.boxes += Number(it.box) || 0;
        b.leakedXray += (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0);
      }
    });
  });

  const dayEff = stats.Day.workers > 0 ? stats.Day.filledPouches / stats.Day.workers : 0;
  const nightEff = stats.Night.workers > 0 ? stats.Night.filledPouches / stats.Night.workers : 0;
  const contextData = { timeframe: timeframe.label, matchedBuyer, matchedProduct: matchedProduct?.name, Day: stats.Day, Night: stats.Night, dayEff, nightEff };

  let answer = `### ☀️ Day vs 🌙 Night Shift Comparison (${timeframe.label})\n\n`;
  if (matchedProduct) answer += `**Product:** \`${matchedProduct.name}\`\n\n`;
  else if (matchedBuyer) answer += `**Buyer:** \`${matchedBuyer}\`\n\n`;

  answer += `| Metric | ☀️ Day Shift | 🌙 Night Shift | Combined Total |\n`;
  answer += `| :--- | :---: | :---: | :---: |\n`;
  answer += `| **Kitchen Batches** | ${formatNum(stats.Day.kitchenBatches, prefs.decimalPlaces)} | ${formatNum(stats.Night.kitchenBatches, prefs.decimalPlaces)} | **${formatNum(stats.Day.kitchenBatches + stats.Night.kitchenBatches, prefs.decimalPlaces)}** |\n`;
  answer += `| **Cooked Yield (kg)** | ${formatNum(stats.Day.kitchenKg, 2)} kg | ${formatNum(stats.Night.kitchenKg, 2)} kg | **${formatNum(stats.Day.kitchenKg + stats.Night.kitchenKg, 2)} kg** |\n`;
  answer += `| **Pouches Filled** | **${formatPouch(stats.Day.filledPouches)}** | **${formatPouch(stats.Night.filledPouches)}** | **${formatPouch(stats.Day.filledPouches + stats.Night.filledPouches)}** |\n`;
  answer += `| **Pouches Packed** | ${formatPouch(stats.Day.packedPouches)} | ${formatPouch(stats.Night.packedPouches)} | **${formatPouch(stats.Day.packedPouches + stats.Night.packedPouches)}** |\n`;
  answer += `| **Boxes Packed** | ${formatPouch(stats.Day.boxes)} | ${formatPouch(stats.Night.boxes)} | **${formatPouch(stats.Day.boxes + stats.Night.boxes)}** |\n`;
  answer += `| **Empty Waste / Leaked+X-Ray** | ${formatPouch(stats.Day.emptyWaste)} / ${formatPouch(stats.Day.leakedXray)} | ${formatPouch(stats.Night.emptyWaste)} / ${formatPouch(stats.Night.leakedXray)} | ${formatPouch(stats.Day.emptyWaste + stats.Night.emptyWaste)} / ${formatPouch(stats.Day.leakedXray + stats.Night.leakedXray)} |\n`;
  answer += `| **Total Workers (Man-Shifts)** | ${stats.Day.workers.toLocaleString()} | ${stats.Night.workers.toLocaleString()} | **${(stats.Day.workers + stats.Night.workers).toLocaleString()}** |\n`;
  answer += `| **Output / Worker (Pouches)** | **${formatNum(dayEff, 1)}** | **${formatNum(nightEff, 1)}** | — |\n`;
  answer += `\n💡 *Inspect shift-level analytics in **[Day Vs Night](/admin/Day-Night)**.*`;

  return { intent: 'DAY_VS_NIGHT', answer, contextData };
}

// =========================================================================
// 10. PRODUCTION GOALS VS ACTUAL ACHIEVEMENT
// =========================================================================
async function handleProductionGoals(q, matchedProduct, matchedBuyer, timeframe) {
  const dateFilter = timeframe.hasExplicitTimeframe
    ? { lDate: { $gte: timeframe.start, $lte: timeframe.end } }
    : { lDate: { $gte: timeframe.start, $lte: new Date(Date.now() + 7 * 86400000) } };

  const [goals, fillingDocs] = await Promise.all([
    Goal.find(dateFilter).sort({ lDate: -1 }).limit(100),
    Data.find({ sectionMain: 'Filling', createdAt: { $gte: timeframe.start, $lte: timeframe.end } })
  ]);

  const actualByProd = new Map();
  fillingDocs.forEach(doc => {
    (doc.dataList || []).forEach(it => {
      const key = `${String(it.buyerName || '').trim().toLowerCase()}|||${String(it.productName || '').trim().toLowerCase()}`;
      actualByProd.set(key, (actualByProd.get(key) || 0) + (Number(it.pouchQuantity) || 0));
    });
  });

  const filtered = goals.filter(g => {
    if (matchedBuyer && String(g.buyer || '').toLowerCase() !== matchedBuyer.toLowerCase()) return false;
    if (matchedProduct && String(g.productName || '').toLowerCase() !== matchedProduct.name.toLowerCase()) return false;
    return true;
  });

  let totalTarget = 0;
  let totalAchieved = 0;
  const rows = filtered.map(g => {
    const key = `${String(g.buyer || '').trim().toLowerCase()}|||${String(g.productName || '').trim().toLowerCase()}`;
    const target = Number(g.pouchQuantity) || 0;
    const achieved = actualByProd.get(key) || 0;
    const pct = target > 0 ? (achieved / target) * 100 : 0;
    totalTarget += target;
    totalAchieved += achieved;
    return {
      date: formatDateShort(g.lDate),
      buyer: g.buyer,
      product: g.productName,
      target,
      achieved,
      shortfall: Math.max(0, target - achieved),
      pct
    };
  });

  const contextData = { timeframe: timeframe.label, count: rows.length, totalTarget, totalAchieved, rows: rows.slice(0, 20) };

  let answer = `### 🎯 Production Goals vs Actual Output (${timeframe.label})\n\n`;
  if (rows.length === 0) {
    answer += `No production goals found for **${timeframe.label}**.\n\n💡 *Set daily targets in **[Production Goals](/admin/Production-Goal)**.*`;
  } else {
    const overallPct = totalTarget > 0 ? ((totalAchieved / totalTarget) * 100).toFixed(1) : '0.0';
    answer += `- **Goals Tracked:** **${rows.length}** | **Total Target:** **${formatPouch(totalTarget)} pouches** | **Achieved (Filled):** **${formatPouch(totalAchieved)}** (**${overallPct}%**)\n\n`;
    answer += `| Date | Buyer | Product | Target Pouches | Filled (Period) | Achievement |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: |\n`;
    rows.slice(0, 18).forEach(r => {
      const badge = r.pct >= 100 ? '🟢' : r.pct >= 70 ? '🟡' : '🔴';
      answer += `| ${r.date} | ${r.buyer} | **${r.product}** | ${formatPouch(r.target)} | ${formatPouch(r.achieved)} | ${badge} **${r.pct.toFixed(1)}%** |\n`;
    });
    answer += `\n💡 *Manage daily targets in **[Production Goals](/admin/Production-Goal)**.*`;
  }

  return { intent: 'PRODUCTION_GOALS', answer, contextData };
}

// =========================================================================
// 11. INCOMING MATERIAL ORDERS & SUPPLIER PURCHASE ORDERS
// =========================================================================
async function handleIncomingOrdersAndPOs(q, prefs) {
  const [materialOrders, purchaseOrders] = await Promise.all([
    MaterialOrder.find({}).sort({ createdAt: -1 }).limit(100),
    PurchaseOrder.find({}).sort({ orderDate: -1 }).limit(50)
  ]);

  const activeMatOrders = materialOrders.filter(m => m.status !== 'RECEIVED' && m.status !== 'CANCELLED');
  const openPOs = purchaseOrders.filter(p => p.status !== 'RECEIVED' && p.status !== 'CANCELLED');

  const contextData = {
    totalMaterialOrders: materialOrders.length,
    activeMaterialOrdersCount: activeMatOrders.length,
    totalPurchaseOrders: purchaseOrders.length,
    openPurchaseOrdersCount: openPOs.length,
    materialOrders: materialOrders.slice(0, 20),
    purchaseOrders: purchaseOrders.slice(0, 15)
  };

  let answer = `### 🛒 Incoming Material Orders & Supplier Purchase Orders\n\n`;
  answer += `- **Active / In-Transit Material Order Batches:** **${activeMatOrders.length}** *(Total: ${materialOrders.length})*\n`;
  answer += `- **Open Supplier Purchase Orders:** **${openPOs.length}** *(Total: ${purchaseOrders.length})*\n\n`;

  if (materialOrders.length > 0) {
    answer += `#### 📦 Incoming Material Order Batches (MRP):\n`;
    answer += `| Material | Ordered Qty | Unit | Supplier | Expected Delivery | Status |\n`;
    answer += `| :--- | :---: | :---: | :--- | :--- | :---: |\n`;
    materialOrders.slice(0, 15).forEach(m => {
      answer += `| **${m.materialName}** | **${formatNum(m.orderedQty || m.quantity || 0, prefs.decimalPlaces)}** | ${m.unit || 'kg'} | ${m.supplier || m.vendor || '—'} | ${formatDateShort(m.expectedDeliveryDate || m.orderDate || m.createdAt)} | \`${m.status || 'ORDERED'}\` |\n`;
    });
    answer += `\n`;
  }

  if (purchaseOrders.length > 0) {
    answer += `#### 🧾 Supplier Purchase Orders:\n`;
    answer += `| PO # | Date | Supplier | Items | Est. Total | Status |\n`;
    answer += `| :--- | :--- | :--- | :---: | :---: | :---: |\n`;
    purchaseOrders.slice(0, 10).forEach(po => {
      const estTotal = (po.items || []).reduce((s, it) => s + (Number(it.orderQty) || 0) * (Number(it.estimatedRate || it.actualRate) || 0), 0);
      answer += `| **\`${po.poNumber}\`** | ${formatDateShort(po.orderDate)} | ${po.supplier || '—'} | ${po.items?.length || 0} | ${formatINR(estTotal)} | \`${po.status}\` |\n`;
    });
  }

  if (materialOrders.length === 0 && purchaseOrders.length === 0) {
    answer += `*No incoming material orders or supplier purchase orders recorded yet.*\n`;
  }
  answer += `\n💡 *Manage incoming material orders in **[Purchase Planner (MRP)](/admin/Purchase-Planner)**.*`;

  return { intent: 'INCOMING_ORDERS', answer, contextData };
}

// =========================================================================
// 12. FULL RECIPE BOM + BY-POUCHES SCALING + RAW MATERIAL COSTING
// =========================================================================
async function handleRecipeBomAndCosting(q, matchedProduct, matchedBuyer, prefs) {
  const [recipes, materials] = await Promise.all([Recipe.find({}), RawMaterial.find({})]);
  const rmById = new Map(materials.map(m => [String(m._id), m]));
  const rmByName = new Map(materials.map(m => [String(m.name || '').trim().toLowerCase(), m]));

  const lookupRm = ing =>
    (ing.rawMaterial ? rmById.get(String(ing.rawMaterial)) : null) ||
    rmByName.get(String(ing.materialName || '').trim().toLowerCase()) ||
    null;

  const computeRecipeMetrics = recipe => {
    const cookedKg = Number(recipe.batchCookedWeightKg) || 0;
    const packSizes = Array.isArray(recipe.packSizes) && recipe.packSizes.length > 0 ? recipe.packSizes.map(parsePackSizeKg).filter(Boolean) : [0.25];
    const defaultPsKg = packSizes[0] || 0.25;
    const nominalPouches = Number(recipe.nominalBatchYieldPouches) || (cookedKg > 0 && defaultPsKg > 0 ? Math.round(cookedKg / defaultPsKg) : 250);

    let totalEdible = 0;
    let totalGross = 0;
    let totalRmCost = 0;

    const enrichedIngredients = (recipe.ingredients || []).map((ing, idx) => {
      const rm = lookupRm(ing);
      const edible = Number(ing.edibleQuantity) || 0;
      const lf = Number(ing.lossFactor) || 1;
      const gross = parseFloat((edible * lf).toFixed(4));
      const ratePerBase = Number(rm?.averagePurchaseRate || rm?.lastPurchaseRate) || 0;
      const stockInfo = rm ? getRmStockKg(rm) : { stockKg: 0, isNonStd: false, primaryVariantKg: 1, variants: [] };
      const ratePerKg = stockInfo.isNonStd && stockInfo.primaryVariantKg > 0 ? ratePerBase / stockInfo.primaryVariantKg : ratePerBase;
      const lineCost = parseFloat((gross * ratePerKg).toFixed(2));

      totalEdible += edible;
      totalGross += gross;
      totalRmCost += lineCost;

      return {
        index: idx + 1,
        materialName: ing.materialName,
        edibleKg: edible,
        lossFactor: lf,
        grossKg: gross,
        unit: ing.unit || 'kg',
        ratePerKg,
        lineCost,
        availStockKg: stockInfo.stockKg,
        stockUnit: rm?.baseUnit || 'kg',
        availUnits: Number(rm?.currentStock) || 0,
        isNonStd: stockInfo.isNonStd,
        primaryVariantKg: stockInfo.primaryVariantKg
      };
    });

    const effectiveYieldKg = cookedKg > 0 ? cookedKg : parseFloat(totalEdible.toFixed(4));
    const costPerKg = effectiveYieldKg > 0 ? totalRmCost / effectiveYieldKg : 0;
    const costPerPouch = nominalPouches > 0 ? totalRmCost / nominalPouches : 0;

    return {
      recipe,
      cookedKg: effectiveYieldKg,
      packSizes,
      defaultPsKg,
      nominalPouches,
      totalEdible: parseFloat(totalEdible.toFixed(4)),
      totalGross: parseFloat(totalGross.toFixed(4)),
      totalRmCost: parseFloat(totalRmCost.toFixed(2)),
      costPerKg: parseFloat(costPerKg.toFixed(2)),
      costPerPouch: parseFloat(costPerPouch.toFixed(2)),
      enrichedIngredients
    };
  };

  const targetRecipe = findBestRecipe(q, recipes, matchedProduct);

  // Check if user requested scaling BY POUCHES (e.g. "for 5000 pouches" or "2000 pouches of 250g")
  const pouchQtyMatch = q.match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:pouches|pouch|pcs|packs)\b/i);
  const explicitPackSizeMatch = q.match(/(\d+(?:\.\d+)?)\s*(g|gm|gms|kg)\b/i);

  if (targetRecipe) {
    const m = computeRecipeMetrics(targetRecipe);
    let scaleBatches = 1;
    let modeLabel = '1 Standard Batch (Base BOM)';
    let targetPouches = m.nominalPouches;
    let usedPackSizeKg = m.defaultPsKg;

    if (pouchQtyMatch) {
      targetPouches = parseFloat(pouchQtyMatch[1].replace(/,/g, ''));
      if (explicitPackSizeMatch) {
        const psVal = parsePackSizeKg(`${explicitPackSizeMatch[1]}${explicitPackSizeMatch[2]}`);
        if (psVal > 0 && psVal <= 5) usedPackSizeKg = psVal;
      }
      const targetYieldKg = targetPouches * usedPackSizeKg;
      scaleBatches = m.cookedKg > 0 ? parseFloat((targetYieldKg / m.cookedKg).toFixed(4)) : parseFloat((targetPouches / m.nominalPouches).toFixed(4));
      modeLabel = `BY POUCHES (${formatPouch(targetPouches)} pouches × ${usedPackSizeKg} kg = ${formatNum(targetYieldKg, 2)} kg → ${formatNum(scaleBatches, prefs.decimalPlaces)} batches)`;
    }

    const scaledRows = m.enrichedIngredients.map(ing => {
      const scaledEdible = parseFloat((ing.edibleKg * scaleBatches).toFixed(4));
      const scaledGross = parseFloat((ing.grossKg * scaleBatches).toFixed(4));
      const scaledCost = parseFloat((ing.lineCost * scaleBatches).toFixed(2));
      const deficit = Math.max(0, parseFloat((scaledGross - ing.availStockKg).toFixed(4)));
      return { ...ing, scaledEdible, scaledGross, scaledCost, deficit, sufficient: deficit === 0 };
    });

    const totalScaledGross = scaledRows.reduce((s, r) => s + r.scaledGross, 0);
    const totalScaledCost = scaledRows.reduce((s, r) => s + r.scaledCost, 0);
    const shortages = scaledRows.filter(r => !r.sufficient);

    const contextData = {
      mode: modeLabel,
      productName: targetRecipe.productName,
      buyerName: targetRecipe.buyerName,
      cookedBatchWeightKg: m.cookedKg,
      packSizes: m.packSizes,
      nominalBatchYieldPouches: m.nominalPouches,
      scaleBatches,
      targetPouches,
      usedPackSizeKg,
      totalScaledGrossKg: totalScaledGross,
      totalRmCostINR: totalScaledCost,
      costPerBatchINR: m.totalRmCost,
      costPerKgINR: m.costPerKg,
      costPerPouchINR: targetPouches > 0 ? parseFloat((totalScaledCost / targetPouches).toFixed(2)) : m.costPerPouch,
      shortageCount: shortages.length,
      ingredients: scaledRows
    };

    let answer = `### 📜 Recipe BOM & Raw Material Costing: **${targetRecipe.productName}** (${targetRecipe.buyerName || 'General'})\n\n`;
    answer += `- **Mode:** \`${modeLabel}\`\n`;
    answer += `- **Standard Batch Cooked Weight:** **${formatNum(m.cookedKg, 2)} kg** | **Pack Size(s):** \`${m.packSizes.map(p => `${p} kg`).join(', ')}\` | **Nominal Yield:** **${formatPouch(m.nominalPouches)} pouches/batch**\n`;
    answer += `- **Estimated RM Cost:** **${formatINR(totalScaledCost)}** *(1-Batch: ${formatINR(m.totalRmCost)} | Per Kg: **${formatINR(m.costPerKg)}/kg** | Per Pouch: **${formatINR(contextData.costPerPouchINR)}/pouch**)*\n`;
    answer += `- **Warehouse Readiness:** ${shortages.length === 0 ? '🟢 **All ingredients in stock**' : `🔴 **${shortages.length} ingredient(s) short**`}\n\n`;

    answer += `| # | Ingredient | Edible (kg) | Factor | **Required Gross (kg)** | Live Stock | Est. Cost | Status |\n`;
    answer += `| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :--- |\n`;
    scaledRows.forEach(r => {
      const status = r.sufficient ? '🟢 OK' : `🔴 -${formatNum(r.deficit, 2)} kg`;
      answer += `| ${r.index} | **${r.materialName}** | ${formatNum(r.scaledEdible, prefs.decimalPlaces)} | ${formatNum(r.lossFactor, 3)}x | **${formatNum(r.scaledGross, prefs.decimalPlaces)}** | ${formatNum(r.availStockKg, 2)} kg | ${formatINR(r.scaledCost)} | ${status} |\n`;
    });
    answer += `\n**Total Required Gross:** **${formatNum(totalScaledGross, prefs.decimalPlaces)} kg** | **Total Est. RM Cost:** **${formatINR(totalScaledCost)}**\n`;
    answer += `\n💡 *Generate slips in **[Slip Issue](/admin/Slip-Issue)** or edit BOM in **[Recipe Master](/admin/Recipe-Master)**.*`;
    return { intent: 'RECIPES', answer, contextData };
  }

  // All Recipes Directory with accurate fields + RM Cost/Batch
  const filteredRecipes = matchedBuyer
    ? recipes.filter(r => String(r.buyerName || '').toLowerCase() === matchedBuyer.toLowerCase())
    : recipes;

  const list = filteredRecipes.map(computeRecipeMetrics);
  const contextData = {
    totalRecipes: list.length,
    recipes: list.slice(0, 25).map(m => ({
      productName: m.recipe.productName,
      buyerName: m.recipe.buyerName,
      cookedKg: m.cookedKg,
      nominalPouches: m.nominalPouches,
      packSizes: m.packSizes,
      ingredientCount: m.enrichedIngredients.length,
      rmCostPerBatch: m.totalRmCost,
      rmCostPerPouch: m.costPerPouch
    }))
  };

  let answer = `### 📜 Recipe Master, BOM & Raw Material Cost Directory\n\n`;
  answer += `Managing **${list.length}** active recipe(s)${matchedBuyer ? ` for **${matchedBuyer}**` : ''}:\n\n`;
  answer += `| Product Name | Buyer | Cooked Batch Wt | Pack Size(s) | Ingredients | Est. RM Cost / Batch | Cost / Pouch |\n`;
  answer += `| :--- | :--- | :---: | :--- | :---: | :---: | :---: |\n`;
  list.slice(0, 25).forEach(m => {
    answer += `| **${m.recipe.productName}** | ${m.recipe.buyerName || 'General'} | ${formatNum(m.cookedKg, 2)} kg | ${m.packSizes.map(p => `${p}kg`).join(', ')} | ${m.enrichedIngredients.length} | **${formatINR(m.totalRmCost)}** | ${formatINR(m.costPerPouch)} |\n`;
  });
  answer += `\n💡 *Ask **"Show full recipe & cost for <product>"** or **"Calculate ingredients for 5000 pouches of <product>"**.*`;
  return { intent: 'RECIPES', answer, contextData };
}

// =========================================================================
// 13. ANALYTICS: WAREHOUSE VALUATION, TOP RANKINGS, COMPARISONS, CATALOGS & EXECUTIVE SUMMARY
// =========================================================================
async function handleAnalyticsAndExecutive(q, allProducts, activeYear, timeframe, prefs, findBuyerMatchFn) {
  const qLower = q.toLowerCase();

  // A. Warehouse Inventory Valuation
  if (
    qLower.includes('warehouse value') ||
    qLower.includes('inventory value') ||
    qLower.includes('stock value') ||
    qLower.includes('total value') ||
    qLower.includes('stock worth') ||
    qLower.includes('costliest') ||
    qLower.includes('most expensive')
  ) {
    const materials = await RawMaterial.find({});
    let totalVal = 0;
    let coldVal = 0;
    let ambientVal = 0;
    const valued = materials.map(m => {
      const rate = Number(m.averagePurchaseRate || m.lastPurchaseRate) || 0;
      const val = (Number(m.currentStock) || 0) * rate;
      totalVal += val;
      if (m.storageType === 'Cold') coldVal += val;
      else ambientVal += val;
      return {
        name: m.name,
        stock: Number(m.currentStock) || 0,
        unit: m.baseUnit || 'kg',
        rate,
        value: val,
        storage: m.storageType || 'Ambient'
      };
    });

    const sortByRate = qLower.includes('costliest') || qLower.includes('most expensive');
    valued.sort((a, b) => (sortByRate ? b.rate - a.rate : b.value - a.value));

    const contextData = { totalMaterials: materials.length, totalVal, coldVal, ambientVal, topItems: valued.slice(0, 15) };
    let answer = `### 💰 Warehouse Raw Material Valuation\n\n`;
    answer += `- **Total Inventory Value:** **${formatINR(totalVal)}** across **${materials.length}** raw materials\n`;
    answer += `- ❄️ **Cold Storage Value:** **${formatINR(coldVal)}** | 🌡️ **Ambient Storage Value:** **${formatINR(ambientVal)}**\n\n`;
    answer += `#### 🏆 Top ${sortByRate ? 'Highest Unit Rate' : 'Highest Value'} Materials:\n`;
    answer += `| # | Raw Material | Stock | Rate / Unit | Storage | **Total Value** |\n`;
    answer += `| :---: | :--- | :---: | :---: | :---: | :---: |\n`;
    valued.slice(0, 12).forEach((v, idx) => {
      answer += `| ${idx + 1} | **${v.name}** | ${formatNum(v.stock, 2)} ${v.unit} | ${formatINR(v.rate)} | ${v.storage} | **${formatINR(v.value)}** |\n`;
    });
    answer += `\n💡 *Review rates & stock ledger in **[Live Stock Ledger](/admin/Raw-Materials)**.*`;
    return { intent: 'WAREHOUSE_VALUATION', answer, contextData };
  }

  // B. Buyer Catalog / Product Catalog / Filling List (Equipment) / Unpacked Left
  if (
    qLower.includes('all buyers') ||
    qLower.includes('list buyers') ||
    qLower.includes('how many buyers') ||
    qLower.includes('buyer list')
  ) {
    const [categories, products] = await Promise.all([Category.find({}), Product.find({}, 'name buyer pouchType packSize')]);
    const buyerCounts = new Map();
    categories.forEach(c => buyerCounts.set(c.name, 0));
    products.forEach(p => {
      const b = String(p.buyer || 'General').trim();
      buyerCounts.set(b, (buyerCounts.get(b) || 0) + 1);
    });
    const rows = [...buyerCounts.entries()].map(([buyer, count]) => ({ buyer, count })).sort((a, b) => b.count - a.count);
    const contextData = { totalBuyers: rows.length, totalProducts: products.length, buyers: rows };
    let answer = `### 🏢 Registered Buyers Directory (${rows.length} Buyers)\n\n`;
    answer += `| # | Buyer Name | Registered Products (SKUs) |\n`;
    answer += `| :---: | :--- | :---: |\n`;
    rows.forEach((r, idx) => {
      answer += `| ${idx + 1} | **${r.buyer}** | ${r.count} |\n`;
    });
    answer += `\n💡 *Ask **"Show products for <buyer>"** or **"Compare <Buyer A> vs <Buyer B>"**.*`;
    return { intent: 'BUYERS_CATALOG', answer, contextData };
  }

  if (
    qLower.includes('all products') ||
    qLower.includes('list products') ||
    qLower.includes('product list') ||
    qLower.includes('how many products') ||
    qLower.includes('products for ') ||
    qLower.includes('skus for ')
  ) {
    const matchedBuyer = findBuyerMatchFn(q, allProducts);
    const products = await Product.find({}, 'name buyer pouchType packSize universalPouchName');
    const filtered = matchedBuyer
      ? products.filter(p => String(p.buyer || '').toLowerCase() === matchedBuyer.toLowerCase())
      : products;

    const contextData = { totalProducts: filtered.length, matchedBuyer, products: filtered.slice(0, 30) };
    let answer = `### 🏷️ Product Catalog${matchedBuyer ? ` — Buyer: **${matchedBuyer}**` : ''} (${filtered.length} SKUs)\n\n`;
    answer += `| # | Product Name | Buyer | Pack Size | Pouch Pool Mode |\n`;
    answer += `| :---: | :--- | :--- | :---: | :---: |\n`;
    filtered.slice(0, 30).forEach((p, idx) => {
      answer += `| ${idx + 1} | **${p.name}** | ${p.buyer} | ${p.packSize || '—'} | \`${(p.pouchType || 'exclusive').toUpperCase()}\` |\n`;
    });
    if (filtered.length > 30) answer += `\n*Showing first 30 of ${filtered.length} products.*\n`;
    answer += `\n💡 *View full product directory in **[Product List](/admin/ProductData)**.*`;
    return { intent: 'PRODUCTS_CATALOG', answer, contextData };
  }

  if (qLower.includes('filling list') || qLower.includes('equipment') || qLower.includes('store inventory')) {
    const invDocs = await Inventory.find({}).sort({ lDate: -1 }).limit(50);
    const contextData = { count: invDocs.length, items: invDocs.slice(0, 20) };
    let answer = `### 🛠️ Filling List & Equipment Store Inventory (${invDocs.length} Records)\n\n`;
    if (invDocs.length === 0) {
      answer += `No records found in Filling List inventory.\n`;
    } else {
      answer += `| Item / Equipment | Section | Stock | Unit | Rate | Last Date |\n`;
      answer += `| :--- | :--- | :---: | :---: | :---: | :--- |\n`;
      invDocs.slice(0, 20).forEach(it => {
        answer += `| **${it.name || it.equipment || '—'}** | ${it.section || '—'} | ${formatNum(it.stock || it.quant || 0, 2)} | ${it.unit || '—'} | ${formatINR(it.rate || 0)} | ${formatDateShort(it.lDate || it.pDate)} |\n`;
      });
    }
    answer += `\n💡 *View full list in **[Filling List](/admin/Filling-List)**.*`;
    return { intent: 'FILLING_LIST', answer, contextData };
  }

  // C. Side-by-Side Comparison (Buyer vs Buyer OR Month vs Month)
  if (qLower.includes('compare') || /\bvs\.?\b|\bversus\b/i.test(qLower)) {
    const distinctBuyers = [...new Set(allProducts.map(p => String(p.buyer || '').trim()).filter(Boolean))];
    const mentionedBuyers = distinctBuyers.filter(b => b.length >= 2 && qLower.includes(b.toLowerCase()));

    if (mentionedBuyers.length >= 2) {
      const [b1, b2] = mentionedBuyers;
      const docs = await Data.find({ createdAt: { $gte: timeframe.start, $lte: timeframe.end } });
      const initB = name => ({ name, batches: 0, cookedKg: 0, filled: 0, packed: 0, boxes: 0, waste: 0, leakedXray: 0 });
      const stats = { [b1.toLowerCase()]: initB(b1), [b2.toLowerCase()]: initB(b2) };

      docs.forEach(doc => {
        (doc.dataList || []).forEach(it => {
          const bk = String(it.buyerName || '').trim().toLowerCase();
          if (!stats[bk]) return;
          const s = stats[bk];
          if (doc.sectionMain === 'Kitchen') {
            s.batches += Number(it.batchQuantity) || 0;
            s.cookedKg += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
          } else if (doc.sectionMain === 'Filling') {
            s.filled += Number(it.pouchQuantity) || 0;
            s.waste += Number(it.empty) || 0;
          } else if (doc.sectionMain === 'Dispatch') {
            s.packed += Number(it.pouchPacked) || 0;
            s.boxes += Number(it.box) || 0;
            s.leakedXray += (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0);
          }
        });
      });

      const s1 = stats[b1.toLowerCase()];
      const s2 = stats[b2.toLowerCase()];
      const contextData = { timeframe: timeframe.label, comparisonType: 'BUYER_VS_BUYER', s1, s2 };

      let answer = `### ⚔️ Buyer Comparison: **${b1}** vs **${b2}** (${timeframe.label})\n\n`;
      answer += `| Metric | **${b1}** | **${b2}** | Difference |\n`;
      answer += `| :--- | :---: | :---: | :---: |\n`;
      answer += `| **Kitchen Batches** | ${formatNum(s1.batches, 2)} | ${formatNum(s2.batches, 2)} | ${formatNum(s1.batches - s2.batches, 2)} |\n`;
      answer += `| **Cooked Yield (kg)** | ${formatNum(s1.cookedKg, 2)} kg | ${formatNum(s2.cookedKg, 2)} kg | ${formatNum(s1.cookedKg - s2.cookedKg, 2)} kg |\n`;
      answer += `| **Pouches Filled** | **${formatPouch(s1.filled)}** | **${formatPouch(s2.filled)}** | ${formatPouch(s1.filled - s2.filled)} |\n`;
      answer += `| **Pouches Packed** | ${formatPouch(s1.packed)} | ${formatPouch(s2.packed)} | ${formatPouch(s1.packed - s2.packed)} |\n`;
      answer += `| **Boxes Packed** | ${formatPouch(s1.boxes)} | ${formatPouch(s2.boxes)} | ${formatPouch(s1.boxes - s2.boxes)} |\n`;
      answer += `| **Empty Waste / Leaked+X-Ray** | ${formatPouch(s1.waste)} / ${formatPouch(s1.leakedXray)} | ${formatPouch(s2.waste)} / ${formatPouch(s2.leakedXray)} | — |\n`;
      return { intent: 'COMPARISON', answer, contextData };
    }

    // Check Month vs Month comparison (e.g. "compare nov vs dec")
    const monthMatches = [];
    MONTH_NAMES.forEach((mn, idx) => {
      const rx = new RegExp(`\\b${mn.slice(0, 3)}(?:${mn.slice(3)})?\\b`, 'i');
      if (rx.test(qLower)) monthMatches.push(idx);
    });

    if (monthMatches.length >= 2) {
      const [m1, m2] = monthMatches;
      const calcMonth = async mIdx => {
        const y = Number(activeYear) || 2026;
        const d = getDaysInMonth(y, mIdx + 1);
        const docs = await Data.find({
          createdAt: {
            $gte: new Date(Date.UTC(y, mIdx, 1, 0, 0, 0, 0)),
            $lte: new Date(Date.UTC(y, mIdx, d, 23, 59, 59, 999))
          }
        });
        const agg = { label: `${MONTH_NAMES[mIdx]} ${y}`, cookedKg: 0, filled: 0, packed: 0, boxes: 0, waste: 0, workers: 0 };
        docs.forEach(doc => {
          const wIt = (doc.dataList || []).find(it => Number(it.workersQuantity) > 0);
          if (wIt) agg.workers += Number(wIt.workersQuantity) || 0;
          (doc.dataList || []).forEach(it => {
            if (doc.sectionMain === 'Kitchen') agg.cookedKg += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
            else if (doc.sectionMain === 'Filling') {
              agg.filled += Number(it.pouchQuantity) || 0;
              agg.waste += Number(it.empty) || 0;
            } else if (doc.sectionMain === 'Dispatch') {
              agg.packed += Number(it.pouchPacked) || 0;
              agg.boxes += Number(it.box) || 0;
            }
          });
        });
        return agg;
      };
      const [a1, a2] = await Promise.all([calcMonth(m1), calcMonth(m2)]);
      const pctDiff = (v2, v1) => (v1 > 0 ? `${(((v2 - v1) / v1) * 100).toFixed(1)}%` : '—');
      const contextData = { comparisonType: 'MONTH_VS_MONTH', a1, a2 };

      let answer = `### 📅 Month Comparison: **${a1.label}** vs **${a2.label}**\n\n`;
      answer += `| Metric | **${a1.label}** | **${a2.label}** | Change |\n`;
      answer += `| :--- | :---: | :---: | :---: |\n`;
      answer += `| **Cooked Yield (kg)** | ${formatNum(a1.cookedKg, 2)} kg | ${formatNum(a2.cookedKg, 2)} kg | ${pctDiff(a2.cookedKg, a1.cookedKg)} |\n`;
      answer += `| **Pouches Filled** | **${formatPouch(a1.filled)}** | **${formatPouch(a2.filled)}** | **${pctDiff(a2.filled, a1.filled)}** |\n`;
      answer += `| **Pouches Packed** | ${formatPouch(a1.packed)} | ${formatPouch(a2.packed)} | ${pctDiff(a2.packed, a1.packed)} |\n`;
      answer += `| **Boxes Packed** | ${formatPouch(a1.boxes)} | ${formatPouch(a2.boxes)} | ${pctDiff(a2.boxes, a1.boxes)} |\n`;
      answer += `| **Empty Waste Pouches** | ${formatPouch(a1.waste)} | ${formatPouch(a2.waste)} | ${pctDiff(a2.waste, a1.waste)} |\n`;
      answer += `| **Total Man-Shifts** | ${a1.workers.toLocaleString()} | ${a2.workers.toLocaleString()} | ${pctDiff(a2.workers, a1.workers)} |\n`;
      return { intent: 'COMPARISON', answer, contextData };
    }
  }

  // D. Top / Highest / Lowest Rankings
  if (
    /\b(top\s*\d*|highest|lowest|most|least|worst|best|ranking|leaderboard)\b/i.test(qLower)
  ) {
    const topNMatch = qLower.match(/top\s*(\d+)/i);
    const limitN = Math.min(20, Math.max(3, topNMatch ? parseInt(topNMatch[1], 10) : 10));
    const isLowest = /\b(lowest|least|smallest|min)\b/i.test(qLower);

    const docs = await Data.find({ createdAt: { $gte: timeframe.start, $lte: timeframe.end } });
    const byBuyer = qLower.includes('buyer') || qLower.includes('client');
    const byWastage = qLower.includes('waste') || qLower.includes('wastage') || qLower.includes('leak') || qLower.includes('defect');
    const byKitchen = qLower.includes('cooked') || qLower.includes('kitchen') || qLower.includes('yield');
    const byBoxes = qLower.includes('box') || qLower.includes('packed') || qLower.includes('dispatch');

    const map = new Map();
    docs.forEach(doc => {
      (doc.dataList || []).forEach(it => {
        const key = byBuyer
          ? String(it.buyerName || 'General').trim()
          : `${String(it.buyerName || 'General').trim()} — ${String(it.productName || 'Unknown').trim()}`;
        if (!map.has(key)) {
          map.set(key, { label: key, cookedKg: 0, filled: 0, packed: 0, boxes: 0, wastePouches: 0, wastageKg: 0 });
        }
        const row = map.get(key);
        if (doc.sectionMain === 'Kitchen') row.cookedKg += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
        else if (doc.sectionMain === 'Filling') {
          row.filled += Number(it.pouchQuantity) || 0;
          row.wastePouches += Number(it.empty) || 0;
          row.wastageKg += Number(it.filled) || 0;
        } else if (doc.sectionMain === 'Dispatch') {
          row.packed += Number(it.pouchPacked) || 0;
          row.boxes += Number(it.box) || 0;
          row.wastePouches += (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0) + (Number(it.pouchLoss) || 0);
        }
      });
    });

    const metricKey = byWastage ? 'wastePouches' : byKitchen ? 'cookedKg' : byBoxes ? 'packed' : 'filled';
    const metricTitle = byWastage
      ? 'Total Waste / Defect Pouches'
      : byKitchen
      ? 'Cooked Yield (kg)'
      : byBoxes
      ? 'Pouches Packed'
      : 'Pouches Filled';

    let rows = [...map.values()].filter(r => r[metricKey] > 0);
    rows.sort((a, b) => (isLowest ? a[metricKey] - b[metricKey] : b[metricKey] - a[metricKey]));
    rows = rows.slice(0, limitN);

    const contextData = { timeframe: timeframe.label, metricTitle, byBuyer, rows };
    let answer = `### 🏆 ${isLowest ? 'Lowest' : 'Top'} ${rows.length} ${byBuyer ? 'Buyers' : 'Products'} by **${metricTitle}** (${timeframe.label})\n\n`;
    if (rows.length === 0) {
      answer += `No production records found in **${timeframe.label}** to rank.\n`;
    } else {
      answer += `| Rank | ${byBuyer ? 'Buyer' : 'Buyer — Product'} | Cooked (kg) | Pouches Filled | Packed (Boxes) | Waste / Defects |\n`;
      answer += `| :---: | :--- | :---: | :---: | :---: | :---: |\n`;
      rows.forEach((r, idx) => {
        answer += `| **#${idx + 1}** | **${r.label}** | ${formatNum(r.cookedKg, 2)} | **${formatPouch(r.filled)}** | ${formatPouch(r.packed)} (${formatPouch(r.boxes)}) | ${formatPouch(r.wastePouches)} |\n`;
      });
    }
    return { intent: 'ANALYTICS_RANKING', answer, contextData };
  }

  // E. Executive Factory Summary / Full Briefing
  const [docs, activeContainers, dispatchedContainers, lowStockRMs, allRMs, recentIssues, recentGrns, recentVariances, openPOs] =
    await Promise.all([
      Data.find({ createdAt: { $gte: timeframe.start, $lte: timeframe.end } }),
      Container.countDocuments({ status: { $ne: 'Dispatched' } }),
      Container.countDocuments({ status: 'Dispatched' }),
      RawMaterial.countDocuments({ $expr: { $lte: ['$currentStock', '$minSafetyStock'] } }),
      RawMaterial.find({}, 'currentStock averagePurchaseRate lastPurchaseRate earliestExpiryDate'),
      MaterialIssue.find({ issueDate: { $gte: timeframe.start, $lte: timeframe.end } }),
      StockLedger.find({ transactionType: 'GRN', createdAt: { $gte: timeframe.start, $lte: timeframe.end } }),
      KitchenVariance.find({ date: { $gte: timeframe.start, $lte: timeframe.end } }),
      ProductionOrder.countDocuments({ status: { $in: ['PLANNED', 'IN_PROGRESS'] } })
    ]);

  let cookedKg = 0;
  let filled = 0;
  let packed = 0;
  let boxes = 0;
  let workers = 0;
  docs.forEach(d => {
    const w = (d.dataList || []).find(it => Number(it.workersQuantity) > 0);
    if (w) workers += Number(w.workersQuantity) || 0;
    (d.dataList || []).forEach(it => {
      if (d.sectionMain === 'Kitchen') cookedKg += (Number(it.batchQuantity) || 0) * (Number(it.yield) || 0);
      else if (d.sectionMain === 'Filling') filled += Number(it.pouchQuantity) || 0;
      else if (d.sectionMain === 'Dispatch') {
        packed += Number(it.pouchPacked) || 0;
        boxes += Number(it.box) || 0;
      }
    });
  });

  const now = new Date();
  const in7d = new Date(now.getTime() + 7 * 86400000);
  const warehouseVal = allRMs.reduce((s, m) => s + (Number(m.currentStock) || 0) * (Number(m.averagePurchaseRate || m.lastPurchaseRate) || 0), 0);
  const expiringSoon = allRMs.filter(m => m.earliestExpiryDate && new Date(m.earliestExpiryDate) <= in7d && Number(m.currentStock) > 0).length;
  const grnSpend = recentGrns.reduce((s, g) => s + (Number(g.totalAmount) || (Number(g.quantity) || 0) * (Number(g.rate) || 0)), 0);
  const totalIssuedKg = recentIssues.reduce((s, i) => s + (Number(i.totalIssuedKg) || 0), 0);
  const avgVar = recentVariances.length
    ? recentVariances.reduce((s, v) => s + Math.abs(Number(v.variancePercent) || 0), 0) / recentVariances.length
    : 0;

  const contextData = {
    timeframe: timeframe.label,
    cookedKg,
    filled,
    packed,
    boxes,
    workers,
    activeContainers,
    dispatchedContainers,
    openProductionOrders: openPOs,
    warehouseVal,
    lowStockRMs,
    expiringSoon,
    grnCount: recentGrns.length,
    grnSpend,
    materialIssueCount: recentIssues.length,
    totalIssuedKg,
    varianceEntries: recentVariances.length,
    avgAbsVariancePct: parseFloat(avgVar.toFixed(2))
  };

  let answer = `### 🏭 AGPL Executive Factory Briefing (${timeframe.label})\n\n`;
  answer += `| Operations Pillar | Live Metrics |\n`;
  answer += `| :--- | :--- |\n`;
  answer += `| 🍳 **Kitchen Output** | **${formatNum(cookedKg, 2)} kg** cooked | **${recentIssues.length}** store issues (**${formatNum(totalIssuedKg, 2)} kg** issued) |\n`;
  answer += `| 📦 **Filling & Packing** | **${formatPouch(filled)}** pouches filled | **${formatPouch(packed)}** packed (**${formatPouch(boxes)} boxes**) |\n`;
  answer += `| 👷 **Workforce & Labour** | **${workers.toLocaleString()}** man-shifts (~**${formatINR(workers * 900)}**) |\n`;
  answer += `| ⚖️ **Kitchen Variance** | **${recentVariances.length}** batch(es) logged | Avg |Variance|: **${formatNum(avgVar, 2)}%** |\n`;
  answer += `| 🌾 **Raw Material Warehouse** | **${allRMs.length}** items | Value: **${formatINR(warehouseVal)}** | Low Stock: **${lowStockRMs}** | Expiring ≤7d: **${expiringSoon}** |\n`;
  answer += `| 🧾 **GRN Receipts** | **${recentGrns.length}** receipt(s) | Purchase Spend: **${formatINR(grnSpend)}** |\n`;
  answer += `| 🚢 **Containers & Schedule** | **${activeContainers}** Active | **${dispatchedContainers}** Dispatched | **${openPOs}** Open Production Orders |\n`;
  answer += `\n💡 *Drill down into any section by asking e.g. **"Show monthly pack-size report"**, **"Show FG stock"**, **"Day vs Night shift"**, or **"Show expiring raw materials"**.*`;

  return { intent: 'FACTORY_SUMMARY', answer, contextData };
}

// =========================================================================
// 14. INLINE MATH / UNIT CONVERSION & UNIVERSAL CROSS-DATABASE DEEP SEARCH
// =========================================================================
function tryInlineCalculation(q, rawMaterials = []) {
  const qLower = q.toLowerCase();

  // Box calculation: "how many boxes for 4500 pouches if 12 per box"
  const boxCalc = qLower.match(/(\d+(?:,\d+)*)\s*pouches?.*?(\d+)\s*(?:pouches?\s*)?(?:per|in\s+a|\/)\s*box/i);
  if (boxCalc) {
    const totalP = parseInt(boxCalc[1].replace(/,/g, ''), 10);
    const perBox = parseInt(boxCalc[2], 10);
    if (perBox > 0) {
      const fullBoxes = Math.floor(totalP / perBox);
      const rem = totalP % perBox;
      return {
        matched: true,
        contextData: { type: 'BOX_CALC', totalP, perBox, fullBoxes, remainder: rem },
        answer: `### 🧮 Carton Box Calculation\n\n- **Total Pouches:** **${totalP.toLocaleString()}** | **Pouches per Box:** **${perBox}**\n- **Full Boxes:** **${fullBoxes.toLocaleString()} boxes**${rem > 0 ? ` *(+ **${rem}** loose pouches remaining — **${fullBoxes + 1}** boxes if rounding up)*` : ' *(Exact fit, 0 loose pouches)*'}`
      };
    }
  }

  // Percentage calculation: "what is 18% of 220" / "18% wastage of 220 kg"
  const pctMatch = qLower.match(/(\d+(?:\.\d+)?)\s*%\s*(?:[a-z]+\s+)?(?:of)\s+(\d+(?:\.\d+)?)\s*(kg|g|pouches|boxes)?/i);
  if (pctMatch) {
    const pct = parseFloat(pctMatch[1]);
    const base = parseFloat(pctMatch[2]);
    const unit = pctMatch[3] || '';
    const part = (pct / 100) * base;
    return {
      matched: true,
      contextData: { type: 'PERCENT_CALC', pct, base, unit, result: part, remaining: base - part },
      answer: `### 🧮 Percentage Calculation\n\n- **${pct}% of ${formatNum(base, 4)}${unit ? ` ${unit}` : ''}** = **${formatNum(part, 4)}${unit ? ` ${unit}` : ''}**\n- **Remaining (${formatNum(100 - pct, 2)}%):** **${formatNum(base - part, 4)}${unit ? ` ${unit}` : ''}**`
    };
  }

  // Material unit conversion: "convert 15 tins of tomato puree to kg"
  const convMatch = qLower.match(/(?:convert\s+)?(\d+(?:\.\d+)?)\s*(tin|tins|can|cans|bag|bags|drum|drums|box|boxes|pkt|pkts)\s+(?:of\s+)?([a-z0-9\s]+)/i);
  if (convMatch && rawMaterials.length > 0) {
    const qty = parseFloat(convMatch[1]);
    const unitWord = convMatch[2];
    const rm = findBestRawMaterial(convMatch[3], rawMaterials);
    if (rm) {
      const vars = getRmVariants(rm);
      if (vars.length > 0) {
        const lines = vars.map(v => `- At **${v} kg/${rm.baseUnit}**: **${formatNum(qty * v, 4)} kg**`);
        return {
          matched: true,
          contextData: { type: 'UNIT_CONV', material: rm.name, qty, unitWord, variants: vars },
          answer: `### 🔄 Unit Conversion: **${rm.name}**\n\nConverting **${formatNum(qty, 4)} ${unitWord}** using configured weight variant(s):\n\n${lines.join('\n')}`
        };
      }
    }
  }

  // Safe basic arithmetic expression e.g. "calculate 220 * 1.15" or "4500 / 12"
  const exprMatch = q.match(/(?:^|\b(?:calculate|calc|what\s+is|compute|=)\s*)(\d+(?:\.\d+)?(?:\s*[+\-*/×÷]\s*\d+(?:\.\d+)?)+)\s*\??$/i);
  if (exprMatch) {
    const rawExpr = exprMatch[1].replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    if (/^[\d.+\-*/]+$/.test(rawExpr)) {
      try {
        // Safe pure numeric expression evaluator (no arbitrary JS)
        const tokens = rawExpr.match(/\d+(?:\.\d+)?|[+\-*/]/g);
        if (tokens && tokens.length >= 3) {
          // Handle * and / first
          const stack = [parseFloat(tokens[0])];
          for (let i = 1; i < tokens.length; i += 2) {
            const op = tokens[i];
            const val = parseFloat(tokens[i + 1]);
            if (op === '*') stack[stack.length - 1] *= val;
            else if (op === '/') stack[stack.length - 1] = val !== 0 ? stack[stack.length - 1] / val : NaN;
            else if (op === '+') stack.push(val);
            else if (op === '-') stack.push(-val);
          }
          const result = stack.reduce((a, b) => a + b, 0);
          if (Number.isFinite(result)) {
            return {
              matched: true,
              contextData: { type: 'ARITHMETIC', expression: rawExpr, result },
              answer: `### 🧮 Quick Calculation\n\n\`${exprMatch[1].trim()}\` = **${formatNum(result, 4)}**`
            };
          }
        }
      } catch (e) {
        // Ignore parse failures
      }
    }
  }

  return { matched: false };
}

async function handleUniversalDeepSearch(q, allProducts, activeYear, timeframe, prefs) {
  const keywords = extractKeywords(q);
  const rawMaterials = await RawMaterial.find({});

  // 1. Check inline math / conversions first
  const calc = tryInlineCalculation(q, rawMaterials);
  if (calc.matched) {
    return { intent: 'CALCULATION', answer: calc.answer, contextData: calc.contextData, foundAnything: true };
  }

  if (keywords.length === 0) {
    return { intent: 'GENERAL', answer: null, contextData: { totalProducts: allProducts.length }, foundAnything: false };
  }

  const regex = new RegExp(keywords.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

  const [
    matchedProducts,
    matchedMaterials,
    matchedRecipes,
    matchedContainers,
    matchedIssues,
    matchedGrns,
    matchedVariances,
    matchedPOs,
    matchedBOs,
    matchedGoals,
    matchedMatOrders,
    matchedDataDocs
  ] = await Promise.all([
    Product.find({ $or: [{ name: regex }, { buyer: regex }] }).limit(8),
    RawMaterial.find({ $or: [{ name: regex }, { code: regex }, { preferredSupplier: regex }] }).limit(8),
    Recipe.find({ $or: [{ productName: regex }, { buyerName: regex }, { 'ingredients.materialName': regex }] }).limit(8),
    Container.find({ $or: [{ name: regex }, { 'list.productName': regex }, { 'list.buyerName': regex }] }).limit(6),
    MaterialIssue.find({ $or: [{ issueNumber: regex }, { productName: regex }, { buyerName: regex }, { 'items.materialName': regex }] })
      .sort({ issueDate: -1 })
      .limit(6),
    StockLedger.find({
      transactionType: 'GRN',
      $or: [{ grnNumber: regex }, { materialName: regex }, { vendor: regex }]
    })
      .sort({ createdAt: -1 })
      .limit(6),
    KitchenVariance.find({ $or: [{ batchCode: regex }, { issueNumber: regex }, { productName: regex }, { buyerName: regex }] })
      .sort({ date: -1 })
      .limit(6),
    ProductionOrder.find({ $or: [{ orderNumber: regex }, { buyerName: regex }, { 'items.productName': regex }] })
      .sort({ productionDate: -1 })
      .limit(5),
    BuyerOrder.find({ $or: [{ orderNumber: regex }, { buyerName: regex }, { 'items.productName': regex }] })
      .sort({ orderDate: -1 })
      .limit(5),
    Goal.find({ $or: [{ productName: regex }, { buyer: regex }] }).sort({ lDate: -1 }).limit(5),
    MaterialOrder.find({ $or: [{ materialName: regex }, { supplier: regex }] }).sort({ createdAt: -1 }).limit(5),
    Data.find({
      $or: [
        { 'dataList.productName': regex },
        { 'dataList.buyerName': regex },
        { 'dataList.batch': regex },
        { 'dataList.container': regex }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(15)
  ]);

  const totalHits =
    matchedProducts.length +
    matchedMaterials.length +
    matchedRecipes.length +
    matchedContainers.length +
    matchedIssues.length +
    matchedGrns.length +
    matchedVariances.length +
    matchedPOs.length +
    matchedBOs.length +
    matchedGoals.length +
    matchedMatOrders.length +
    matchedDataDocs.length;

  const currentMonth = new Date().getMonth() + 1;
  const contextData = {
    searchedKeywords: keywords,
    totalHits,
    products: matchedProducts.map(p => {
      const mArr = getMonthPouchesForYear(p, activeYear);
      const cur = mArr[currentMonth - 1] || {};
      return { name: p.name, buyer: p.buyer, pouchType: p.pouchType, packSize: p.packSize, pouchRemain: Number(cur.remain) || 0 };
    }),
    rawMaterials: matchedMaterials.map(m => ({
      name: m.name,
      currentStock: m.currentStock,
      baseUnit: m.baseUnit,
      minSafetyStock: m.minSafetyStock,
      rate: m.averagePurchaseRate || m.lastPurchaseRate || 0,
      supplier: m.preferredSupplier
    })),
    recipes: matchedRecipes.map(r => ({
      productName: r.productName,
      buyerName: r.buyerName,
      cookedKg: r.batchCookedWeightKg,
      ingredientsCount: r.ingredients?.length || 0
    })),
    containers: matchedContainers.map(c => ({ name: c.name, type: c.type, status: c.status || 'Active', skus: c.list?.length || 0 })),
    materialIssues: matchedIssues.map(i => ({ issueNumber: i.issueNumber, product: i.productName, batches: i.batches, totalIssuedKg: i.totalIssuedKg, date: formatDateShort(i.issueDate) })),
    grns: matchedGrns.map(g => ({ grnNumber: g.grnNumber, material: g.materialName, qty: g.quantity, remain: g.remainingQuantity ?? g.quantity, rate: g.rate, vendor: g.vendor })),
    variances: matchedVariances.map(v => ({ issueNumber: v.issueNumber, batchCode: v.batchCode, product: v.productName, variancePercent: v.variancePercent, wastageKg: v.wastageKg })),
    productionOrders: matchedPOs.map(po => ({ orderNumber: po.orderNumber, buyer: po.buyerName, status: po.status, date: formatDateShort(po.productionDate) })),
    buyerOrders: matchedBOs.map(bo => ({ orderNumber: bo.orderNumber, buyer: bo.buyerName, itemsCount: bo.items?.length || 0 })),
    goals: matchedGoals.map(g => ({ buyer: g.buyer, product: g.productName, targetPouches: g.pouchQuantity, date: formatDateShort(g.lDate) })),
    recentShiftLogsCount: matchedDataDocs.length
  };

  if (totalHits === 0) {
    return { intent: 'UNIVERSAL_SEARCH', answer: null, contextData, foundAnything: false };
  }

  let answer = `### 🔎 Cross-Database Search Results for **"${keywords.join(' ')}"**\n\n`;
  answer += `Found **${totalHits}** live record(s) across factory databases:\n\n`;

  if (contextData.products.length > 0) {
    answer += `#### 🏷️ Products & Pouch Stock (${contextData.products.length})\n`;
    answer += `| Product | Buyer | Pack Size | Pool | Pouch Balance (M${currentMonth}) |\n`;
    answer += `| :--- | :--- | :---: | :---: | :---: |\n`;
    contextData.products.forEach(p => {
      answer += `| **${p.name}** | ${p.buyer} | ${p.packSize || '—'} | \`${(p.pouchType || 'exclusive').toUpperCase()}\` | **${formatPouch(p.pouchRemain)}** |\n`;
    });
    answer += `\n`;
  }

  if (contextData.rawMaterials.length > 0) {
    answer += `#### 🌾 Raw Materials (${contextData.rawMaterials.length})\n`;
    answer += `| Material | Current Stock | Safety Buffer | Avg Rate | Supplier |\n`;
    answer += `| :--- | :---: | :---: | :---: | :--- |\n`;
    contextData.rawMaterials.forEach(m => {
      answer += `| **${m.name}** | **${formatNum(m.currentStock, prefs.decimalPlaces)} ${m.baseUnit}** | ${formatNum(m.minSafetyStock, 2)} | ${formatINR(m.rate)} | ${m.supplier || '—'} |\n`;
    });
    answer += `\n`;
  }

  if (contextData.recipes.length > 0) {
    answer += `#### 📜 Matching Recipes (${contextData.recipes.length})\n`;
    contextData.recipes.forEach(r => {
      answer += `- **${r.productName}** (${r.buyerName || 'General'}) — Cooked Batch: **${formatNum(r.cookedKg || 0, 2)} kg**, ${r.ingredientsCount} ingredients\n`;
    });
    answer += `\n`;
  }

  if (contextData.containers.length > 0) {
    answer += `#### 🚢 Containers (${contextData.containers.length})\n`;
    contextData.containers.forEach(c => {
      answer += `- **${c.name}** (\`${c.type || 'Export'}\` • \`${c.status}\`) — ${c.skus} SKU(s)\n`;
    });
    answer += `\n`;
  }

  if (contextData.materialIssues.length > 0) {
    answer += `#### 🍲 Kitchen Material Issues (${contextData.materialIssues.length})\n`;
    contextData.materialIssues.forEach(i => {
      answer += `- \`${i.issueNumber}\` (${i.date}) — **${i.product}**, ${formatNum(i.batches, 2)} batches (${formatNum(i.totalIssuedKg, 2)} kg)\n`;
    });
    answer += `\n`;
  }

  if (contextData.grns.length > 0) {
    answer += `#### 🧾 GRN Receipts (${contextData.grns.length})\n`;
    contextData.grns.forEach(g => {
      answer += `- \`${g.grnNumber || 'GRN'}\` — **${g.material}**: Recv ${formatNum(g.qty, 2)}, Rem **${formatNum(g.remain, 2)}** @ ${formatINR(g.rate)} (${g.vendor || '—'})\n`;
    });
    answer += `\n`;
  }

  if (contextData.variances.length > 0) {
    answer += `#### ⚖️ Kitchen Variances (${contextData.variances.length})\n`;
    contextData.variances.forEach(v => {
      answer += `- Batch \`${v.batchCode || '—'}\` / \`${v.issueNumber || '—'}\` — **${v.product}**: Variance **${formatNum(v.variancePercent || 0, 2)}%**, Wastage ${formatNum(v.wastageKg || 0, 2)} kg\n`;
    });
    answer += `\n`;
  }

  if (contextData.productionOrders.length > 0 || contextData.buyerOrders.length > 0) {
    answer += `#### 📋 Orders\n`;
    contextData.productionOrders.forEach(po => {
      answer += `- PO **\`${po.orderNumber}\`** (${po.buyer || 'General'}) — \`${po.status}\` on ${po.date}\n`;
    });
    contextData.buyerOrders.forEach(bo => {
      answer += `- Master Buyer Order **\`${bo.orderNumber}\`** (${bo.buyer || 'General'}) — ${bo.itemsCount} SKU(s)\n`;
    });
    answer += `\n`;
  }

  if (matchedDataDocs.length > 0) {
    answer += `#### 📊 Recent Shift Logs Matching Query: **${matchedDataDocs.length}** shift log document(s) found.\n`;
  }

  return { intent: 'UNIVERSAL_SEARCH', answer, contextData, foundAnything: true };
}

// ============================================================================
// 13B. MISSING / UNLOGGED SHIFT DATA & COVERAGE AUDIT (Kitchen / Filling / Dispatch)
// ============================================================================
async function handleMissingShiftData(q, activeYear, timeframe) {
  const qLower = String(q || '').toLowerCase();
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const ALL_SECTIONS = ['Kitchen', 'Filling', 'Dispatch'];

  // 1. Detect requested section(s)
  const asksFilling = /\bfill(?:ing|ed)?\b/i.test(qLower);
  const asksKitchen = /\bkitchen\b/i.test(qLower);
  const asksDispatch = /\bdispatch(?:ed|ing)?\b/i.test(qLower);

  // Detect explicit cross-section gap queries like "kitchen logged but filling missing" or "kitchen data without filling"
  let requiredPresentSection = null;
  let targetSections = [];
  const crossGapMatch =
    qLower.match(/\b(kitchen|filling|dispatch)\b[^.!?\n]*\b(?:but|and|yet)\b[^.!?\n]*\b(?:missing|no|not\s+logged|not\s+entered|without|absent|blank|empty)\b[^.!?\n]*\b(kitchen|filling|dispatch)\b/i) ||
    qLower.match(/\b(kitchen|filling|dispatch)\b[^.!?\n]*\bwithout\b[^.!?\n]*\b(kitchen|filling|dispatch)\b/i);

  if (crossGapMatch && crossGapMatch[1].toLowerCase() !== crossGapMatch[2].toLowerCase()) {
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    requiredPresentSection = cap(crossGapMatch[1]);
    targetSections = [cap(crossGapMatch[2])];
  } else {
    if (asksKitchen) targetSections.push('Kitchen');
    if (asksFilling) targetSections.push('Filling');
    if (asksDispatch) targetSections.push('Dispatch');
    if (targetSections.length === 0) targetSections = [...ALL_SECTIONS];
  }

  // 2. Detect requested shift(s)
  const asksDayOnly = /\bday\s+shift\b/i.test(qLower) && !/\bnight\b/i.test(qLower);
  const asksNightOnly = /\bnight\s+shift\b/i.test(qLower) && !/\bday\b/i.test(qLower);
  const targetShifts = asksDayOnly ? ['Day'] : asksNightOnly ? ['Night'] : ['Day', 'Night'];

  // 3. Determine date range (default to current month up to today when no explicit timeframe given)
  const now = new Date();
  const todayUtcEnd = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999));

  let startDate;
  let endDate;
  let rangeLabel;

  if (timeframe && timeframe.hasExplicitTimeframe && timeframe.start && timeframe.end) {
    startDate = new Date(Date.UTC(
      timeframe.start.getUTCFullYear(),
      timeframe.start.getUTCMonth(),
      timeframe.start.getUTCDate(),
      0, 0, 0, 0
    ));
    endDate = new Date(Date.UTC(
      timeframe.end.getUTCFullYear(),
      timeframe.end.getUTCMonth(),
      timeframe.end.getUTCDate(),
      23, 59, 59, 999
    ));
    rangeLabel = timeframe.label;
  } else {
    const y = Number(activeYear) || now.getFullYear();
    const m = now.getMonth();
    startDate = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
    endDate = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
    rangeLabel = `${MONTH_NAMES[m]} ${y}`;
  }

  let cappedAtToday = false;
  const fullRangeEnd = new Date(endDate.getTime());
  if (endDate > todayUtcEnd && startDate <= todayUtcEnd) {
    endDate = todayUtcEnd;
    cappedAtToday = true;
  }

  // Build ordered list of calendar dates in [startDate, endDate]
  const calendarDates = [];
  const cursor = new Date(startDate.getTime());
  while (cursor <= endDate && calendarDates.length < 366) {
    const iso = cursor.toISOString().slice(0, 10);
    calendarDates.push({
      iso,
      day: cursor.getUTCDate(),
      weekday: WEEKDAYS[cursor.getUTCDay()],
      display: `${String(cursor.getUTCDate()).padStart(2, '0')} ${MONTH_NAMES[cursor.getUTCMonth()].slice(0, 3)} ${cursor.getUTCFullYear()} (${WEEKDAYS[cursor.getUTCDay()]})`
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // 4. Query Data documents in range
  const docs = await Data.find(
    { createdAt: { $gte: startDate, $lte: endDate } },
    'sectionMain dayTime createdAt dataList.productName'
  ).lean();

  // Map: `${iso}|||${shift}` -> Set of non-empty sections logged
  const loggedMap = new Map();
  const normalizeSection = (raw) => {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'kitchen') return 'Kitchen';
    if (s === 'filling') return 'Filling';
    if (s === 'dispatch') return 'Dispatch';
    return null;
  };
  const normalizeShift = (raw) =>
    String(raw || 'Day').trim().toLowerCase() === 'night' ? 'Night' : 'Day';

  docs.forEach((doc) => {
    if (!doc.createdAt || !Array.isArray(doc.dataList) || doc.dataList.length === 0) return;
    const sec = normalizeSection(doc.sectionMain);
    if (!sec) return;
    const iso = new Date(doc.createdAt).toISOString().slice(0, 10);
    const shift = normalizeShift(doc.dayTime);
    const key = `${iso}|||${shift}`;
    if (!loggedMap.has(key)) loggedMap.set(key, new Set());
    loggedMap.get(key).add(sec);
  });

  // 5. Evaluate every (date, shift) slot
  const missingSlots = [];
  const loggedSlots = [];
  let totalSlotsChecked = 0;

  for (const dInfo of calendarDates) {
    for (const shift of targetShifts) {
      totalSlotsChecked += 1;
      const key = `${dInfo.iso}|||${shift}`;
      const presentSet = loggedMap.get(key) || new Set();

      if (requiredPresentSection && !presentSet.has(requiredPresentSection)) {
        continue;
      }

      const missingSecs = targetSections.filter((s) => !presentSet.has(s));
      const otherLogged = ALL_SECTIONS.filter((s) => !targetSections.includes(s) && presentSet.has(s));
      const presentTargetSecs = targetSections.filter((s) => presentSet.has(s));

      if (missingSecs.length > 0) {
        const plantRanInOtherSection = otherLogged.length > 0 || presentTargetSecs.length > 0;
        missingSlots.push({
          date: dInfo.iso,
          displayDate: dInfo.display,
          weekday: dInfo.weekday,
          shift,
          missingSections: missingSecs,
          otherSectionsLogged: [...presentTargetSecs, ...otherLogged],
          priorityGap: plantRanInOtherSection,
          status: plantRanInOtherSection ? 'Likely Missed (Other section logged)' : 'No shift logged (Idle / Off)'
        });
      } else {
        loggedSlots.push({
          date: dInfo.iso,
          displayDate: dInfo.display,
          shift,
          sectionsLogged: Array.from(presentSet)
        });
      }
    }
  }

  const missingDayCount = missingSlots.filter((s) => s.shift === 'Day').length;
  const missingNightCount = missingSlots.filter((s) => s.shift === 'Night').length;
  const priorityGaps = missingSlots.filter((s) => s.priorityGap);
  const idleSlots = missingSlots.filter((s) => !s.priorityGap);

  const sectionTitle =
    targetSections.length === 1
      ? targetSections[0]
      : targetSections.length === 3
      ? 'All Sections (Kitchen, Filling & Dispatch)'
      : targetSections.join(' & ');

  const scanRangeStr = calendarDates.length > 0
    ? `${calendarDates[0].display.split(' (')[0]} – ${calendarDates[calendarDates.length - 1].display.split(' (')[0]}`
    : rangeLabel;

  const contextData = {
    rangeLabel,
    scanRange: scanRangeStr,
    cappedAtToday,
    fullRangeEnd: fullRangeEnd.toISOString().slice(0, 10),
    targetSections,
    targetShifts,
    requiredPresentSection,
    daysChecked: calendarDates.length,
    totalSlotsChecked,
    loggedSlotsCount: loggedSlots.length,
    missingSlotsCount: missingSlots.length,
    missingDayCount,
    missingNightCount,
    priorityGapsCount: priorityGaps.length,
    idleSlotsCount: idleSlots.length,
    missingSlots,
    loggedDatesSummary: loggedSlots.map((s) => `${s.date} (${s.shift})`)
  };

  let answer = `### 📅 Missing ${sectionTitle} Data — Date & Shift Audit (${rangeLabel})\n\n`;
  answer += `Scanned **${scanRangeStr}** (${calendarDates.length} day${calendarDates.length === 1 ? '' : 's'} × ${targetShifts.join(' & ')} shift = **${totalSlotsChecked}** shift slots)`;
  if (cappedAtToday) {
    answer += ` *(up to today; future dates excluded)*`;
  }
  answer += `.\n`;
  if (requiredPresentSection) {
    answer += `Filter: Only showing slots where **${requiredPresentSection}** was logged but **${targetSections.join(', ')}** is missing.\n`;
  }
  answer += `\n`;

  if (calendarDates.length === 0) {
    answer += `⚠️ The requested date range (**${rangeLabel}**) is entirely in the future, so no missing shift data can be evaluated yet.\n`;
    return { intent: 'MISSING_SHIFT_DATA', answer, contextData };
  }

  answer += `- ✅ **Logged Shifts:** **${loggedSlots.length} / ${totalSlotsChecked}**\n`;
  answer += `- ❌ **Missing Shifts:** **${missingSlots.length}** *(☀️ Day: **${missingDayCount}** | 🌙 Night: **${missingNightCount}**)*\n`;
  if (missingSlots.length > 0) {
    answer += `- 🔴 **Priority Gaps (Other section logged in same shift):** **${priorityGaps.length}**\n`;
    answer += `- ⚪ **No Plant Activity (All sections empty):** **${idleSlots.length}**\n\n`;
  } else {
    answer += `\n> 🟢 **100% Complete!** Every **${targetShifts.join(' & ')}** shift in **${scanRangeStr}** has **${sectionTitle}** data logged.\n`;
    return { intent: 'MISSING_SHIFT_DATA', answer, contextData };
  }

  if (targetSections.length === 1) {
    answer += `| # | Date | Shift | Other Sections Logged | Status |\n`;
    answer += `| :---: | :--- | :---: | :--- | :--- |\n`;
    missingSlots.slice(0, 100).forEach((s, i) => {
      const otherStr = s.otherSectionsLogged.length > 0 ? s.otherSectionsLogged.join(', ') : 'None';
      const badge = s.priorityGap ? '🔴 Likely Missed' : '⚪ Idle / Off';
      answer += `| ${i + 1} | **${s.displayDate}** | \`${s.shift}\` | ${otherStr} | ${badge} |\n`;
    });
  } else {
    answer += `| # | Date | Shift | Missing Section(s) | Logged Section(s) | Status |\n`;
    answer += `| :---: | :--- | :---: | :--- | :--- | :--- |\n`;
    missingSlots.slice(0, 100).forEach((s, i) => {
      const otherStr = s.otherSectionsLogged.length > 0 ? s.otherSectionsLogged.join(', ') : 'None';
      const badge = s.priorityGap ? '🔴 Partial Gap' : '⚪ Idle / Off';
      answer += `| ${i + 1} | **${s.displayDate}** | \`${s.shift}\` | **${s.missingSections.join(', ')}** | ${otherStr} | ${badge} |\n`;
    });
  }

  if (missingSlots.length > 100) {
    answer += `\n*Showing first 100 of ${missingSlots.length} missing shift slots. Narrow by month or shift (Day / Night) for the full breakdown.*\n`;
  }

  if (priorityGaps.length > 0) {
    const gapPreview = priorityGaps
      .slice(0, 12)
      .map((g) => `**${g.displayDate} — ${g.shift}**`)
      .join(', ');
    answer += `\n> 🔴 **Immediate Attention (Other sections ran on these shifts):** ${gapPreview}${priorityGaps.length > 12 ? ` *(+${priorityGaps.length - 12} more)*` : ''}\n`;
  }

  return { intent: 'MISSING_SHIFT_DATA', answer, contextData };
}

module.exports = {
  parsePackSizeKg,
  getMonthPouchesForYear,
  decodeAgplBatchCode,
  findBestRawMaterial,
  findBestRecipe,
  resolveFollowUpContext,
  handleBatchAndPouchMatch,
  handleFGStock,
  handleContainersAndExports,
  handleGRNAndStockLedger,
  handleExpiryAndPerishables,
  handleMaterialIssueHistory,
  handleKitchenVariance,
  handleMonthlyPackSizeReport,
  handleDayVsNight,
  handleProductionGoals,
  handleIncomingOrdersAndPOs,
  handleRecipeBomAndCosting,
  handleAnalyticsAndExecutive,
  handleMissingShiftData,
  handleUniversalDeepSearch
};
