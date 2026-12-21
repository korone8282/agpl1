const xlsx = require('xlsx');
const mongoose = require('mongoose');
const RawMaterial = require('../models/rawMaterialModel');
const Recipe = require('../models/recipeModel');
const StockLedger = require('../models/stockLedgerModel');
const ProductionOrder = require('../models/productionOrderModel');
const PurchaseOrder = require('../models/purchaseOrderModel');
const MaterialIssue = require('../models/materialIssueModel');
const KitchenVariance = require('../models/kitchenVarianceModel');
const BuyerOrder = require('../models/buyerOrderModel');
const MaterialOrder = require('../models/materialOrderModel');
const Data = require('../models/dataModel');
const { buildKitchenRequisitionExcel, buildStoreSlipExcel } = require('../utils/slipExcelBuilder');

// Helper to safely parse any date string (YYYY-MM-DD, DD-MM-YYYY) to Noon UTC (12:00:00.000Z)
// so it never shifts to the previous day in UTC, IST, or US timezones.
const parseDateSafe = (val) => {
    if (!val) return new Date();
    if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
    if (typeof val === 'string') {
        const clean = val.trim();
        const ymd = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (ymd) {
            return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 12, 0, 0, 0));
        }
        const dmy = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
        if (dmy) {
            return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 12, 0, 0, 0));
        }
    }
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? new Date() : parsed;
};

// Helper to robustly parse Excel dates (serial numbers, Date objects, strings)
const parseExcelDate = (val) => {
    if (!val) return null;
    if (val instanceof Date) return val;
    if (typeof val === 'number') {
        // Excel serial date to JS Date
        const date = new Date(Math.round((val - 25569) * 86400 * 1000));
        return isNaN(date.getTime()) ? null : date;
    }
    if (typeof val === 'string') {
        const clean = val.trim();
        const ymd = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (ymd) {
            return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 12, 0, 0, 0));
        }
        const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
        if (dmyMatch) {
            const date = new Date(Date.UTC(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]), 12, 0, 0, 0));
            return isNaN(date.getTime()) ? null : date;
        }
        const date = new Date(clean);
        return isNaN(date.getTime()) ? null : date;
    }
    return null;
};

// Helper to generate sequential issue number ISS-{MM}{DD}{01,02,...}
const generateSequentialIssueNumber = async (dateObj) => {
    const dt = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const prefix = `ISS-${mm}${dd}`;

    const existing = await MaterialIssue.find({
        issueNumber: { $regex: `^${prefix}\\d+$` }
    })
        .select('issueNumber')
        .lean();

    let maxSeq = 0;
    existing.forEach((doc) => {
        const suffix = String(doc.issueNumber || '').slice(prefix.length);
        const num = parseInt(suffix, 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
    });

    let nextSeq = maxSeq + 1;
    let candidate = `${prefix}${String(nextSeq).padStart(2, '0')}`;
    while (await MaterialIssue.exists({ issueNumber: candidate })) {
        nextSeq += 1;
        candidate = `${prefix}${String(nextSeq).padStart(2, '0')}`;
    }
    return candidate;
};

// Helper to compute active non-zero GRN lots per raw material (FIFO oldest first)
const buildActiveGrnsMap = async (materialsList = []) => {
    const grnEntries = await StockLedger.find({
        transactionType: 'GRN',
        quantity: { $gt: 0 }
    })
        .sort({ createdAt: 1, _id: 1 })
        .lean();

    const byMatId = new Map();
    for (const entry of grnEntries) {
        const key = String(entry.rawMaterial || '');
        if (!key) continue;
        if (!byMatId.has(key)) byMatId.set(key, []);
        byMatId.get(key).push(entry);
    }

    const result = new Map();
    for (const mat of materialsList) {
        const matId = String(mat._id);
        const currentStock = Number(mat.currentStock) || 0;
        const rawEntries = byMatId.get(matId) || [];
        if (currentStock <= 0 || rawEntries.length === 0) {
            result.set(matId, []);
            continue;
        }

        let explicitSum = 0;
        rawEntries.forEach((e) => {
            if (e.remainingQuantity !== null && e.remainingQuantity !== undefined) {
                explicitSum += Math.max(0, Number(e.remainingQuantity) || 0);
            }
        });

        let unallocatedLegacy = Math.max(0, parseFloat((currentStock - explicitSum).toFixed(4)));
        const resolvedByIndex = new Array(rawEntries.length).fill(0);

        // Allocate remaining stock for legacy pre-migration GRNs from newest to oldest
        for (let i = rawEntries.length - 1; i >= 0; i--) {
            const e = rawEntries[i];
            if (e.remainingQuantity !== null && e.remainingQuantity !== undefined) {
                resolvedByIndex[i] = Math.max(0, parseFloat(Number(e.remainingQuantity).toFixed(4)));
            } else {
                const take = Math.min(Number(e.quantity) || 0, unallocatedLegacy);
                resolvedByIndex[i] = Math.max(0, parseFloat(take.toFixed(4)));
                unallocatedLegacy = Math.max(0, parseFloat((unallocatedLegacy - take).toFixed(4)));
            }
        }

        const activeList = [];
        const matFallbackWt =
            Number(mat.unitWeightKg) > 0
                ? Number(mat.unitWeightKg)
                : Array.isArray(mat.unitWeightVariants) && Number(mat.unitWeightVariants[0]) > 0
                ? Number(mat.unitWeightVariants[0])
                : null;
        for (let i = 0; i < rawEntries.length; i++) {
            const rem = resolvedByIndex[i];
            if (rem > 0) {
                const e = rawEntries[i];
                let resolvedEnteredUnit = String(e.enteredUnit || '').trim();
                if (!resolvedEnteredUnit && e.reason) {
                    const noteMatch = String(e.reason).match(/\(\s*[\d.,]+\s+([a-zA-Z]+)\s+(?:for|@)/i);
                    if (noteMatch && noteMatch[1]) {
                        resolvedEnteredUnit = normalizeUnit(noteMatch[1]);
                    }
                }
                if (!resolvedEnteredUnit) {
                    resolvedEnteredUnit = e.unit || mat.baseUnit || 'kg';
                }
                activeList.push({
                    ledgerId: String(e._id),
                    grnNumber: (e.grnNumber || '').trim() || (e.lotNumber || '').trim() || 'GRN',
                    lotNumber: e.lotNumber || '',
                    remainingQty: rem,
                    initialQty: Number(e.quantity) || 0,
                    unit: e.unit || mat.baseUnit || 'kg',
                    enteredUnit: resolvedEnteredUnit,
                    unitWeightKg: Number(e.unitWeightKg) > 0 ? Number(e.unitWeightKg) : matFallbackWt,
                    rate: Number(e.rate) || 0,
                    expiryDate: e.expiryDate || null,
                    createdAt: e.createdAt
                });
            }
        }
        result.set(matId, activeList);
    }

    return result;
};

// Helper to escape regex special characters
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Helper to normalize units to standard values
const normalizeUnit = (unit) => {
    if (!unit) return 'kg';
    const u = String(unit).trim().toLowerCase();
    if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(u)) return 'kg';
    if (['g', 'gm', 'gms', 'gram', 'grams'].includes(u)) return 'g';
    if (['l', 'ltr', 'ltrs', 'litre', 'liter', 'litres', 'liters'].includes(u)) return 'L';
    if (['ml', 'mls', 'millilitre', 'milliliter'].includes(u)) return 'ml';
    if (['pcs', 'pc', 'piece', 'pieces', 'nos', 'no', 'number', 'numbers'].includes(u)) return 'pcs';
    if (['tin', 'tins'].includes(u)) return 'tin';
    if (['can', 'cans'].includes(u)) return 'can';
    if (['box', 'boxes', 'bx'].includes(u)) return 'box';
    if (['packet', 'packets', 'pkt', 'pkts', 'pouch', 'pouches'].includes(u)) return 'packet';
    if (['bottle', 'bottles', 'btl'].includes(u)) return 'bottle';
    if (['jar', 'jars'].includes(u)) return 'jar';
    if (['bag', 'bags', 'sack', 'sacks'].includes(u)) return 'bag';
    if (['carton', 'cartons', 'ctn'].includes(u)) return 'carton';
    if (['roll', 'rolls'].includes(u)) return 'roll';
    if (['bundle', 'bundles'].includes(u)) return 'bundle';
    return String(unit).trim();
};

const isStandardBaseUnit = (unit) => {
    const u = normalizeUnit(unit);
    return ['kg', 'g', 'L', 'ml'].includes(u);
};

// Normalize unitWeightVariants array and primary unitWeightKg
const normalizeWeightVariants = (variantsInput, singleWeightInput, baseUnit) => {
    if (isStandardBaseUnit(baseUnit)) {
        return { unitWeightVariants: [], unitWeightKg: null };
    }
    const rawList = [];
    if (Array.isArray(variantsInput)) {
        rawList.push(...variantsInput);
    } else if (typeof variantsInput === 'string' && variantsInput.trim()) {
        rawList.push(...variantsInput.split(/[,;/|]+/));
    }
    if (singleWeightInput !== undefined && singleWeightInput !== null && singleWeightInput !== '') {
        rawList.push(singleWeightInput);
    }
    const seen = new Set();
    const cleanVariants = [];
    for (const v of rawList) {
        const num = parseFloat(v);
        if (!isNaN(num) && num > 0) {
            const rounded = parseFloat(num.toFixed(4));
            if (!seen.has(rounded)) {
                seen.add(rounded);
                cleanVariants.push(rounded);
            }
        }
    }
    return {
        unitWeightVariants: cleanVariants,
        unitWeightKg: cleanVariants.length > 0 ? cleanVariants[0] : null
    };
};

const ensureDocVariants = (doc) => {
    const variants = Array.isArray(doc.unitWeightVariants)
        ? doc.unitWeightVariants.map(Number).filter(n => !isNaN(n) && n > 0)
        : [];
    if (variants.length === 0 && doc.unitWeightKg && Number(doc.unitWeightKg) > 0) {
        variants.push(Number(doc.unitWeightKg));
    }
    doc.unitWeightVariants = variants;
    if (!doc.unitWeightKg && variants.length > 0) {
        doc.unitWeightKg = variants[0];
    }
    return doc;
};

// ==========================================
// 1. RAW MATERIAL CONTROLLER
// ==========================================

exports.getRawMaterials = async (req, res) => {
    try {
        const { storageType, search, lowStock, expiringSoon, includeGrns } = req.query;
        let query = { isActive: true };

        if (storageType && ['Cold', 'Ambient'].includes(storageType)) {
            query.storageType = storageType;
        }

        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { code: { $regex: search, $options: 'i' } },
                { preferredSupplier: { $regex: search, $options: 'i' } }
            ];
        }

        let materials = await RawMaterial.find(query).sort({ name: 1 });
        const grnMap = includeGrns === 'true' || includeGrns === '1'
            ? await buildActiveGrnsMap(materials)
            : null;

        const now = new Date();
        const enriched = materials.map(m => {
            const doc = ensureDocVariants(m.toObject());
            if (grnMap) {
                doc.activeGrns = grnMap.get(String(doc._id)) || [];
            }
            if (doc.earliestExpiryDate) {
                const exp = new Date(doc.earliestExpiryDate);
                const diffTime = exp.getTime() - now.getTime();
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                doc.daysUntilExpiry = diffDays;
                if (diffDays < 0) {
                    doc.fefoStatus = 'EXPIRED';
                } else if (diffDays <= 7) {
                    doc.fefoStatus = 'CRITICAL';
                } else if (diffDays <= 30) {
                    doc.fefoStatus = 'EXPIRING_SOON';
                } else {
                    doc.fefoStatus = 'SAFE';
                }
            } else {
                doc.daysUntilExpiry = null;
                doc.fefoStatus = 'NO_EXPIRY';
            }
            return doc;
        });

        let result = enriched;
        if (lowStock === 'true') {
            result = result.filter(m => m.currentStock <= 0);
        }
        if (expiringSoon === 'true') {
            result = result.filter(m => m.fefoStatus === 'CRITICAL' || m.fefoStatus === 'EXPIRING_SOON' || m.fefoStatus === 'EXPIRED');
        }

        res.status(200).json({
            success: true,
            count: result.length,
            data: result
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getRawMaterialById = async (req, res) => {
    try {
        const material = await RawMaterial.findById(req.params.id);
        if (!material) {
            return res.status(404).json({ success: false, message: 'Raw material not found' });
        }

        const recentTransactions = await StockLedger.find({ rawMaterial: material._id })
            .sort({ createdAt: -1 })
            .limit(30);

        // 1. FEFO active batch lots (sorted by expiryDate ascending)
        const activeLots = await StockLedger.find({
            rawMaterial: material._id,
            transactionType: { $in: ['OPENING', 'GRN'] }
        })
            .sort({ expiryDate: 1, createdAt: 1 })
            .limit(30);

        // 2. Purchase History Log -> date, quantity, rate, cost, vendor
        const purchaseLedgers = await StockLedger.find({
            rawMaterial: material._id,
            transactionType: { $in: ['GRN', 'OPENING'] }
        }).sort({ createdAt: -1 }).limit(100);

        const purchaseHistory = purchaseLedgers.map(p => {
            let vendor = p.vendor || '';
            if (!vendor && p.reason) {
                const match = p.reason.match(/from\s+(.+)$/i);
                if (match) vendor = match[1].trim();
            }
            if (!vendor && p.transactionType === 'OPENING') vendor = 'Opening Stock';
            if (!vendor) vendor = material.preferredSupplier || '—';

            return {
                _id: p._id,
                date: p.createdAt,
                quantity: p.quantity,
                rate: p.rate,
                cost: p.totalAmount > 0 ? p.totalAmount : parseFloat((p.quantity * p.rate).toFixed(3)),
                vendor,
                grnNumber: p.grnNumber || '—',
                lotNumber: p.lotNumber || '—',
                unit: p.unit || material.baseUnit
            };
        });

        // Also blend any historic price entries from material.priceHistory not covered
        if (material.priceHistory && material.priceHistory.length > 0) {
            material.priceHistory.forEach(ph => {
                const exists = purchaseHistory.some(p => p.grnNumber && ph.grnNumber && p.grnNumber === ph.grnNumber);
                if (!exists && ph.rate) {
                    purchaseHistory.push({
                        _id: ph._id || Math.random().toString(),
                        date: ph.date || new Date(),
                        quantity: 0,
                        rate: ph.rate,
                        cost: 0,
                        vendor: ph.vendor || material.preferredSupplier || '—',
                        grnNumber: ph.grnNumber || '—',
                        lotNumber: '—',
                        unit: material.baseUnit
                    });
                }
            });
            purchaseHistory.sort((a, b) => new Date(b.date) - new Date(a.date));
        }

        // 3. Usage Records -> date, recipe name, opening balance - used qty, closing balance
        const issues = await MaterialIssue.find({
            $or: [
                { 'items.rawMaterial': material._id },
                { 'items.materialName': { $regex: `^${escapeRegex(material.name.trim())}$`, $options: 'i' } }
            ]
        }).sort({ createdAt: -1 }).limit(100);

        const usageMap = new Map();
        issues.forEach(iss => {
            const it = (iss.items || []).find(item =>
                (item.rawMaterial && String(item.rawMaterial) === String(material._id)) ||
                (item.materialName && item.materialName.toLowerCase() === material.name.toLowerCase())
            );
            if (it) {
                const usedQty = Number(it.actualIssuedQty) || 0;
                let openBal = it.openingStock;
                let closeBal = it.closingStock;
                if ((openBal === undefined || openBal === null) && closeBal !== undefined && closeBal !== null) {
                    openBal = closeBal + usedQty;
                }
                if ((closeBal === undefined || closeBal === null) && openBal !== undefined && openBal !== null) {
                    closeBal = Math.max(0, openBal - usedQty);
                }

                const record = {
                    _id: iss._id,
                    issueNumber: iss.issueNumber,
                    date: iss.issueDate || iss.createdAt,
                    recipeName: iss.productName || 'Recipe Issue',
                    batches: iss.batches || 1,
                    openingBalance: openBal,
                    usedQty: usedQty,
                    closingBalance: closeBal,
                    unit: it.unit || material.baseUnit
                };
                usageMap.set(String(iss._id), record);
            }
        });

        // Supplement from StockLedger for any KITCHEN_ISSUE or adjustments
        const ledgerUsages = await StockLedger.find({
            rawMaterial: material._id,
            transactionType: { $in: ['KITCHEN_ISSUE', 'WRITE_OFF', 'ADJUSTMENT'] }
        }).sort({ createdAt: -1 }).limit(100);

        ledgerUsages.forEach(lu => {
            const matchingIssue = Array.from(usageMap.values()).find(u => u.issueNumber === lu.referenceId);
            if (!matchingIssue) {
                const usedQty = Math.abs(Number(lu.quantity) || 0);
                const closeBal = Number(lu.balanceAfter) || 0;
                const openBal = closeBal + usedQty;

                let recipeName = 'Kitchen Issue';
                if (lu.reason) {
                    const mMatch = lu.reason.match(/of\s+([^(]+)/i);
                    if (mMatch) {
                        recipeName = mMatch[1].trim();
                    } else {
                        recipeName = lu.reason;
                    }
                }

                usageMap.set(String(lu._id), {
                    _id: lu._id,
                    issueNumber: lu.referenceId || 'ISS-MANUAL',
                    date: lu.createdAt,
                    recipeName,
                    batches: 1,
                    openingBalance: openBal,
                    usedQty,
                    closingBalance: closeBal,
                    unit: lu.unit || material.baseUnit
                });
            }
        });

        const usageRecords = Array.from(usageMap.values()).sort((a, b) => new Date(b.date) - new Date(a.date));

        res.status(200).json({
            success: true,
            data: {
                ...ensureDocVariants(material.toObject()),
                recentTransactions,
                activeLots,
                purchaseHistory,
                usageRecords
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.createRawMaterial = async (req, res) => {
    try {
        const {
            name,
            code,
            storageType,
            baseUnit,
            unitWeightKg,
            unitWeightVariants,
            currentStock,
            minSafetyStock,
            leadTimeDays,
            packSize,
            preferredSupplier,
            lastPurchaseRate
        } = req.body;

        const existing = await RawMaterial.findOne({ name: name.trim() });
        if (existing) {
            return res.status(400).json({ success: false, message: `Raw material "${name}" already exists` });
        }

        const normalizedBaseUnit = normalizeUnit(baseUnit);
        const normalizedWeights = normalizeWeightVariants(unitWeightVariants, unitWeightKg, normalizedBaseUnit);

        const material = await RawMaterial.create({
            name: name.trim(),
            code: code ? code.trim().toUpperCase() : undefined,
            storageType: storageType || 'Ambient',
            baseUnit: normalizedBaseUnit,
            unitWeightKg: normalizedWeights.unitWeightKg,
            unitWeightVariants: normalizedWeights.unitWeightVariants,
            currentStock: Number(currentStock) || 0,
            minSafetyStock: Number(minSafetyStock) || 0,
            leadTimeDays: Number(leadTimeDays) || 1,
            packSize: Number(packSize) || 1,
            preferredSupplier: preferredSupplier || '',
            lastPurchaseRate: Number(lastPurchaseRate) || 0,
            earliestExpiryDate: req.body.earliestExpiryDate ? parseDateSafe(req.body.earliestExpiryDate) : undefined
        });

        // If initial opening stock was provided during creation, record ledger entry
        if (Number(currentStock) > 0) {
            await StockLedger.create({
                rawMaterial: material._id,
                materialName: material.name,
                transactionType: 'OPENING',
                quantity: Number(currentStock),
                balanceAfter: Number(currentStock),
                unit: material.baseUnit,
                unitWeightKg: material.unitWeightKg,
                rate: Number(lastPurchaseRate) || 0,
                totalAmount: (Number(currentStock) * (Number(lastPurchaseRate) || 0)),
                storageType: material.storageType,
                reason: 'Initial master creation'
            });
        }

        res.status(201).json({ success: true, data: ensureDocVariants(material.toObject()) });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateRawMaterial = async (req, res) => {
    try {
        const existingMat = await RawMaterial.findById(req.params.id);
        if (!existingMat) {
            return res.status(404).json({ success: false, message: 'Raw material not found' });
        }

        const targetBaseUnit = req.body.baseUnit ? normalizeUnit(req.body.baseUnit) : existingMat.baseUnit;
        req.body.baseUnit = targetBaseUnit;

        if (isStandardBaseUnit(targetBaseUnit)) {
            req.body.unitWeightKg = null;
            req.body.unitWeightVariants = [];
        } else if (req.body.unitWeightVariants !== undefined || req.body.unitWeightKg !== undefined) {
            const normalizedWeights = normalizeWeightVariants(
                req.body.unitWeightVariants !== undefined ? req.body.unitWeightVariants : existingMat.unitWeightVariants,
                req.body.unitWeightKg,
                targetBaseUnit
            );
            req.body.unitWeightVariants = normalizedWeights.unitWeightVariants;
            req.body.unitWeightKg =
                req.body.unitWeightKg !== undefined && Number(req.body.unitWeightKg) > 0
                    ? Number(req.body.unitWeightKg)
                    : normalizedWeights.unitWeightKg;
        }

        const material = await RawMaterial.findByIdAndUpdate(req.params.id, req.body, {
            new: true,
            runValidators: true
        });
        res.status(200).json({ success: true, data: ensureDocVariants(material.toObject()) });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 2. RECIPE CONTROLLER
// ==========================================

exports.getRecipes = async (req, res) => {
    try {
        // Ensure all recipes in DB have ingredient units set to 'kg'
        await Recipe.updateMany(
            { 'ingredients.unit': { $ne: 'kg' } },
            { $set: { 'ingredients.$[].unit': 'kg' } }
        );

        const { buyerName, search } = req.query;
        let query = { isActive: { $ne: false } };
        if (buyerName && buyerName !== 'ALL') {
            query.buyerName = buyerName;
        }
        if (search) {
            query.$or = [
                { productName: { $regex: search, $options: 'i' } },
                { buyerName: { $regex: search, $options: 'i' } }
            ];
        }
        const recipes = await Recipe.find(query).sort({ buyerName: 1, productName: 1 });
        const allBuyers = await Recipe.distinct('buyerName', { isActive: { $ne: false } });
        res.status(200).json({ success: true, count: recipes.length, buyers: allBuyers, data: recipes });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getRecipeById = async (req, res) => {
    try {
        const recipe = await Recipe.findById(req.params.id);
        if (!recipe) {
            return res.status(404).json({ success: false, message: 'Recipe not found' });
        }
        let modified = false;
        (recipe.ingredients || []).forEach((ing) => {
            if (ing.unit !== 'kg') {
                ing.unit = 'kg';
                modified = true;
            }
        });
        if (modified) await recipe.save();
        res.status(200).json({ success: true, data: recipe });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.createRecipe = async (req, res) => {
    try {
        const { buyerName, productName, nominalBatchYieldPouches, batchCookedWeightKg, packSizes, ingredients } = req.body;
        const bName = (buyerName || 'General').trim();
        const pName = (productName || '').trim();

        if (!pName) {
            return res.status(400).json({ success: false, message: 'Product name is required' });
        }

        const existing = await Recipe.findOne({ buyerName: bName, productName: pName });
        if (existing) {
            return res.status(400).json({ success: false, message: `Recipe for "${pName}" under buyer "${bName}" already exists` });
        }

        const cookedWeight = parseFloat(Number(batchCookedWeightKg || 0).toFixed(4));
        let normalizedPackSizes = [];
        if (Array.isArray(packSizes)) {
            normalizedPackSizes = packSizes.map(p => {
                const n = parseFloat(p) || 0;
                return n > 5 ? parseFloat((n / 1000).toFixed(4)) : parseFloat(n.toFixed(4));
            }).filter(p => p > 0);
        }
        let pouchesPerBatch = Number(nominalBatchYieldPouches) || 250;
        if (cookedWeight > 0 && normalizedPackSizes.length > 0) {
            pouchesPerBatch = parseFloat((cookedWeight / normalizedPackSizes[0]).toFixed(3));
        }

        // Link rawMaterial IDs where available; recipe ingredient unit is always 'kg'
        const enrichedIngredients = await Promise.all(
            (ingredients || []).map(async (ing) => {
                const escapedName = escapeRegex((ing.materialName || '').trim());
                let rm = await RawMaterial.findOne({
                    name: { $regex: `^${escapedName}$`, $options: 'i' }
                });
                return {
                    ...ing,
                    rawMaterial: rm ? rm._id : undefined,
                    lossFactor: Number(ing.lossFactor) || 1.0,
                    edibleQuantity: Number(ing.edibleQuantity) || 0,
                    unit: 'kg'
                };
            })
        );

        const recipe = await Recipe.create({
            buyerName: bName,
            productName: pName,
            nominalBatchYieldPouches: pouchesPerBatch,
            batchCookedWeightKg: cookedWeight,
            packSizes: normalizedPackSizes,
            ingredients: enrichedIngredients
        });

        res.status(201).json({ success: true, data: recipe });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateRecipe = async (req, res) => {
    try {
        const { buyerName, productName, nominalBatchYieldPouches, batchCookedWeightKg, packSizes, ingredients } = req.body;
        const recipe = await Recipe.findById(req.params.id);
        if (!recipe) {
            return res.status(404).json({ success: false, message: 'Recipe not found' });
        }

        if (buyerName) recipe.buyerName = buyerName.trim();
        if (productName) recipe.productName = productName.trim();
        if (batchCookedWeightKg !== undefined) {
            recipe.batchCookedWeightKg = parseFloat(Number(batchCookedWeightKg || 0).toFixed(4));
        }
        if (packSizes !== undefined && Array.isArray(packSizes)) {
            recipe.packSizes = packSizes.map(p => {
                const n = parseFloat(p) || 0;
                return n > 5 ? parseFloat((n / 1000).toFixed(4)) : parseFloat(n.toFixed(4));
            }).filter(p => p > 0);
        }
        if (recipe.batchCookedWeightKg > 0 && recipe.packSizes && recipe.packSizes.length > 0) {
            recipe.nominalBatchYieldPouches = parseFloat((recipe.batchCookedWeightKg / recipe.packSizes[0]).toFixed(3));
        } else if (nominalBatchYieldPouches) {
            recipe.nominalBatchYieldPouches = Number(nominalBatchYieldPouches);
        }

        if (ingredients && Array.isArray(ingredients)) {
            const enrichedIngredients = await Promise.all(
                ingredients.map(async (ing) => {
                    const escapedName = escapeRegex((ing.materialName || '').trim());
                    let rm = await RawMaterial.findOne({
                        name: { $regex: `^${escapedName}$`, $options: 'i' }
                    });
                    return {
                        ...ing,
                        rawMaterial: rm ? rm._id : ing.rawMaterial,
                        lossFactor: Number(ing.lossFactor) || 1.0,
                        edibleQuantity: Number(ing.edibleQuantity) || 0,
                        unit: 'kg',
                        ingredientHistory: Array.isArray(ing.ingredientHistory)
                            ? ing.ingredientHistory.slice(0, 5)
                            : []
                    };
                })
            );
            recipe.ingredients = enrichedIngredients;
        }

        await recipe.save();
        res.status(200).json({ success: true, data: recipe });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 3. EXCEL IMPORTERS (RECIPES & OPENING STOCK)
// ==========================================

exports.importRecipesExcel = async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ success: false, message: 'Please upload an Excel file (.xlsx or .xls)' });
        }

        const isPreview = req.body.preview === 'true';
        const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
        const parsedRecipes = [];
        const errors = [];

        for (const sheetName of workbook.SheetNames) {
            const worksheet = workbook.Sheets[sheetName];
            const rawRows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

            if (!rawRows || rawRows.length < 2) continue;

            let nominalBatchYieldPouches = 250;
            let batchCookedWeightKg = 0;
            let packSizes = [];
            let explicitProductName = '';
            let headerRowIndex = -1;

            // Find nominal batch yield, cooked weight, explicit product name, pack sizes, and table headers
            for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
                const row = rawRows[i];
                for (let j = 0; j < row.length; j++) {
                    const cellVal = String(row[j]).toLowerCase();
                    if ((cellVal.includes('product') || cellVal.includes('recipe name')) && !cellVal.includes('pouch') && !cellVal.includes('yield')) {
                        if (row[j + 1] && String(row[j + 1]).trim()) {
                            explicitProductName = String(row[j + 1]).trim();
                        }
                    }
                    if (cellVal.includes('nominal') || cellVal.includes('yield (pouch') || cellVal.includes('pouches per batch') || cellVal.includes('pouches/batch')) {
                        const val = parseFloat(row[j + 1]);
                        if (!isNaN(val) && val > 0) nominalBatchYieldPouches = val;
                    }
                    if (cellVal.includes('cooked weight') || cellVal.includes('batch weight') || cellVal.includes('total yield') || cellVal.includes('cooked yield') || cellVal.includes('batch yield (kg)')) {
                        const rawVal = row[j + 1] !== '' ? row[j + 1] : row[j];
                        const match = String(rawVal).match(/[\d.]+/);
                        if (match) {
                            const val = parseFloat(match[0]);
                            if (!isNaN(val) && val > 0) batchCookedWeightKg = val;
                        }
                    }
                    if (cellVal.includes('pack size') || cellVal.includes('pouch size') || cellVal.includes('package size')) {
                        const rawVal = String(row[j + 1] || '');
                        const sizes = rawVal.split(/[,/|]/).map(s => {
                            const m = s.match(/[\d.]+/);
                            if (!m) return null;
                            const n = parseFloat(m[0]);
                            return n > 5 ? parseFloat((n / 1000).toFixed(4)) : parseFloat(n.toFixed(4));
                        }).filter(Boolean);
                        if (sizes.length > 0) {
                            packSizes = sizes;
                        }
                    }
                    if (cellVal.includes('ingredient') || cellVal.includes('material') || cellVal.includes('s. no.') || cellVal.includes('s.no')) {
                        headerRowIndex = i;
                    }
                }
                if (headerRowIndex !== -1) break;
            }

            if (headerRowIndex === -1) {
                // If not found in first 10, search all
                for (let i = 0; i < rawRows.length; i++) {
                    const row = rawRows[i];
                    if (row.some(c => {
                        const str = String(c).toLowerCase();
                        return str.includes('ingredient') || str.includes('material') || str.includes('description');
                    })) {
                        headerRowIndex = i;
                        break;
                    }
                }
            }

            if (headerRowIndex === -1) {
                errors.push(`Sheet "${sheetName}": Could not find ingredient table header`);
                continue;
            }

            const headerRow = rawRows[headerRowIndex].map(h => String(h).trim().toLowerCase());
            const nameIdx = headerRow.findIndex(h =>
                h.includes('ingredient') ||
                h.includes('material') ||
                h.includes('item') ||
                h.includes('description')
            );
            const codeIdx = headerRow.findIndex(h => h.includes('code'));
            const qtyIdx = headerRow.findIndex(h =>
                h.includes('base quantity') ||
                h.includes('edible') ||
                h.includes('qty') ||
                h.includes('quantity')
            );
            const unitIdx = headerRow.findIndex(h => h.includes('unit') || h.includes('uom'));
            const factorIdx = headerRow.findIndex(h =>
                h.includes('loss factor') ||
                h.includes('factor') ||
                h.includes('loss') ||
                h.includes('peeling')
            );
            const formulaIdx = headerRow.findIndex(h =>
                h.includes('quantity ×') ||
                h.includes('quantity *') ||
                h.includes('formula') ||
                h.includes('gross')
            );
            const storageIdx = headerRow.findIndex(h => h.includes('storage') || h.includes('type') || h.includes('temp'));
            const notesIdx = headerRow.findIndex(h => h.includes('note') || h.includes('stage') || h.includes('process'));

            const ingredients = [];

            for (let i = headerRowIndex + 1; i < rawRows.length; i++) {
                const row = rawRows[i];
                if (!row || row.length === 0) continue;

                const materialName = nameIdx !== -1 && row[nameIdx] ? String(row[nameIdx]).trim() : '';
                if (!materialName) continue; // skip blank rows

                // Skip footnote / rule / summary rows
                if (
                    /^(rule|note|total|remark|summary)/i.test(materialName) ||
                    /^(rule|note)/i.test(String(row[0]).trim())
                ) {
                    continue;
                }

                const materialCode = codeIdx !== -1 && row[codeIdx] ? String(row[codeIdx]).trim() : '';
                let edibleQty = qtyIdx !== -1 ? parseFloat(row[qtyIdx]) : 0;
                if (isNaN(edibleQty)) edibleQty = 0;

                const unit = 'kg';
                let lossFactor = factorIdx !== -1 ? parseFloat(row[factorIdx]) : 1.0;
                if (isNaN(lossFactor) || lossFactor <= 0) lossFactor = 1.0;

                // If loss factor is default (1.0) and there's a formula column like "0.442*1.01", extract multiplier
                if (lossFactor === 1.0 && formulaIdx !== -1 && row[formulaIdx]) {
                    const match = String(row[formulaIdx]).match(/[*xX]\s*([\d.]+)/);
                    if (match && parseFloat(match[1]) > 0) {
                        lossFactor = parseFloat(match[1]);
                    }
                }

                let storageType = storageIdx !== -1 && row[storageIdx] ? String(row[storageIdx]).trim() : 'Ambient';
                if (!['Cold', 'Ambient'].includes(storageType)) {
                    storageType = /cold|chill|dairy|veg/i.test(storageType) ? 'Cold' : 'Ambient';
                }
                const notes = notesIdx !== -1 && row[notesIdx] ? String(row[notesIdx]).trim() : '';

                ingredients.push({
                    materialName,
                    materialCode,
                    edibleQuantity: edibleQty,
                    unit,
                    lossFactor: lossFactor > 0 ? lossFactor : 1.0,
                    storageType,
                    notes
                });
            }

            let recipeProductName = explicitProductName;
            if (!recipeProductName) {
                const isGenericSheet = /^(ingredients|sheet\s*\d+|recipe\s*\d*)$/i.test(sheetName.trim());
                if (!isGenericSheet) {
                    recipeProductName = sheetName.trim();
                } else {
                    const originalName = req.file.originalname ? req.file.originalname.replace(/\.[^/.]+$/, '').trim() : '';
                    recipeProductName = originalName || sheetName.trim();
                }
            }

            if (ingredients.length > 0) {
                if (batchCookedWeightKg > 0 && packSizes.length > 0) {
                    nominalBatchYieldPouches = parseFloat((batchCookedWeightKg / packSizes[0]).toFixed(3));
                }
                parsedRecipes.push({
                    productName: recipeProductName,
                    nominalBatchYieldPouches,
                    batchCookedWeightKg,
                    packSizes,
                    ingredientCount: ingredients.length,
                    ingredients
                });
            }
        }

        if (isPreview) {
            return res.status(200).json({
                success: true,
                mode: 'preview',
                totalSheets: workbook.SheetNames.length,
                parsedCount: parsedRecipes.length,
                recipes: parsedRecipes,
                errors
            });
        }

        // Commit to database
        let recipesToSave = parsedRecipes;
        if (req.body.recipes) {
            try {
                const customList = typeof req.body.recipes === 'string' ? JSON.parse(req.body.recipes) : req.body.recipes;
                if (Array.isArray(customList) && customList.length > 0) {
                    recipesToSave = customList;
                }
            } catch (e) {}
        }

        const savedRecipes = [];
        for (const rec of recipesToSave) {
            const enrichedIngredients = [];

            for (const ing of rec.ingredients) {
                // Find or create RawMaterial record
                const escapedName = escapeRegex(ing.materialName.trim());
                let rawMat = await RawMaterial.findOne({
                    name: { $regex: `^${escapedName}$`, $options: 'i' }
                });

                if (!rawMat) {
                    rawMat = await RawMaterial.create({
                        name: ing.materialName,
                        code: ing.materialCode ? ing.materialCode.toUpperCase() : undefined,
                        storageType: ing.storageType,
                        baseUnit: ing.unit === 'g' || ing.unit === 'kg' ? 'kg' : (ing.unit === 'ml' || ing.unit === 'L' ? 'L' : ing.unit)
                    });
                }

                enrichedIngredients.push({
                    rawMaterial: rawMat._id,
                    materialName: ing.materialName,
                    materialCode: ing.materialCode || rawMat.code || '',
                    edibleQuantity: ing.edibleQuantity,
                    unit: 'kg',
                    lossFactor: ing.lossFactor,
                    storageType: ing.storageType,
                    notes: ing.notes
                });
            }

            const recipe = await Recipe.findOneAndUpdate(
                { productName: rec.productName },
                {
                    productName: rec.productName,
                    nominalBatchYieldPouches: rec.nominalBatchYieldPouches,
                    batchCookedWeightKg: rec.batchCookedWeightKg,
                    ...(rec.packSizes && rec.packSizes.length > 0 ? { packSizes: rec.packSizes } : {}),
                    ingredients: enrichedIngredients,
                    isActive: true
                },
                { upsert: true, new: true }
            );

            savedRecipes.push(recipe);
        }

        res.status(200).json({
            success: true,
            mode: 'committed',
            message: `Successfully imported ${savedRecipes.length} recipes`,
            count: savedRecipes.length,
            data: savedRecipes,
            errors
        });
    } catch (err) {
        console.error('Recipe Excel Import Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.importOpeningStockExcel = async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ success: false, message: 'Please upload an Excel file (.xlsx or .xls)' });
        }

        const isPreview = req.body.preview === 'true';
        const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rawRows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

        if (!rawRows || rawRows.length < 2) {
            return res.status(400).json({ success: false, message: 'The uploaded file appears to be empty' });
        }

        let headerRowIndex = -1;
        for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
            const row = rawRows[i];
            if (row.some(c => String(c).toLowerCase().includes('material') || String(c).toLowerCase().includes('item') || String(c).toLowerCase().includes('ingredient'))) {
                headerRowIndex = i;
                break;
            }
        }

        if (headerRowIndex === -1) {
            return res.status(400).json({ success: false, message: 'Could not find header row containing Material/Item Name' });
        }

        const headers = rawRows[headerRowIndex].map(h => String(h).trim().toLowerCase());
        const nameIdx = headers.findIndex(h => h.includes('material') || h.includes('item') || h.includes('name'));
        const codeIdx = headers.findIndex(h => h.includes('code'));
        const storageIdx = headers.findIndex(h => h.includes('storage') || h.includes('type'));
        const stockIdx = headers.findIndex(h => h.includes('opening') || h.includes('balance') || h.includes('stock') || h.includes('qty'));
        const unitIdx = headers.findIndex(h => h.includes('unit') || h.includes('uom'));
        const rateIdx = headers.findIndex(h => h.includes('rate') || h.includes('price') || h.includes('cost'));
        const expiryIdx = headers.findIndex(h => h.includes('expiry') || h.includes('exp'));
        const leadIdx = headers.findIndex(h => h.includes('lead') || h.includes('time'));
        const safetyIdx = headers.findIndex(h => h.includes('safety') || h.includes('min'));
        const bagIdx = headers.findIndex(h => h.includes('bag') || h.includes('pack') || h.includes('commercial'));
        const supplierIdx = headers.findIndex(h => h.includes('supplier') || h.includes('vendor'));

        const parsedItems = [];
        for (let i = headerRowIndex + 1; i < rawRows.length; i++) {
            const row = rawRows[i];
            if (!row || row.length === 0) continue;

            const name = nameIdx !== -1 && row[nameIdx] ? String(row[nameIdx]).trim() : '';
            if (!name) continue;

            const code = codeIdx !== -1 && row[codeIdx] ? String(row[codeIdx]).trim() : '';
            let storageType = storageIdx !== -1 && row[storageIdx] ? String(row[storageIdx]).trim() : 'Ambient';
            if (!['Cold', 'Ambient'].includes(storageType)) {
                storageType = /cold|chill|dairy|veg/i.test(storageType) ? 'Cold' : 'Ambient';
            }

            const openingStock = stockIdx !== -1 ? parseFloat(row[stockIdx]) || 0 : 0;
            const unit = unitIdx !== -1 && row[unitIdx] ? normalizeUnit(row[unitIdx]) : 'kg';
            const rate = rateIdx !== -1 ? parseFloat(row[rateIdx]) || 0 : 0;
            const expiryDate = expiryIdx !== -1 ? parseExcelDate(row[expiryIdx]) : null;
            const leadTimeDays = leadIdx !== -1 ? parseFloat(row[leadIdx]) || 1 : 1;
            const minSafetyStock = safetyIdx !== -1 ? parseFloat(row[safetyIdx]) || 0 : 0;
            const packSize = bagIdx !== -1 ? parseFloat(row[bagIdx]) || 1 : 1;
            const preferredSupplier = supplierIdx !== -1 && row[supplierIdx] ? String(row[supplierIdx]).trim() : '';

            parsedItems.push({
                name,
                code,
                storageType,
                openingStock,
                unit,
                rate,
                expiryDate,
                leadTimeDays,
                minSafetyStock,
                packSize,
                preferredSupplier
            });
        }

        if (isPreview) {
            return res.status(200).json({
                success: true,
                mode: 'preview',
                count: parsedItems.length,
                data: parsedItems
            });
        }

        // Commit to database: Update RawMaterial and create StockLedger entries
        const committed = [];
        for (const item of parsedItems) {
            const escapedName = escapeRegex(item.name.trim());
            let rawMat = await RawMaterial.findOne({
                name: { $regex: `^${escapedName}$`, $options: 'i' }
            });

            if (!rawMat) {
                rawMat = await RawMaterial.create({
                    name: item.name.trim(),
                    code: item.code ? item.code.toUpperCase() : undefined,
                    storageType: item.storageType,
                    baseUnit: item.unit,
                    currentStock: item.openingStock,
                    minSafetyStock: item.minSafetyStock,
                    leadTimeDays: item.leadTimeDays,
                    packSize: item.packSize,
                    preferredSupplier: item.preferredSupplier,
                    lastPurchaseRate: item.rate,
                    averagePurchaseRate: item.rate,
                    earliestExpiryDate: item.expiryDate || undefined,
                    priceHistory: item.rate > 0 ? [{ rate: item.rate, date: new Date(), vendor: item.preferredSupplier }] : []
                });
            } else {
                rawMat.currentStock = item.openingStock;
                rawMat.storageType = item.storageType;
                rawMat.baseUnit = item.unit;
                if (item.expiryDate) {
                    if (!rawMat.earliestExpiryDate || new Date(item.expiryDate) < new Date(rawMat.earliestExpiryDate)) {
                        rawMat.earliestExpiryDate = item.expiryDate;
                    }
                }
                if (item.code) rawMat.code = item.code.toUpperCase();
                if (item.minSafetyStock > 0) rawMat.minSafetyStock = item.minSafetyStock;
                if (item.leadTimeDays > 0) rawMat.leadTimeDays = item.leadTimeDays;
                if (item.packSize > 0) rawMat.packSize = item.packSize;
                if (item.preferredSupplier) rawMat.preferredSupplier = item.preferredSupplier;
                if (item.rate > 0) {
                    rawMat.lastPurchaseRate = item.rate;
                    rawMat.averagePurchaseRate = item.rate;
                    rawMat.priceHistory.push({ rate: item.rate, date: new Date(), vendor: item.preferredSupplier });
                }
                await rawMat.save();
            }

            // Create ledger entry
            const ledgerEntry = await StockLedger.create({
                rawMaterial: rawMat._id,
                materialName: rawMat.name,
                transactionType: 'OPENING',
                quantity: item.openingStock,
                balanceAfter: item.openingStock,
                unit: item.unit,
                rate: item.rate,
                totalAmount: item.openingStock * item.rate,
                storageType: item.storageType,
                vendor: item.preferredSupplier || 'Opening Stock',
                expiryDate: item.expiryDate || undefined,
                reason: 'Day-1 Opening Stock Import'
            });

            committed.push({ rawMat, ledgerEntry });
        }

        res.status(200).json({
            success: true,
            mode: 'committed',
            message: `Successfully onboarded opening stock for ${committed.length} materials`,
            count: committed.length,
            data: committed
        });
    } catch (err) {
        console.error('Opening Stock Excel Import Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 4. STOCK LEDGER & ADJUSTMENTS
// ==========================================

exports.getStockLedger = async (req, res) => {
    try {
        const { rawMaterialId, transactionType, storageType, limit = 50, page = 1 } = req.query;
        let query = {};

        if (rawMaterialId) query.rawMaterial = rawMaterialId;
        if (transactionType) query.transactionType = transactionType;
        if (storageType) query.storageType = storageType;

        const skip = (Number(page) - 1) * Number(limit);
        const entries = await StockLedger.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(Number(limit))
            .populate('rawMaterial', 'name code baseUnit storageType unitWeightKg unitWeightVariants');

        const total = await StockLedger.countDocuments(query);

        res.status(200).json({
            success: true,
            count: entries.length,
            total,
            page: Number(page),
            pages: Math.ceil(total / Number(limit)),
            data: entries
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.recordAdjustment = async (req, res) => {
    try {
        const { items, reason: globalReason, createdBy } = req.body;

        // Support both multi-row { items: [...] } and legacy single-item payload
        const rows = Array.isArray(items) && items.length > 0
            ? items
            : [
                {
                    rawMaterialId: req.body.rawMaterialId,
                    adjustmentType: req.body.adjustmentType,
                    quantity: req.body.quantity,
                    unitWeightKg: req.body.unitWeightKg,
                    reason: req.body.reason
                }
            ];

        const validatedRows = [];
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (!row.rawMaterialId) {
                return res.status(400).json({
                    success: false,
                    message: `Row #${i + 1}: Please select a raw material`
                });
            }
            const qtyNum = Number(row.quantity);
            if (isNaN(qtyNum) || qtyNum === 0) {
                return res.status(400).json({
                    success: false,
                    message: `Row #${i + 1}: Valid non-zero quantity is required`
                });
            }
            validatedRows.push({
                rawMaterialId: row.rawMaterialId,
                adjustmentType: row.adjustmentType || req.body.adjustmentType || 'WRITE_OFF',
                qtyNum,
                unitWeightKg: row.unitWeightKg,
                reason: (row.reason && String(row.reason).trim()) || (globalReason && String(globalReason).trim()) || 'Manual stock adjustment'
            });
        }

        const results = [];
        for (const item of validatedRows) {
            const rawMat = await RawMaterial.findById(item.rawMaterialId);
            if (!rawMat) {
                return res.status(404).json({
                    success: false,
                    message: 'Raw material not found'
                });
            }

            // adjustmentType: 'WRITE_OFF' (deduction) or 'AUDIT_CORRECTION' (can be + or -)
            const delta = item.adjustmentType === 'WRITE_OFF' ? -Math.abs(item.qtyNum) : item.qtyNum;
            const newBalance = Math.max(0, rawMat.currentStock + delta);

            rawMat.currentStock = newBalance;
            await rawMat.save();

            const selectedWeightKg =
                item.unitWeightKg !== undefined && item.unitWeightKg !== '' && Number(item.unitWeightKg) > 0
                    ? Number(item.unitWeightKg)
                    : rawMat.unitWeightKg || null;

            const ledgerEntry = await StockLedger.create({
                rawMaterial: rawMat._id,
                materialName: rawMat.name,
                transactionType: item.adjustmentType === 'WRITE_OFF' ? 'WRITE_OFF' : 'ADJUSTMENT',
                quantity: delta,
                balanceAfter: newBalance,
                unit: rawMat.baseUnit,
                unitWeightKg: selectedWeightKg,
                rate: rawMat.lastPurchaseRate,
                totalAmount: Math.abs(delta) * rawMat.lastPurchaseRate,
                storageType: rawMat.storageType,
                reason: item.reason,
                createdBy: createdBy || 'Admin'
            });

            results.push({
                material: ensureDocVariants(rawMat.toObject()),
                ledger: ledgerEntry
            });
        }

        res.status(200).json({
            success: true,
            message: `Stock adjustment recorded successfully for ${results.length} item(s)`,
            data: results.length === 1 ? results[0] : results,
            results
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 5. GOODS RECEIPT NOTE (GRN) & PRICE TRENDS
// ==========================================

const getUnitConversionFactor = (fromUnit, toUnit, unitWeightKg) => {
    const f = String(fromUnit || '').trim().toLowerCase();
    const t = String(toUnit || '').trim().toLowerCase();
    if (!f || !t || f === t) return 1;

    const getStdKgScale = (u) => {
        if (['kg', 'kgs', 'l', 'ltr', 'litre', 'liter'].includes(u)) return 1;
        if (['g', 'gm', 'gms', 'ml'].includes(u)) return 0.001;
        return null;
    };

    const fStd = getStdKgScale(f);
    const tStd = getStdKgScale(t);

    if (fStd !== null && tStd !== null) {
        return fStd / tStd;
    }

    const wt = Number(unitWeightKg) || 0;
    if (wt <= 0) return null;

    if (fStd === null && tStd !== null) {
        // Container unit -> kg/g/L/ml
        return wt / tStd;
    }
    if (fStd !== null && tStd === null) {
        // kg/g/L/ml -> container unit
        return fStd / wt;
    }
    return 1;
};

exports.recordGRN = async (req, res) => {
    try {
        const { grnNumber, vendorInvoiceNumber, vendorName, receivedDate, items } = req.body;

        const cleanGrn = String(grnNumber || '').trim();
        if (!cleanGrn) {
            return res.status(400).json({ success: false, message: 'GRN Number is required' });
        }

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'GRN must contain at least one item' });
        }

        const date = receivedDate ? parseDateSafe(receivedDate) : new Date();
        const autoGrn = cleanGrn;
        const processedItems = [];

        for (const item of items) {
            const rawMat = await RawMaterial.findById(item.rawMaterialId);
            if (!rawMat) continue;

            const rawQty = Number(item.quantityReceived) || 0;
            const rawRate = Number(item.purchaseRate) || 0;
            if (rawQty <= 0) continue;

            let itemVariantWeightKg =
                item.unitWeightKg !== undefined && item.unitWeightKg !== null && item.unitWeightKg !== '' && Number(item.unitWeightKg) > 0
                    ? parseFloat(Number(item.unitWeightKg).toFixed(4))
                    : rawMat.unitWeightKg || (Array.isArray(rawMat.unitWeightVariants) && Number(rawMat.unitWeightVariants[0]) > 0 ? Number(rawMat.unitWeightVariants[0]) : null);

            const qtyUnit = item.quantityUnit ? String(item.quantityUnit).trim() : rawMat.baseUnit;
            const rateUnit = item.rateUnit ? String(item.rateUnit).trim() : rawMat.baseUnit;
            const isTotalRate = rateUnit.toLowerCase() === 'total';

            const qtyFactor = getUnitConversionFactor(qtyUnit, rawMat.baseUnit, itemVariantWeightKg);
            if (qtyFactor === null) {
                return res.status(400).json({
                    success: false,
                    message: `Please specify kg weight per ${isStandardBaseUnit(qtyUnit) ? rawMat.baseUnit : qtyUnit} for ${rawMat.name}`
                });
            }

            const qty = parseFloat((rawQty * qtyFactor).toFixed(4));
            if (qty <= 0) continue;

            let rate = 0;
            let totalAmount = 0;
            if (isTotalRate) {
                totalAmount = parseFloat(rawRate.toFixed(2));
                rate = parseFloat((rawRate / qty).toFixed(4));
            } else {
                const rateFactor = getUnitConversionFactor(rateUnit, rawMat.baseUnit, itemVariantWeightKg);
                if (rateFactor === null) {
                    return res.status(400).json({
                        success: false,
                        message: `Please specify kg weight per ${isStandardBaseUnit(rateUnit) ? rawMat.baseUnit : rateUnit} for ${rawMat.name}`
                    });
                }
                rate = parseFloat((rawRate / rateFactor).toFixed(4));
                totalAmount = parseFloat((qty * rate).toFixed(2));
            }

            const newStock = parseFloat((rawMat.currentStock + qty).toFixed(4));
            rawMat.currentStock = newStock;
            rawMat.lastPurchaseRate = rate;

            if (itemVariantWeightKg && !isStandardBaseUnit(rawMat.baseUnit)) {
                const existingVariants = Array.isArray(rawMat.unitWeightVariants)
                    ? rawMat.unitWeightVariants.map(Number).filter(n => !isNaN(n) && n > 0)
                    : [];
                if (rawMat.unitWeightKg && !existingVariants.includes(Number(rawMat.unitWeightKg))) {
                    existingVariants.push(Number(rawMat.unitWeightKg));
                }
                if (!existingVariants.includes(itemVariantWeightKg)) {
                    existingVariants.push(itemVariantWeightKg);
                }
                rawMat.unitWeightVariants = existingVariants;
                if (!rawMat.unitWeightKg) {
                    rawMat.unitWeightKg = itemVariantWeightKg;
                }
            }

            if (item.expiryDate) {
                const itemExp = parseDateSafe(item.expiryDate);
                if (!rawMat.earliestExpiryDate || itemExp < new Date(rawMat.earliestExpiryDate)) {
                    rawMat.earliestExpiryDate = itemExp;
                }
            }

            // Update moving average rate
            if (rawMat.averagePurchaseRate > 0) {
                rawMat.averagePurchaseRate = parseFloat(((rawMat.averagePurchaseRate + rate) / 2).toFixed(3));
            } else {
                rawMat.averagePurchaseRate = rate;
            }

            rawMat.priceHistory.push({
                date,
                rate,
                grnNumber: autoGrn,
                vendor: vendorName || item.vendorName || ''
            });

            await rawMat.save();

            const unitNote = isTotalRate
                ? ` (${rawQty} ${qtyUnit} for ₹${rawRate} total)`
                : qtyUnit.toLowerCase() !== String(rawMat.baseUnit || '').toLowerCase() ||
                  rateUnit.toLowerCase() !== String(rawMat.baseUnit || '').toLowerCase()
                ? ` (${rawQty} ${qtyUnit} @ ₹${rawRate}/${rateUnit})`
                : '';

            const ledger = await StockLedger.create({
                rawMaterial: rawMat._id,
                materialName: rawMat.name,
                transactionType: 'GRN',
                quantity: qty,
                remainingQuantity: qty,
                balanceAfter: newStock,
                unit: rawMat.baseUnit,
                enteredUnit: normalizeUnit(qtyUnit),
                enteredQuantity: rawQty,
                unitWeightKg: itemVariantWeightKg,
                rate: rate,
                totalAmount: totalAmount,
                grnNumber: autoGrn,
                vendor: vendorName || item.vendorName || '',
                lotNumber: item.lotNumber || `LOT-${autoGrn}`,
                expiryDate: item.expiryDate ? parseDateSafe(item.expiryDate) : undefined,
                storageType: rawMat.storageType,
                referenceId: vendorInvoiceNumber || '',
                reason: `GRN from ${vendorName || 'Supplier'}${unitNote}`,
                createdBy: req.body.createdBy || 'Store Manager',
                createdAt: date
            });

            processedItems.push({ rawMat: ensureDocVariants(rawMat.toObject()), ledger });
        }

        res.status(201).json({
            success: true,
            message: `GRN ${autoGrn} recorded successfully for ${processedItems.length} items`,
            grnNumber: autoGrn,
            data: processedItems
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateGRN = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            quantity,
            rate,
            lotNumber,
            expiryDate,
            receivedDate,
            vendor,
            reason,
            grnNumber,
            rawMaterialId,
            unitWeightKg
        } = req.body;

        const entry = await StockLedger.findById(id);
        if (!entry) {
            return res.status(404).json({ success: false, message: 'GRN audit trail entry not found' });
        }

        if (grnNumber !== undefined && !String(grnNumber).trim()) {
            return res.status(400).json({ success: false, message: 'GRN Number is required' });
        }

        const oldQty = Number(entry.quantity) || 0;
        const newQty = quantity !== undefined ? Number(quantity) : oldQty;
        const newRate = rate !== undefined ? Number(rate) : (Number(entry.rate) || 0);

        const currentMatId = String(entry.rawMaterial?._id || entry.rawMaterial);
        const targetMatId = rawMaterialId ? String(rawMaterialId) : currentMatId;
        const isMaterialChanged = targetMatId && targetMatId !== currentMatId;

        if (isMaterialChanged) {
            // 1. Revert stock from old material
            if (currentMatId) {
                const oldMat = await RawMaterial.findById(currentMatId);
                if (oldMat) {
                    oldMat.currentStock = Math.max(0, (oldMat.currentStock || 0) - oldQty);
                    if (entry.grnNumber && Array.isArray(oldMat.priceHistory)) {
                        oldMat.priceHistory = oldMat.priceHistory.filter(p => p.grnNumber !== entry.grnNumber);
                    }
                    await oldMat.save();
                }
            }
            // 2. Add stock to new material
            const newMat = await RawMaterial.findById(targetMatId);
            if (!newMat) {
                return res.status(404).json({ success: false, message: 'Selected new raw material not found' });
            }
            newMat.currentStock = (newMat.currentStock || 0) + newQty;
            newMat.lastPurchaseRate = newRate;
            if (entry.grnNumber) {
                newMat.priceHistory.push({
                    date: entry.createdAt || new Date(),
                    rate: newRate,
                    grnNumber: grnNumber || entry.grnNumber,
                    vendor: vendor || entry.vendor || ''
                });
            }
            await newMat.save();

            entry.rawMaterial = newMat._id;
            entry.materialName = newMat.name;
            entry.unit = newMat.baseUnit;
            entry.storageType = newMat.storageType;
            entry.balanceAfter = newMat.currentStock;
        } else {
            // Same raw material: adjust stock difference
            if (currentMatId) {
                const rawMat = await RawMaterial.findById(currentMatId);
                if (rawMat) {
                    const diff = newQty - oldQty;
                    rawMat.currentStock = Math.max(0, (rawMat.currentStock || 0) + diff);
                    if (rate !== undefined) {
                        rawMat.lastPurchaseRate = newRate;
                    }
                    if ((grnNumber || entry.grnNumber) && Array.isArray(rawMat.priceHistory)) {
                        const targetGrn = entry.grnNumber;
                        const ph = rawMat.priceHistory.find(p => p.grnNumber === targetGrn);
                        if (ph) {
                            ph.rate = newRate;
                            if (vendor !== undefined) ph.vendor = vendor;
                            if (grnNumber !== undefined) ph.grnNumber = grnNumber;
                        }
                    }
                    if (expiryDate) {
                        const exp = new Date(expiryDate);
                        if (!rawMat.earliestExpiryDate || exp < new Date(rawMat.earliestExpiryDate)) {
                            rawMat.earliestExpiryDate = exp;
                        }
                    }
                    await rawMat.save();
                    entry.balanceAfter = rawMat.currentStock;
                }
            }
        }

        if (isMaterialChanged) {
            entry.remainingQuantity = newQty;
        } else {
            const prevRem =
                entry.remainingQuantity !== null && entry.remainingQuantity !== undefined
                    ? Number(entry.remainingQuantity)
                    : oldQty;
            const alreadyIssued = Math.max(0, oldQty - prevRem);
            entry.remainingQuantity = Math.max(0, parseFloat((newQty - alreadyIssued).toFixed(4)));
        }

        entry.quantity = newQty;
        entry.rate = newRate;
        entry.totalAmount = newQty * newRate;
        if (lotNumber !== undefined) entry.lotNumber = lotNumber;
        if (expiryDate !== undefined) entry.expiryDate = expiryDate ? parseDateSafe(expiryDate) : undefined;
        if (receivedDate) entry.createdAt = parseDateSafe(receivedDate);
        if (vendor !== undefined) {
            entry.vendor = vendor;
            if (!reason) entry.reason = `GRN from ${vendor}`;
        }
        if (reason !== undefined) entry.reason = reason;
        if (grnNumber !== undefined) entry.grnNumber = String(grnNumber).trim();
        if (unitWeightKg !== undefined) {
            entry.unitWeightKg =
                unitWeightKg !== null && unitWeightKg !== '' && Number(unitWeightKg) > 0
                    ? parseFloat(Number(unitWeightKg).toFixed(4))
                    : null;
        }

        await entry.save();

        res.status(200).json({
            success: true,
            message: 'GRN audit trail entry updated successfully and warehouse stock synchronized',
            data: entry
        });
    } catch (err) {
        console.error('Update GRN Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteGRN = async (req, res) => {
    try {
        const { id } = req.params;
        let entries = [];
        const isObjectId = mongoose.Types.ObjectId.isValid(id);
        if (isObjectId) {
            const single = await StockLedger.findById(id);
            if (single) {
                entries.push(single);
            }
        }

        // If not found by ID, look for entries by grnNumber
        if (entries.length === 0) {
            entries = await StockLedger.find({ grnNumber: id, transactionType: 'GRN' });
        }

        if (entries.length === 0) {
            return res.status(404).json({ success: false, message: 'GRN audit trail entry not found' });
        }

        // For each entry, reverse the inward stock in RawMaterial
        for (const entry of entries) {
            const rawMatId = entry.rawMaterial?._id || entry.rawMaterial;
            if (rawMatId) {
                const rawMat = await RawMaterial.findById(rawMatId);
                if (rawMat) {
                    const qty = Number(entry.quantity) || 0;
                    rawMat.currentStock = Math.max(0, (rawMat.currentStock || 0) - qty);

                    // Also remove price history entry if matched
                    if (entry.grnNumber && Array.isArray(rawMat.priceHistory)) {
                        rawMat.priceHistory = rawMat.priceHistory.filter(
                            p => p.grnNumber !== entry.grnNumber
                        );
                        if (rawMat.priceHistory.length > 0) {
                            rawMat.lastPurchaseRate = rawMat.priceHistory[rawMat.priceHistory.length - 1].rate;
                        }
                    }
                    await rawMat.save();
                }
            }
            await StockLedger.findByIdAndDelete(entry._id);
        }

        res.status(200).json({
            success: true,
            message: `Successfully deleted ${entries.length} GRN audit trail item(s) and reverted warehouse stock`
        });
    } catch (err) {
        console.error('Delete GRN Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getPriceTrends = async (req, res) => {
    try {
        const rawMat = await RawMaterial.findById(req.params.id);
        if (!rawMat) {
            return res.status(404).json({ success: false, message: 'Raw material not found' });
        }

        const history = [...(rawMat.priceHistory || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
        res.status(200).json({
            success: true,
            materialName: rawMat.name,
            currentRate: rawMat.lastPurchaseRate,
            averageRate: rawMat.averagePurchaseRate,
            history
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 6. PRODUCTION ORDERS
// ==========================================

exports.createProductionOrder = async (req, res) => {
    try {
        const { orderNumber, buyerName, buyerOrderId, productionDate, priority, items, notes } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Production order must have at least one product item' });
        }

        const autoOrderNumber = orderNumber || generate4to5DigitCode('PO');
        const processedItems = [];

        for (const it of items) {
            let recipe = null;
            if (it.recipeId) {
                recipe = await Recipe.findById(it.recipeId);
            }
            if (!recipe && buyerName && it.productName) {
                recipe = await Recipe.findOne({
                    buyerName: { $regex: `^${buyerName.trim()}$`, $options: 'i' },
                    productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                });
            }
            if (!recipe && it.productName) {
                recipe = await Recipe.findOne({
                    productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                });
            }

            if (!recipe) {
                return res.status(400).json({ success: false, message: `Recipe not found for "${it.productName}"` });
            }

            const targetPouches = Number(it.targetPouches);
            const packSize = Number(it.packSize) || (recipe.packSizes && recipe.packSizes[0]) || 0;
            let nominalYield = recipe.nominalBatchYieldPouches || 250;
            if (recipe.batchCookedWeightKg > 0 && packSize > 0) {
                nominalYield = parseFloat((recipe.batchCookedWeightKg / packSize).toFixed(3));
            }
            const batches = parseFloat((targetPouches / nominalYield).toFixed(3));

            processedItems.push({
                recipe: recipe._id,
                productName: recipe.productName,
                targetPouches,
                nominalYield,
                batches
            });
        }

        const prodOrder = await ProductionOrder.create({
            orderNumber: autoOrderNumber,
            buyerName: buyerName || '',
            buyerOrderId: buyerOrderId || null,
            productionDate: productionDate ? new Date(productionDate) : new Date(),
            priority: priority || 'NORMAL',
            items: processedItems,
            notes: notes || ''
        });

        res.status(201).json({ success: true, data: prodOrder });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getProductionOrders = async (req, res) => {
    try {
        const { status, startDate, endDate } = req.query;
        let query = {};
        if (status) query.status = status;
        if (startDate || endDate) {
            query.productionDate = {};
            if (startDate) query.productionDate.$gte = new Date(startDate);
            if (endDate) query.productionDate.$lte = new Date(endDate);
        }

        const orders = await ProductionOrder.find(query)
            .sort({ productionDate: 1 })
            .populate('items.recipe');

        res.status(200).json({ success: true, count: orders.length, data: orders });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateProductionOrder = async (req, res) => {
    try {
        const { buyerName, buyerOrderId, productionDate, priority, items, notes } = req.body;
        const order = await ProductionOrder.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Production order not found' });
        }

        if (buyerName !== undefined) order.buyerName = buyerName;
        if (buyerOrderId !== undefined) order.buyerOrderId = buyerOrderId;
        if (productionDate) order.productionDate = new Date(productionDate);
        if (priority) order.priority = priority;
        if (notes !== undefined) order.notes = notes;

        if (items && Array.isArray(items) && items.length > 0) {
            const processedItems = [];
            const effectiveBuyer = buyerName !== undefined ? buyerName : order.buyerName;
            for (const it of items) {
                let recipe = null;
                if (it.recipeId) {
                    recipe = await Recipe.findById(it.recipeId);
                }
                if (!recipe && effectiveBuyer && it.productName) {
                    recipe = await Recipe.findOne({
                        buyerName: { $regex: `^${effectiveBuyer.trim()}$`, $options: 'i' },
                        productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                    });
                }
                if (!recipe && it.productName) {
                    recipe = await Recipe.findOne({
                        productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                    });
                }

                if (!recipe) {
                    return res.status(400).json({ success: false, message: `Recipe not found for "${it.productName}"` });
                }

                const targetPouches = Number(it.targetPouches);
                const packSize = Number(it.packSize) || (recipe.packSizes && recipe.packSizes[0]) || 0;
                let nominalYield = recipe.nominalBatchYieldPouches || 250;
                if (recipe.batchCookedWeightKg > 0 && packSize > 0) {
                    nominalYield = parseFloat((recipe.batchCookedWeightKg / packSize).toFixed(3));
                }
                const batches = parseFloat((targetPouches / nominalYield).toFixed(3));

                processedItems.push({
                    recipe: recipe._id,
                    productName: recipe.productName,
                    targetPouches,
                    nominalYield,
                    batches
                });
            }
            order.items = processedItems;
        }

        await order.save();
        res.status(200).json({ success: true, message: 'Production order updated successfully', data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteProductionOrder = async (req, res) => {
    try {
        const order = await ProductionOrder.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Production order not found' });
        }

        await ProductionOrder.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true, message: 'Production order deleted successfully' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// COMPLETE MASTER BUYER ORDERS
// ==========================================

exports.createBuyerOrder = async (req, res) => {
    try {
        const { orderNumber, buyerName, orderDate, deliveryDate, items, notes } = req.body;
        if (!buyerName || !items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Buyer name and at least one item are required' });
        }

        const autoOrderNumber = orderNumber || generate4to5DigitCode('BO');
        const processedItems = [];

        for (const it of items) {
            let recipeId = it.recipeId || null;
            if (!recipeId && it.productName) {
                let rec = await Recipe.findOne({
                    buyerName: { $regex: `^${buyerName.trim()}$`, $options: 'i' },
                    productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                });
                if (!rec) {
                    rec = await Recipe.findOne({
                        productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                    });
                }
                if (rec) recipeId = rec._id;
            }
            processedItems.push({
                recipe: recipeId,
                productName: it.productName.trim(),
                targetPouches: Number(it.targetPouches),
                packSize: it.packSize ? String(it.packSize) : '1',
                pouchType: it.pouchType || 'exclusive',
                pouchStock: it.pouchStock !== undefined && it.pouchStock !== '' ? Number(it.pouchStock) : 0,
                dueArrivalDate: it.dueArrivalDate ? String(it.dueArrivalDate).trim() : '',
                notes: it.notes || ''
            });
        }

        const buyerOrder = await BuyerOrder.create({
            orderNumber: autoOrderNumber,
            buyerName: buyerName.trim(),
            orderDate: orderDate ? new Date(orderDate) : new Date(),
            deliveryDate: deliveryDate ? new Date(deliveryDate) : null,
            items: processedItems,
            status: 'PENDING',
            notes: notes || ''
        });

        res.status(201).json({ success: true, data: buyerOrder });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getBuyerOrders = async (req, res) => {
    try {
        const { status, buyerName } = req.query;
        let query = {};
        if (status) query.status = status;
        if (buyerName) query.buyerName = { $regex: buyerName, $options: 'i' };

        const orders = await BuyerOrder.find(query).sort({ createdAt: -1 });
        res.status(200).json({ success: true, count: orders.length, data: orders });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateBuyerOrder = async (req, res) => {
    try {
        const { buyerName, orderNumber, orderDate, deliveryDate, items, status, notes } = req.body;
        const order = await BuyerOrder.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Buyer order not found' });
        }

        if (buyerName) order.buyerName = buyerName.trim();
        if (orderNumber) order.orderNumber = orderNumber.trim();
        if (orderDate) order.orderDate = new Date(orderDate);
        if (deliveryDate !== undefined) order.deliveryDate = deliveryDate ? new Date(deliveryDate) : null;
        if (status) order.status = status;
        if (notes !== undefined) order.notes = notes;

        if (items && Array.isArray(items) && items.length > 0) {
            const processedItems = [];
            const effectiveBuyer = order.buyerName || '';
            for (const it of items) {
                let recipeId = it.recipeId || null;
                let rec = null;
                if (recipeId) rec = await Recipe.findById(recipeId);
                if (!rec && effectiveBuyer && it.productName) {
                    rec = await Recipe.findOne({
                        buyerName: { $regex: `^${effectiveBuyer.trim()}$`, $options: 'i' },
                        productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                    });
                }
                if (!rec && it.productName) {
                    rec = await Recipe.findOne({
                        productName: { $regex: `^${it.productName.trim()}$`, $options: 'i' }
                    });
                }
                if (rec) recipeId = rec._id;
                const packSize = it.packSize || (rec && rec.packSizes && rec.packSizes[0]) || 1;
                processedItems.push({
                    recipe: recipeId,
                    productName: it.productName.trim(),
                    targetPouches: Number(it.targetPouches),
                    packSize: String(packSize),
                    pouchType: it.pouchType || 'exclusive',
                    pouchStock: it.pouchStock !== undefined && it.pouchStock !== '' ? Number(it.pouchStock) : 0,
                    dueArrivalDate: it.dueArrivalDate ? String(it.dueArrivalDate).trim() : '',
                    notes: it.notes || ''
                });
            }
            order.items = processedItems;
        }

        await order.save();
        res.status(200).json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteBuyerOrder = async (req, res) => {
    try {
        const order = await BuyerOrder.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Buyer order not found' });
        }
        await BuyerOrder.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true, message: 'Buyer order deleted successfully' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.syncPouchTracker = async (req, res) => {
    try {
        const { rows } = req.body;
        if (!Array.isArray(rows)) {
            return res.status(400).json({ success: false, message: 'Rows array is required' });
        }

        // Filter out blank rows
        const validRows = rows.filter(r => (r.productName && String(r.productName).trim()) || (r.orderNumber && String(r.orderNumber).trim()));

        // Group rows by order identifier
        const orderMap = new Map();
        for (const row of validRows) {
            const rawPo = row.orderNumber ? String(row.orderNumber).trim() : '';
            const rawOrderId = row.orderId ? String(row.orderId).trim() : '';
            const key = rawPo || rawOrderId || `ORDER_${Date.now()}_${Math.random()}`;
            if (!orderMap.has(key)) {
                orderMap.set(key, []);
            }
            orderMap.get(key).push(row);
        }

        const touchedOrderIds = new Set();

        for (const [key, groupRows] of orderMap.entries()) {
            const first = groupRows[0];
            let order = null;

            if (first.orderId) {
                order = await BuyerOrder.findById(first.orderId);
            }
            if (!order && first.orderNumber && String(first.orderNumber).trim()) {
                order = await BuyerOrder.findOne({ orderNumber: String(first.orderNumber).trim() });
            }

            const targetBuyerName = (first.buyerName && String(first.buyerName).trim()) || (order ? order.buyerName : 'General');
            const targetOrderNumber = (first.orderNumber && String(first.orderNumber).trim()) || (order ? order.orderNumber : generate4to5DigitCode('BO'));

            // Check if any row in group has a valid date for deliveryDate
            let targetDeliveryDate = order ? order.deliveryDate : null;
            const rowWithDate = groupRows.find(r => r.dueArrivalDate && !isNaN(new Date(r.dueArrivalDate).getTime()));
            if (rowWithDate) {
                targetDeliveryDate = new Date(rowWithDate.dueArrivalDate);
            }

            const processedItems = [];
            for (const r of groupRows) {
                if (!r.productName || !String(r.productName).trim()) continue;
                const pName = String(r.productName).trim();
                let recipe = null;
                if (targetBuyerName) {
                    recipe = await Recipe.findOne({
                        buyerName: { $regex: `^${escapeRegex(targetBuyerName)}$`, $options: 'i' },
                        productName: { $regex: `^${escapeRegex(pName)}$`, $options: 'i' }
                    });
                }
                if (!recipe) {
                    recipe = await Recipe.findOne({
                        productName: { $regex: `^${escapeRegex(pName)}$`, $options: 'i' }
                    });
                }

                const packSize = r.packSize || (recipe && recipe.packSizes && recipe.packSizes[0]) || 1;
                processedItems.push({
                    recipe: recipe ? recipe._id : undefined,
                    productName: pName,
                    targetPouches: Math.max(0, Number(r.targetPouches !== undefined ? r.targetPouches : r.pouchesRequired) || 0),
                    packSize: String(packSize),
                    pouchType: r.pouchType || 'exclusive',
                    pouchStock: Number(r.pouchStock) || 0,
                    dueArrivalDate: r.dueArrivalDate ? String(r.dueArrivalDate).trim() : '',
                    notes: r.notes || ''
                });
            }

            if (processedItems.length === 0) continue;

            if (order) {
                order.orderNumber = targetOrderNumber;
                order.buyerName = targetBuyerName;
                if (targetDeliveryDate) order.deliveryDate = targetDeliveryDate;
                order.items = processedItems;
                await order.save();
                touchedOrderIds.add(String(order._id));
            } else {
                const newOrder = await BuyerOrder.create({
                    orderNumber: targetOrderNumber,
                    buyerName: targetBuyerName,
                    deliveryDate: targetDeliveryDate,
                    items: processedItems,
                    status: 'PENDING',
                    notes: ''
                });
                touchedOrderIds.add(String(newOrder._id));
            }
        }

        // Clean up any existing order whose items were entirely removed
        const allOrders = await BuyerOrder.find();
        for (const ord of allOrders) {
            const hadRowReferencing = validRows.some(r => r.orderId && String(r.orderId) === String(ord._id));
            if (hadRowReferencing && !touchedOrderIds.has(String(ord._id))) {
                await BuyerOrder.findByIdAndDelete(ord._id);
            }
        }

        const updatedOrders = await BuyerOrder.find().sort({ createdAt: -1 });
        res.status(200).json({
            success: true,
            message: 'PO Pouch Tracker changes saved successfully',
            count: updatedOrders.length,
            data: updatedOrders
        });
    } catch (err) {
        console.error('syncPouchTracker error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.exportPouchTrackerExcel = async (req, res) => {
    try {
        const { rows } = req.body;
        let dataRows = rows;
        if (!Array.isArray(dataRows) || dataRows.length === 0) {
            const allBuyerOrders = await BuyerOrder.find().sort({ createdAt: -1 });
            dataRows = [];
            allBuyerOrders.forEach((bo) => {
                (bo.items || []).forEach((it) => {
                    dataRows.push({
                        orderNumber: bo.orderNumber,
                        buyerName: bo.buyerName,
                        productName: it.productName,
                        targetPouches: it.targetPouches,
                        packSize: it.packSize || '',
                        pouchType: it.pouchType || 'exclusive',
                        pouchStock: it.pouchStock || 0,
                        dueArrivalDate: it.dueArrivalDate || (bo.deliveryDate ? new Date(bo.deliveryDate).toISOString().split('T')[0] : '')
                    });
                });
            });
        }

        // Calculate progressive running balance per pool if not already attached
        const runningPoolStock = new Map();
        const calculatedRows = dataRows.map((r) => {
            const isUniversal = r.pouchType === 'universal';
            const packSizeStr = String(r.packSize || '').trim();
            const poolKey = isUniversal
                ? `universal_${String(r.buyerName || '').trim().toLowerCase()}_${packSizeStr.toLowerCase()}`
                : `exclusive_${String(r.buyerName || '').trim().toLowerCase()}_${String(r.productName || '').trim().toLowerCase()}`;

            const req = Number(r.targetPouches !== undefined ? r.targetPouches : r.pouchesRequired || 0);

            let available = r.availablePouchStock;
            if (available === undefined || available === null) {
                if (!runningPoolStock.has(poolKey)) {
                    runningPoolStock.set(poolKey, Number(r.pouchStock || 0));
                }
                available = runningPoolStock.get(poolKey);
            }

            let due = r.dueBalance;
            if (due === undefined || due === null) {
                due = available - req;
                runningPoolStock.set(poolKey, due);
            }

            return {
                ...r,
                req,
                available,
                due
            };
        });

        const aoa = [];
        aoa.push([
            'S No.',
            'PO No.',
            'Buyer Name',
            'Product Name',
            'Packaging / Pouch Type',
            'Pouches Required',
            'Pouch Stock',
            'Due / Balance',
            'Due & Arrival Date'
        ]);

        calculatedRows.forEach((r, idx) => {
            const dueStr = r.due > 0 ? `+${r.due}` : String(r.due);
            const pouchTypeLabel = r.pouchType === 'universal'
                ? `Universal (${r.packSize || 'Shared'})`
                : 'Exclusive';

            aoa.push([
                idx + 1,
                r.orderNumber || '',
                r.buyerName || '',
                r.productName || '',
                pouchTypeLabel,
                r.req,
                r.available,
                dueStr,
                r.dueArrivalDate || ''
            ]);
        });

        const ws = xlsx.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [
            { wch: 8 },
            { wch: 18 },
            { wch: 24 },
            { wch: 32 },
            { wch: 24 },
            { wch: 18 },
            { wch: 16 },
            { wch: 16 },
            { wch: 22 }
        ];

        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, ws, 'PO Pouch Tracker');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="PO_Pouch_Tracker.xlsx"');
        return res.status(200).send(buffer);
    } catch (err) {
        console.error('exportPouchTrackerExcel error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// HELPER: AUTO-DELETE EXPIRED INCOMING POs
// Rule: Delete after Date of Ordering + Lead Time + 1 Day
// Example: Ordered Oct 13, Lead Time 4 -> Auto-Delete on Oct 18
// ==========================================
const cleanupExpiredMaterialOrders = async () => {
    try {
        const allMaterials = await RawMaterial.find();
        const rmById = new Map();
        const rmByName = new Map();
        allMaterials.forEach(m => {
            rmById.set(String(m._id), m);
            if (m.name) rmByName.set(m.name.trim().toLowerCase(), m);
        });

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        // 1. Clean up MaterialOrder documents (Incoming PO Batches)
        const allIncoming = await MaterialOrder.find();
        const expiredIds = [];

        for (const ord of allIncoming) {
            const rm = (ord.rawMaterial && rmById.get(String(ord.rawMaterial))) ||
                       (ord.materialName && rmByName.get(ord.materialName.trim().toLowerCase()));
            const leadTime = Number(ord.leadTimeDays || (rm && rm.leadTimeDays) || 1);
            const rawDate = new Date(ord.orderDate || ord.createdAt || now);
            const orderDayStart = new Date(rawDate.getFullYear(), rawDate.getMonth(), rawDate.getDate());
            const autoDeleteDay = new Date(
                orderDayStart.getFullYear(),
                orderDayStart.getMonth(),
                orderDayStart.getDate() + leadTime + 1
            );

            if (todayStart.getTime() >= autoDeleteDay.getTime()) {
                expiredIds.push(ord._id);
            }
        }

        if (expiredIds.length > 0) {
            await MaterialOrder.deleteMany({ _id: { $in: expiredIds } });
        }

        // 2. Also clean up PurchaseOrder collection if any documents have expired
        const allPos = await PurchaseOrder.find();
        const expiredPoIds = [];
        for (const po of allPos) {
            let maxLeadTime = 1;
            if (Array.isArray(po.items) && po.items.length > 0) {
                po.items.forEach(it => {
                    const rm = (it.rawMaterial && rmById.get(String(it.rawMaterial))) ||
                               (it.materialName && rmByName.get(it.materialName.trim().toLowerCase()));
                    const lt = Number(rm && rm.leadTimeDays ? rm.leadTimeDays : 1);
                    if (lt > maxLeadTime) maxLeadTime = lt;
                });
            }
            const rawPoDate = new Date(po.orderDate || po.createdAt || now);
            const poDayStart = new Date(rawPoDate.getFullYear(), rawPoDate.getMonth(), rawPoDate.getDate());
            const poAutoDeleteDay = new Date(
                poDayStart.getFullYear(),
                poDayStart.getMonth(),
                poDayStart.getDate() + maxLeadTime + 1
            );
            if (todayStart.getTime() >= poAutoDeleteDay.getTime()) {
                expiredPoIds.push(po._id);
            }
        }
        if (expiredPoIds.length > 0) {
            await PurchaseOrder.deleteMany({ _id: { $in: expiredPoIds } });
        }
    } catch (err) {
        console.error('Auto-cleanup expired incoming POs error:', err);
    }
};

// ==========================================
// 7. TIME-PHASED MRP CALCULATION & PERISHABLE ALERTS
// ==========================================

exports.calculateMRP = async (req, res) => {
    try {
        // First auto-delete any expired Incoming POs (orderDate + leadTime + 1 day <= today)
        await cleanupExpiredMaterialOrders();

        const { orderIds, buyerOrderIds } = req.query;
        let orders = [];
        const hasOrderIdsParam = orderIds !== undefined;
        const hasBuyerOrderIdsParam = buyerOrderIds !== undefined;

        if (hasOrderIdsParam) {
            const idList = orderIds.split(',').map(s => s.trim()).filter(Boolean);
            if (idList.length > 0) {
                orders = await ProductionOrder.find({
                    _id: { $in: idList },
                    status: { $in: ['PLANNED', 'IN_PROGRESS'] }
                })
                .sort({ productionDate: 1 })
                .populate('items.recipe');
            }
        } else if (!hasBuyerOrderIdsParam) {
            // Backward compatibility if neither param is provided: all planned/in_progress
            orders = await ProductionOrder.find({
                status: { $in: ['PLANNED', 'IN_PROGRESS'] }
            })
            .sort({ productionDate: 1 })
            .populate('items.recipe');
        }

        let buyerOrders = [];
        if (hasBuyerOrderIdsParam) {
            const buyerIdList = buyerOrderIds.split(',').map(s => s.trim()).filter(Boolean);
            if (buyerIdList.length > 0) {
                buyerOrders = await BuyerOrder.find({
                    _id: { $in: buyerIdList }
                })
                .sort({ deliveryDate: 1, orderDate: 1 })
                .populate('items.recipe');
            }
        }

        // Fetch all raw materials
        const allMaterials = await RawMaterial.find({ isActive: true });
        const materialMap = new Map();
        const materialByNameMap = new Map();
        allMaterials.forEach(m => {
            materialMap.set(String(m._id), m);
            if (m.name) materialByNameMap.set(m.name.trim().toLowerCase(), m);
        });

        // Fetch all recipes for reliable lookup (handles unpopulated recipe refs, buyer+product matches, and name matches)
        const allRecipes = await Recipe.find();
        const recipeMap = new Map();
        const buyerProductRecipeMap = new Map();
        allRecipes.forEach(r => {
            recipeMap.set(String(r._id), r);
            recipeMap.set(r.productName.trim().toLowerCase(), r);
            if (r.buyerName && r.productName) {
                buyerProductRecipeMap.set(
                    `${r.buyerName.trim().toLowerCase()}__${r.productName.trim().toLowerCase()}`,
                    r
                );
            }
        });

        // Find active incoming material order batches sorted by date descending
        const activeBatches = await MaterialOrder.find({ status: 'ORDERED' }).sort({ orderDate: -1 });

        // Map incoming batches by both rawMaterialId and materialName lowercase for persistent lookup
        const incomingMap = new Map();
        activeBatches.forEach(b => {
            const rm = (b.rawMaterial && materialMap.get(String(b.rawMaterial))) ||
                       (b.materialName && materialByNameMap.get(b.materialName.trim().toLowerCase()));
            const leadTime = Number(b.leadTimeDays || (rm && rm.leadTimeDays) || 1);
            const ordDate = new Date(b.orderDate);
            const orderDayStart = new Date(ordDate.getFullYear(), ordDate.getMonth(), ordDate.getDate());
            const estArrivalDate = new Date(orderDayStart.getFullYear(), orderDayStart.getMonth(), orderDayStart.getDate() + leadTime);
            const autoDeleteDate = new Date(orderDayStart.getFullYear(), orderDayStart.getMonth(), orderDayStart.getDate() + leadTime + 1);

            const batchObj = {
                _id: b._id,
                orderQty: b.orderQty,
                orderDate: b.orderDate,
                leadTimeDays: leadTime,
                estArrivalDate,
                autoDeleteDate,
                unit: b.unit,
                vendor: b.vendor,
                notes: b.notes
            };

            const keys = new Set();
            if (b.rawMaterial) keys.add(String(b.rawMaterial));
            if (b.materialName) keys.add(b.materialName.trim().toLowerCase());

            keys.forEach(k => {
                if (!incomingMap.has(k)) {
                    incomingMap.set(k, {
                        totalQty: 0,
                        batches: []
                    });
                }
                const entry = incomingMap.get(k);
                entry.totalQty += b.orderQty;
                entry.batches.push(batchObj);
            });
        });

        // Aggregate gross requirements
        // key: rawMaterialId or materialName
        const reqMap = new Map();

        // 1. Process Planned Production Batches
        for (const order of orders) {
            for (const item of order.items) {
                let recipe = item.recipe;
                if (!recipe || !recipe.ingredients) {
                    if (item.recipe) recipe = recipeMap.get(String(item.recipe._id || item.recipe));
                    if (!recipe && order.buyerName && item.productName) {
                        recipe = buyerProductRecipeMap.get(
                            `${order.buyerName.trim().toLowerCase()}__${item.productName.trim().toLowerCase()}`
                        );
                    }
                    if (!recipe && item.productName) recipe = recipeMap.get(item.productName.trim().toLowerCase());
                }
                if (!recipe || !recipe.ingredients) continue;

                const itemPackSize = Number(item.packSize) || (recipe.packSizes && recipe.packSizes[0]) || 0;
                let nominalYield = item.nominalYield || recipe.nominalBatchYieldPouches || 250;
                if (recipe.batchCookedWeightKg > 0 && itemPackSize > 0) {
                    nominalYield = recipe.batchCookedWeightKg / itemPackSize;
                }
                const batches = (item.batches && !itemPackSize) ? item.batches : parseFloat((Number(item.targetPouches) / nominalYield).toFixed(3));

                for (const ing of recipe.ingredients) {
                    let rmId = ing.rawMaterial ? String(ing.rawMaterial) : null;
                    let rm = rmId ? materialMap.get(rmId) : null;

                    if (!rm) {
                        rm = allMaterials.find(m => m.name.toLowerCase() === ing.materialName.toLowerCase());
                        if (rm) rmId = String(rm._id);
                    }

                    const key = rmId || ing.materialName.toLowerCase();

                    let unitMultiplier = 1;
                    const ingU = (ing.unit || 'kg').toLowerCase();
                    const rmU = rm ? (rm.baseUnit || 'kg').toLowerCase() : ingU;
                    if ((ingU === 'g' || ingU === 'gm') && rmU === 'kg') {
                        unitMultiplier = 0.001;
                    } else if (ingU === 'ml' && (rmU === 'l' || rmU === 'ltr')) {
                        unitMultiplier = 0.001;
                    } else if (rm && rm.unitWeightKg > 0 && ingU !== rmU) {
                        if (ingU === 'kg' && !['kg', 'g', 'gm', 'l', 'ml'].includes(rmU)) {
                            unitMultiplier = 1 / rm.unitWeightKg;
                        } else if ((ingU === 'g' || ingU === 'gm') && !['kg', 'g', 'gm', 'l', 'ml'].includes(rmU)) {
                            unitMultiplier = 0.001 / rm.unitWeightKg;
                        } else if (!['kg', 'g', 'gm', 'l', 'ml'].includes(ingU) && rmU === 'kg') {
                            unitMultiplier = rm.unitWeightKg;
                        }
                    }

                    const grossRequired = ing.edibleQuantity * unitMultiplier * (ing.lossFactor || 1.0) * batches;

                    if (!reqMap.has(key)) {
                        const incomingInfo = (rmId && incomingMap.get(String(rmId))) ||
                                             (rm && incomingMap.get(String(rm._id))) ||
                                             (rm && incomingMap.get(rm.name.trim().toLowerCase())) ||
                                             incomingMap.get(ing.materialName.trim().toLowerCase());
                        const pipelineQty = incomingInfo ? parseFloat(incomingInfo.totalQty.toFixed(3)) : 0;
                        const batchesList = incomingInfo ? incomingInfo.batches : [];
                        const latestDate = batchesList.length > 0 ? batchesList[0].orderDate : null;

                        const rmVariants = rm ? ensureDocVariants(rm.toObject()).unitWeightVariants : [];
                        const defaultWeightKg = rm ? (rm.unitWeightKg || rmVariants[0] || null) : null;

                        reqMap.set(key, {
                            rawMaterialId: rmId,
                            materialName: rm ? rm.name : ing.materialName,
                            materialCode: rm ? rm.code : ing.materialCode,
                            storageType: rm ? rm.storageType : ing.storageType,
                            baseUnit: rm ? rm.baseUnit : ing.unit,
                            unitWeightKg: defaultWeightKg,
                            unitWeightVariants: rmVariants,
                            currentStock: rm ? rm.currentStock : 0,
                            leadTimeDays: rm ? (rm.leadTimeDays || 1) : 1,
                            packSize: rm ? rm.packSize : 1,
                            preferredSupplier: rm ? rm.preferredSupplier : '',
                            lastPurchaseRate: rm ? rm.lastPurchaseRate : 0,
                            incomingPipelineQty: pipelineQty,
                            orderedBatches: batchesList,
                            latestOrderDate: latestDate,
                            totalGrossRequired: 0,
                            ordersInvolved: [],
                            recipeIdsInvolved: [],
                            earliestProductionDate: order.productionDate
                        });
                    }

                    const entry = reqMap.get(key);
                    entry.totalGrossRequired += grossRequired;
                    if (recipe._id && !entry.recipeIdsInvolved.some(id => String(id) === String(recipe._id))) {
                        entry.recipeIdsInvolved.push(String(recipe._id));
                    }
                    entry.ordersInvolved.push({
                        orderId: order._id,
                        orderNumber: order.orderNumber,
                        productionDate: order.productionDate,
                        productName: item.productName,
                        recipeId: recipe._id,
                        batches: batches,
                        grossRequired: parseFloat(grossRequired.toFixed(3))
                    });

                    if (new Date(order.productionDate) < new Date(entry.earliestProductionDate)) {
                        entry.earliestProductionDate = order.productionDate;
                    }
                }
            }
        }

        // 2. Process Master Buyer Orders
        for (const bo of buyerOrders) {
            const boDate = bo.deliveryDate || bo.orderDate || new Date();
            for (const item of (bo.items || [])) {
                let recipe = item.recipe;
                if (!recipe || !recipe.ingredients) {
                    if (item.recipe) recipe = recipeMap.get(String(item.recipe._id || item.recipe));
                    if (!recipe && bo.buyerName && item.productName) {
                        recipe = buyerProductRecipeMap.get(
                            `${bo.buyerName.trim().toLowerCase()}__${item.productName.trim().toLowerCase()}`
                        );
                    }
                    if (!recipe && item.productName) recipe = recipeMap.get(item.productName.trim().toLowerCase());
                }
                if (!recipe || !recipe.ingredients) continue;

                const targetPouches = Number(item.targetPouches) || 0;
                if (targetPouches <= 0) continue;

                const itemPackSize = Number(item.packSize) || (recipe.packSizes && recipe.packSizes[0]) || 0;
                let nominalYield = recipe.nominalBatchYieldPouches || 250;
                if (recipe.batchCookedWeightKg > 0 && itemPackSize > 0) {
                    nominalYield = recipe.batchCookedWeightKg / itemPackSize;
                }
                const batches = parseFloat((targetPouches / nominalYield).toFixed(3));

                for (const ing of recipe.ingredients) {
                    let rmId = ing.rawMaterial ? String(ing.rawMaterial) : null;
                    let rm = rmId ? materialMap.get(rmId) : null;

                    if (!rm) {
                        rm = allMaterials.find(m => m.name.toLowerCase() === ing.materialName.toLowerCase());
                        if (rm) rmId = String(rm._id);
                    }

                    const key = rmId || ing.materialName.toLowerCase();

                    let unitMultiplier = 1;
                    const ingU = (ing.unit || 'kg').toLowerCase();
                    const rmU = rm ? (rm.baseUnit || 'kg').toLowerCase() : ingU;
                    if ((ingU === 'g' || ingU === 'gm') && rmU === 'kg') {
                        unitMultiplier = 0.001;
                    } else if (ingU === 'ml' && (rmU === 'l' || rmU === 'ltr')) {
                        unitMultiplier = 0.001;
                    } else if (rm && rm.unitWeightKg > 0 && ingU !== rmU) {
                        if (ingU === 'kg' && !['kg', 'g', 'gm', 'l', 'ml'].includes(rmU)) {
                            unitMultiplier = 1 / rm.unitWeightKg;
                        } else if ((ingU === 'g' || ingU === 'gm') && !['kg', 'g', 'gm', 'l', 'ml'].includes(rmU)) {
                            unitMultiplier = 0.001 / rm.unitWeightKg;
                        } else if (!['kg', 'g', 'gm', 'l', 'ml'].includes(ingU) && rmU === 'kg') {
                            unitMultiplier = rm.unitWeightKg;
                        }
                    }

                    const grossRequired = ing.edibleQuantity * unitMultiplier * (ing.lossFactor || 1.0) * batches;

                    if (!reqMap.has(key)) {
                        const incomingInfo = (rmId && incomingMap.get(String(rmId))) ||
                                             (rm && incomingMap.get(String(rm._id))) ||
                                             (rm && incomingMap.get(rm.name.trim().toLowerCase())) ||
                                             incomingMap.get(ing.materialName.trim().toLowerCase());
                        const pipelineQty = incomingInfo ? parseFloat(incomingInfo.totalQty.toFixed(3)) : 0;
                        const batchesList = incomingInfo ? incomingInfo.batches : [];
                        const latestDate = batchesList.length > 0 ? batchesList[0].orderDate : null;

                        const rmVariants = rm ? ensureDocVariants(rm.toObject()).unitWeightVariants : [];
                        const defaultWeightKg = rm ? (rm.unitWeightKg || rmVariants[0] || null) : null;

                        reqMap.set(key, {
                            rawMaterialId: rmId,
                            materialName: rm ? rm.name : ing.materialName,
                            materialCode: rm ? rm.code : ing.materialCode,
                            storageType: rm ? rm.storageType : ing.storageType,
                            baseUnit: rm ? rm.baseUnit : ing.unit,
                            unitWeightKg: defaultWeightKg,
                            unitWeightVariants: rmVariants,
                            currentStock: rm ? rm.currentStock : 0,
                            leadTimeDays: rm ? (rm.leadTimeDays || 1) : 1,
                            packSize: rm ? rm.packSize : 1,
                            preferredSupplier: rm ? rm.preferredSupplier : '',
                            lastPurchaseRate: rm ? rm.lastPurchaseRate : 0,
                            incomingPipelineQty: pipelineQty,
                            orderedBatches: batchesList,
                            latestOrderDate: latestDate,
                            totalGrossRequired: 0,
                            ordersInvolved: [],
                            recipeIdsInvolved: [],
                            earliestProductionDate: boDate
                        });
                    }

                    const entry = reqMap.get(key);
                    entry.totalGrossRequired += grossRequired;
                    if (recipe._id && !entry.recipeIdsInvolved.some(id => String(id) === String(recipe._id))) {
                        entry.recipeIdsInvolved.push(String(recipe._id));
                    }
                    entry.ordersInvolved.push({
                        orderId: bo._id,
                        orderNumber: bo.orderNumber,
                        productionDate: boDate,
                        productName: item.productName,
                        buyerName: bo.buyerName,
                        isBuyerOrder: true,
                        recipeId: recipe._id,
                        batches: batches,
                        grossRequired: parseFloat(grossRequired.toFixed(3))
                    });

                    if (new Date(boDate) < new Date(entry.earliestProductionDate)) {
                        entry.earliestProductionDate = boDate;
                    }
                }
            }
        }

        const now = new Date();
        const mrpResults = Array.from(reqMap.values()).map(entry => {
            const totalRequired = parseFloat(entry.totalGrossRequired.toFixed(3));
            // Net shortfall = Gross Required - Current Stock (No safety buffer)
            const netShortfall = Math.max(0, totalRequired - entry.currentStock);

            // Commercial bag / pack rounding
            let suggestedOrderQty = 0;
            let bagCount = 0;
            if (netShortfall > 0) {
                if (entry.packSize > 1) {
                    bagCount = Math.ceil(netShortfall / entry.packSize);
                    suggestedOrderQty = bagCount * entry.packSize;
                } else {
                    suggestedOrderQty = Math.ceil(netShortfall);
                    bagCount = suggestedOrderQty;
                }
            }

            // Lead time "Order-By" date calculation
            const earliestDate = new Date(entry.earliestProductionDate);
            const orderByDate = new Date(earliestDate.getTime() - (entry.leadTimeDays * 86400000));
            const isUrgent = netShortfall > 0 && entry.incomingPipelineQty === 0 && orderByDate <= now;
            const isWarning = netShortfall > 0 && entry.incomingPipelineQty === 0 && orderByDate <= new Date(now.getTime() + 2 * 86400000);

            // Estimated Arrival Date (based on ordered quantity & latest order date)
            let estArrivalDate = null;
            if (entry.latestOrderDate) {
                const ordDate = new Date(entry.latestOrderDate);
                const orderDayStart = new Date(ordDate.getFullYear(), ordDate.getMonth(), ordDate.getDate());
                estArrivalDate = new Date(orderDayStart.getFullYear(), orderDayStart.getMonth(), orderDayStart.getDate() + entry.leadTimeDays);
            }

            let status = 'DUE';
            if (netShortfall === 0) {
                status = 'NOT REQUIRED';
            } else if (entry.incomingPipelineQty >= netShortfall) {
                status = 'COMPLETE';
            } else if (entry.incomingPipelineQty > 0) {
                status = 'PARTIAL';
            } else {
                status = 'DUE';
            }

            return {
                ...entry,
                totalGrossRequired: totalRequired,
                isShortage: netShortfall > 0,
                shortfallQuantity: parseFloat(netShortfall.toFixed(3)),
                bagCount,
                suggestedOrderQty,
                estimatedOrderCost: parseFloat((suggestedOrderQty * entry.lastPurchaseRate).toFixed(3)),
                orderByDate,
                isUrgent,
                isWarning,
                estArrivalDate,
                status,
                latestOrderDate: entry.latestOrderDate || null
            };
        });

        // Sort by urgency: Urgent first, then by earliest orderByDate
        mrpResults.sort((a, b) => {
            if (a.isUrgent && !b.isUrgent) return -1;
            if (!a.isUrgent && b.isUrgent) return 1;
            return new Date(a.orderByDate) - new Date(b.orderByDate);
        });

        res.status(200).json({
            success: true,
            totalOrdersEvaluated: orders.length,
            totalMaterialsRequired: mrpResults.length,
            shortageCount: mrpResults.filter(r => r.isShortage && r.status !== 'COMPLETE').length,
            urgentCount: mrpResults.filter(r => r.isUrgent).length,
            data: mrpResults
        });
    } catch (err) {
        console.error('MRP Calculation Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.exportMrpMatrixExcel = async (req, res) => {
    try {
        const { mainHeading, subHeadingLines, rows } = req.body;
        if (!rows || !Array.isArray(rows)) {
            return res.status(400).json({ success: false, message: 'Rows data is required for Excel export' });
        }

        const aoa = [];
        const merges = [];

        // Row 0: Main Heading
        const titleText = mainHeading || 'Live Material Requirement & Shortage Matrix';
        aoa.push([titleText, '', '', '']);
        merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } });

        // Additional detail lines for selected POs / Master Buyer Orders
        if (Array.isArray(subHeadingLines) && subHeadingLines.length > 0) {
            subHeadingLines.forEach((line) => {
                const rowIdx = aoa.length;
                aoa.push([line, '', '', '']);
                merges.push({ s: { r: rowIdx, c: 0 }, e: { r: rowIdx, c: 3 } });
            });
        }

        // Blank separator row
        aoa.push(['', '', '', '']);

        // Table Header Row
        aoa.push(['Material Name', 'Gross Required', 'Current Stock', 'Net Shortfall']);

        // Data Rows
        rows.forEach((r) => {
            const unit = r.baseUnit ? ` ${r.baseUnit}` : '';
            const grossVal =
                r.grossRequired !== undefined && r.grossRequired !== ''
                    ? r.grossRequired
                    : r.totalGrossRequired !== undefined
                    ? `${Number(r.totalGrossRequired.toFixed ? r.totalGrossRequired.toFixed(3) : r.totalGrossRequired)}${unit}`
                    : '0';

            const stockVal =
                r.currentStockFormatted !== undefined && r.currentStockFormatted !== ''
                    ? r.currentStockFormatted
                    : r.currentStock !== undefined
                    ? typeof r.currentStock === 'number'
                        ? `${Number(r.currentStock.toFixed(3))}${unit}`
                        : r.currentStock
                    : '0';

            const rawShortfall =
                r.netShortfall !== undefined && r.netShortfall !== ''
                    ? r.netShortfall
                    : r.shortfallQuantity !== undefined
                    ? Number(r.shortfallQuantity) > 0
                        ? `-${Number(Number(r.shortfallQuantity).toFixed(3))}${unit}`
                        : `0${unit}`
                    : '0';

            aoa.push([
                r.materialName || '',
                grossVal,
                stockVal,
                rawShortfall
            ]);
        });

        const ws = xlsx.utils.aoa_to_sheet(aoa);
        ws['!merges'] = merges;
        ws['!cols'] = [
            { wch: 36 },
            { wch: 22 },
            { wch: 22 },
            { wch: 22 }
        ];

        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, ws, 'Material Shortage Matrix');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Material_Shortage_Matrix.xlsx"');
        return res.status(200).send(buffer);
    } catch (err) {
        console.error('Export MRP Matrix Excel Error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// MATERIAL INCOMING ORDER BATCHES (MULTI-BATCH)
// ==========================================

exports.getMaterialOrders = async (req, res) => {
    try {
        // First auto-delete any expired Incoming POs (orderDate + leadTime + 1 day <= today)
        await cleanupExpiredMaterialOrders();

        const { materialName, rawMaterialId } = req.query;
        let query = { status: 'ORDERED' };
        if (rawMaterialId) query.rawMaterial = rawMaterialId;
        else if (materialName) query.materialName = { $regex: `^${materialName.trim()}$`, $options: 'i' };

        const orders = await MaterialOrder.find(query)
            .populate('rawMaterial', 'name code leadTimeDays preferredSupplier currentStock')
            .sort({ orderDate: -1 });

        const augmented = orders.map(ord => {
            const doc = ord.toObject();
            const leadTime = Number(doc.leadTimeDays || (doc.rawMaterial && doc.rawMaterial.leadTimeDays) || 1);
            const ordDate = new Date(doc.orderDate);
            const orderDayStart = new Date(ordDate.getFullYear(), ordDate.getMonth(), ordDate.getDate());
            doc.leadTimeDays = leadTime;
            doc.estArrivalDate = new Date(orderDayStart.getFullYear(), orderDayStart.getMonth(), orderDayStart.getDate() + leadTime);
            doc.autoDeleteDate = new Date(orderDayStart.getFullYear(), orderDayStart.getMonth(), orderDayStart.getDate() + leadTime + 1);
            doc.vendorName = doc.vendor || (doc.rawMaterial && doc.rawMaterial.preferredSupplier) || '—';
            return doc;
        });

        res.status(200).json({ success: true, count: augmented.length, data: augmented });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.createMaterialOrderBatch = async (req, res) => {
    try {
        const { materialName, rawMaterialId, orderQty, orderDate, unit, vendor, notes } = req.body;
        if (!materialName || !orderQty || Number(orderQty) <= 0) {
            return res.status(400).json({ success: false, message: 'Material name and valid order quantity are required' });
        }

        let rm = null;
        if (rawMaterialId) {
            rm = await RawMaterial.findById(rawMaterialId);
        }
        if (!rm) {
            rm = await RawMaterial.findOne({ name: { $regex: `^${materialName.trim()}$`, $options: 'i' } });
        }

        const leadTime = Number(rm && rm.leadTimeDays ? rm.leadTimeDays : 1);

        const batch = await MaterialOrder.create({
            materialName: materialName.trim(),
            rawMaterial: rm ? rm._id : null,
            orderQty: Number(orderQty),
            orderDate: orderDate ? new Date(orderDate) : new Date(),
            leadTimeDays: leadTime,
            unit: unit || (rm ? rm.baseUnit : 'kg'),
            vendor: vendor || '',
            notes: notes || '',
            status: 'ORDERED'
        });

        await cleanupExpiredMaterialOrders();

        res.status(201).json({ success: true, message: 'Order batch recorded successfully', data: batch });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateMaterialOrderBatch = async (req, res) => {
    try {
        const { orderDate, orderQty, vendor, notes } = req.body;
        const batch = await MaterialOrder.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Order batch not found' });
        }

        if (orderDate) batch.orderDate = new Date(orderDate);
        if (orderQty !== undefined && Number(orderQty) > 0) batch.orderQty = Number(orderQty);
        if (vendor !== undefined) batch.vendor = vendor;
        if (notes !== undefined) batch.notes = notes;

        await batch.save();
        await cleanupExpiredMaterialOrders();

        const stillExists = await MaterialOrder.findById(batch._id);
        res.status(200).json({
            success: true,
            autoDeleted: !stillExists,
            message: stillExists
                ? 'Order batch updated successfully'
                : 'Order batch date exceeded (Order Date + Lead Time + 1 day) and was automatically deleted',
            data: stillExists
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteMaterialOrderBatch = async (req, res) => {
    try {
        const batch = await MaterialOrder.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Order batch not found' });
        }
        await MaterialOrder.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true, message: 'Order batch deleted successfully' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.clearMaterialOrders = async (req, res) => {
    try {
        const { materialName, rawMaterialId } = req.body;
        let query = { status: 'ORDERED' };
        if (rawMaterialId) query.rawMaterial = rawMaterialId;
        else if (materialName) query.materialName = { $regex: `^${materialName.trim()}$`, $options: 'i' };

        await MaterialOrder.deleteMany(query);
        res.status(200).json({ success: true, message: 'All incoming orders cleared for this material' });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getPerishableAlerts = async (req, res) => {
    try {
        // Reuse MRP calculation logic focusing exclusively on Cold storage perishables
        const orders = await ProductionOrder.find({
            status: { $in: ['PLANNED', 'IN_PROGRESS'] }
        }).sort({ productionDate: 1 }).populate('items.recipe');

        const coldMaterials = await RawMaterial.find({ isActive: true, storageType: 'Cold' });
        const coldMap = new Map();
        coldMaterials.forEach(m => coldMap.set(String(m._id), m));

        const alerts = [];
        const now = new Date();

        for (const order of orders) {
            for (const item of order.items) {
                if (!item.recipe || !item.recipe.ingredients) continue;
                for (const ing of item.recipe.ingredients) {
                    if (ing.storageType !== 'Cold') continue;

                    let rm = ing.rawMaterial ? coldMap.get(String(ing.rawMaterial)) : null;
                    if (!rm) {
                        rm = coldMaterials.find(m => m.name.toLowerCase() === ing.materialName.toLowerCase());
                    }

                    const leadDays = rm ? rm.leadTimeDays : 1;
                    const orderByDate = new Date(new Date(order.productionDate).getTime() - (leadDays * 86400000));

                    // Edible to gross calculation
                    const grossNeeded = ing.edibleQuantity * (ing.lossFactor || 1.0) * item.batches;
                    const currentStock = rm ? rm.currentStock : 0;
                    const isDeficit = currentStock < grossNeeded;

                    alerts.push({
                        productionOrderId: order._id,
                        orderNumber: order.orderNumber,
                        productionDate: order.productionDate,
                        productName: item.productName,
                        materialName: rm ? rm.name : ing.materialName,
                        grossRequired: parseFloat(grossNeeded.toFixed(3)),
                        unit: rm ? rm.baseUnit : ing.unit,
                        currentStock,
                        leadTimeDays: leadDays,
                        orderByDate,
                        isOrderDueToday: orderByDate.toDateString() === now.toDateString(),
                        isOverdue: orderByDate < now,
                        preferredSupplier: rm ? rm.preferredSupplier : ''
                    });
                }
            }
        }

        alerts.sort((a, b) => new Date(a.orderByDate) - new Date(b.orderByDate));

        res.status(200).json({
            success: true,
            count: alerts.length,
            dueTodayCount: alerts.filter(a => a.isOrderDueToday || a.isOverdue).length,
            data: alerts
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 8. PURCHASE ORDERS & KITCHEN ISSUE
// ==========================================

exports.createPurchaseOrder = async (req, res) => {
    try {
        const { poNumber, expectedDeliveryDate, supplier, items, notes } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Purchase order must have items' });
        }

        const autoPo = poNumber || generate4to5DigitCode('PO');
        const po = await PurchaseOrder.create({
            poNumber: autoPo,
            expectedDeliveryDate: expectedDeliveryDate ? new Date(expectedDeliveryDate) : undefined,
            supplier: supplier || '',
            items: items.map(it => ({
                rawMaterial: it.rawMaterialId,
                materialName: it.materialName,
                materialCode: it.materialCode || '',
                storageType: it.storageType || 'Ambient',
                requiredNetQty: Number(it.requiredNetQty) || 0,
                packSize: Number(it.packSize) || 1,
                orderQty: Number(it.orderQty) || 0,
                unit: it.unit || 'kg',
                estimatedRate: Number(it.estimatedRate) || 0,
                status: 'PENDING'
            })),
            notes: notes || ''
        });

        res.status(201).json({ success: true, data: po });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getPurchaseOrders = async (req, res) => {
    try {
        const { status } = req.query;
        let query = {};
        if (status) query.status = status;

        const pos = await PurchaseOrder.find(query).sort({ createdAt: -1 });
        res.status(200).json({ success: true, count: pos.length, data: pos });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.createMaterialIssue = async (req, res) => {
    try {
        const { productionOrderId, kitchenSupervisor, items, notes, buyerName, productName, batches, issueDate, batchCode } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Material issue must have items' });
        }

        const normalizedBatchCode = String(batchCode || '').trim().toUpperCase();
        if (!normalizedBatchCode) {
            return res.status(400).json({ success: false, message: 'Batch code is required' });
        }

        const parsedIssueDate = issueDate ? parseDateSafe(issueDate) : parseDateSafe(new Date().toISOString().slice(0, 10));
        const autoIssueNumber = await generateSequentialIssueNumber(parsedIssueDate);
        const processedItems = [];
        const allActiveMats = await RawMaterial.find({ isActive: true }).select('_id currentStock baseUnit unitWeightKg unitWeightVariants').lean();
        const activeGrnsMap = await buildActiveGrnsMap(allActiveMats);

        let resolvedBuyer = buyerName || '';
        let resolvedProduct = productName || '';
        const numBatches = batches !== undefined && batches !== null && Number(batches) > 0 ? Number(batches) : 1;

        if (productionOrderId) {
            const pOrder = await ProductionOrder.findById(productionOrderId).populate('items.recipe');
            if (pOrder && pOrder.items && pOrder.items.length > 0) {
                const first = pOrder.items[0];
                if (!resolvedProduct) resolvedProduct = first.productName;
                if (!resolvedBuyer) {
                    resolvedBuyer = first.recipe?.buyerName || pOrder.buyerName || 'General';
                }
            }
        }

        for (const it of items) {
            let rawMat = null;
            if (it.rawMaterialId) {
                rawMat = await RawMaterial.findById(it.rawMaterialId);
            }
            if (!rawMat && it.materialName) {
                rawMat = await RawMaterial.findOne({
                    name: { $regex: `^${it.materialName.trim()}$`, $options: 'i' }
                });
            }
            if (!rawMat) continue;

            const rawGrnAllocs = Array.isArray(it.grnAllocations)
                ? it.grnAllocations.filter((a) => a && a.ledgerId && Number(a.quantity) > 0)
                : [];
            const grnAllocSum = rawGrnAllocs.reduce((sum, a) => sum + (Number(a.quantity) || 0), 0);
            const issuedQty = rawGrnAllocs.length > 0
                ? parseFloat(grnAllocSum.toFixed(4))
                : (Number(it.actualIssuedQty) || 0);
            const theoreticalGross = Number(it.theoreticalGrossQty) || 0;

            const selectedUnitWeightKg =
                it.unitWeightKg !== undefined && it.unitWeightKg !== null && it.unitWeightKg !== '' && Number(it.unitWeightKg) > 0
                    ? parseFloat(Number(it.unitWeightKg).toFixed(4))
                    : (rawMat.unitWeightKg || (Array.isArray(rawMat.unitWeightVariants) && rawMat.unitWeightVariants[0]) || null);

            const issuedInKg =
                !isStandardBaseUnit(rawMat.baseUnit) && selectedUnitWeightKg > 0
                    ? issuedQty * selectedUnitWeightKg
                    : issuedQty;
            const variance = issuedInKg - theoreticalGross;
            const variancePercent = theoreticalGross > 0 ? parseFloat(((variance / theoreticalGross) * 100).toFixed(4)) : 0;

            // Deduct total stock from RawMaterial
            const oldStock = rawMat.currentStock;
            const newStock = Math.max(0, parseFloat((rawMat.currentStock - issuedQty).toFixed(4)));
            rawMat.currentStock = newStock;
            await rawMat.save();

            const matGrns = activeGrnsMap.get(String(rawMat._id)) || [];
            const effRemById = new Map(matGrns.map((g) => [String(g.ledgerId), g.remainingQty]));
            const lotsUsedList = [];
            const savedGrnAllocations = [];

            if (rawGrnAllocs.length > 0) {
                let runningBal = oldStock;
                for (const alloc of rawGrnAllocs) {
                    const allocQty = parseFloat((Number(alloc.quantity) || 0).toFixed(4));
                    if (allocQty <= 0) continue;
                    const grnDoc = await StockLedger.findById(alloc.ledgerId);
                    let usedGrnNo = alloc.grnNumber || '';
                    let usedLotNo = alloc.lotNumber || '';
                    let usedRate = rawMat.lastPurchaseRate || 0;

                    if (grnDoc && grnDoc.transactionType === 'GRN') {
                        const effAvail =
                            grnDoc.remainingQuantity !== null && grnDoc.remainingQuantity !== undefined
                                ? Number(grnDoc.remainingQuantity)
                                : (effRemById.has(String(grnDoc._id)) ? effRemById.get(String(grnDoc._id)) : Number(grnDoc.quantity) || 0);
                        grnDoc.remainingQuantity = Math.max(0, parseFloat((effAvail - allocQty).toFixed(4)));
                        await grnDoc.save();
                        usedGrnNo = grnDoc.grnNumber || usedGrnNo;
                        usedLotNo = grnDoc.lotNumber || usedLotNo;
                        usedRate = Number(grnDoc.rate) || usedRate;
                    }

                    runningBal = Math.max(0, parseFloat((runningBal - allocQty).toFixed(4)));
                    const ledgerEntry = await StockLedger.create({
                        rawMaterial: rawMat._id,
                        materialName: rawMat.name,
                        transactionType: 'KITCHEN_ISSUE',
                        quantity: -allocQty,
                        balanceAfter: runningBal,
                        unit: rawMat.baseUnit,
                        unitWeightKg: selectedUnitWeightKg,
                        rate: usedRate,
                        totalAmount: allocQty * usedRate,
                        grnNumber: usedGrnNo,
                        lotNumber: usedLotNo,
                        storageType: rawMat.storageType,
                        referenceId: autoIssueNumber,
                        reason: `Kitchen store issue for ${numBatches} batch(es) of ${resolvedProduct || 'Recipe'}${usedGrnNo ? ` [GRN ${usedGrnNo}]` : ''}${selectedUnitWeightKg ? ` [1 ${rawMat.baseUnit} = ${selectedUnitWeightKg} kg]` : ''}${productionOrderId ? ` (PO #${productionOrderId})` : ''}`,
                        createdBy: kitchenSupervisor || 'Kitchen Supervisor',
                        createdAt: parsedIssueDate
                    });

                    lotsUsedList.push({
                        ledgerId: ledgerEntry._id,
                        grnNumber: usedGrnNo,
                        lotNumber: usedLotNo,
                        quantity: allocQty,
                        rate: usedRate
                    });
                    if (grnDoc) {
                        savedGrnAllocations.push({
                            grnLedgerId: grnDoc._id,
                            grnNumber: usedGrnNo,
                            lotNumber: usedLotNo,
                            quantity: allocQty,
                            enteredQuantity:
                                alloc.enteredQuantity !== undefined && alloc.enteredQuantity !== null && Number(alloc.enteredQuantity) > 0
                                    ? parseFloat(Number(alloc.enteredQuantity).toFixed(4))
                                    : null,
                            enteredUnit: alloc.enteredUnit ? String(alloc.enteredUnit).trim() : '',
                            rate: usedRate
                        });
                    }
                }
            } else {
                const ledgerEntry = await StockLedger.create({
                    rawMaterial: rawMat._id,
                    materialName: rawMat.name,
                    transactionType: 'KITCHEN_ISSUE',
                    quantity: -issuedQty,
                    balanceAfter: newStock,
                    unit: rawMat.baseUnit,
                    unitWeightKg: selectedUnitWeightKg,
                    rate: rawMat.lastPurchaseRate,
                    totalAmount: issuedQty * rawMat.lastPurchaseRate,
                    storageType: rawMat.storageType,
                    referenceId: autoIssueNumber,
                    reason: `Kitchen store issue for ${numBatches} batch(es) of ${resolvedProduct || 'Recipe'}${selectedUnitWeightKg ? ` [1 ${rawMat.baseUnit} = ${selectedUnitWeightKg} kg]` : ''}${productionOrderId ? ` (PO #${productionOrderId})` : ''}`,
                    createdBy: kitchenSupervisor || 'Kitchen Supervisor',
                    createdAt: parsedIssueDate
                });

                lotsUsedList.push({
                    ledgerId: ledgerEntry._id,
                    quantity: issuedQty,
                    rate: rawMat.lastPurchaseRate
                });
            }

            processedItems.push({
                rawMaterial: rawMat._id,
                materialName: rawMat.name,
                openingStock: parseFloat(oldStock.toFixed(4)),
                closingStock: parseFloat(newStock.toFixed(4)),
                theoreticalEdibleQty: Number(it.theoreticalEdibleQty) || 0,
                lossFactor: Number(it.lossFactor) || 1.0,
                theoreticalGrossQty: theoreticalGross,
                actualIssuedQty: issuedQty,
                unit: rawMat.baseUnit,
                unitWeightKg: selectedUnitWeightKg,
                recipeGrossKg: it.recipeGrossKg ? Number(it.recipeGrossKg) : null,
                varianceQty: parseFloat(variance.toFixed(4)),
                variancePercent,
                lotsUsed: lotsUsedList,
                grnAllocations: savedGrnAllocations
            });
        }

        const totalIssuedKg = processedItems.reduce((acc, it) => {
            const qty = Number(it.actualIssuedQty) || 0;
            const u = (it.unit || 'kg').toLowerCase();
            if (u === 'g' || u === 'gm' || u === 'ml') return acc + qty * 0.001;
            if (!['kg', 'g', 'gm', 'l', 'ltr', 'ml'].includes(u) && it.unitWeightKg > 0) {
                return acc + qty * Number(it.unitWeightKg);
            }
            return acc + qty;
        }, 0);

        const issue = await MaterialIssue.create({
            issueNumber: autoIssueNumber,
            productionOrder: productionOrderId || undefined,
            batches: numBatches,
            issueDate: parsedIssueDate,
            kitchenSupervisor: kitchenSupervisor || '',
            buyerName: resolvedBuyer || 'General',
            productName: resolvedProduct || (processedItems[0]?.materialName ? `Recipe for ${processedItems[0].materialName}` : 'Recipe Issue'),
            batchCode: normalizedBatchCode,
            totalIssuedKg: parseFloat(totalIssuedKg.toFixed(4)),
            items: processedItems,
            notes: notes || ''
        });

        res.status(201).json({ success: true, data: issue });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getMaterialIssues = async (req, res) => {
    try {
        const issues = await MaterialIssue.find()
            .sort({ issueDate: -1, createdAt: -1 })
            .populate('productionOrder');
        res.status(200).json({ success: true, count: issues.length, data: issues });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteMaterialIssue = async (req, res) => {
    try {
        const issue = await MaterialIssue.findById(req.params.id);
        if (!issue) {
            return res.status(404).json({ success: false, message: 'Material issue not found' });
        }

        // 1. Undo stock reductions for each raw material & restore per-GRN remaining balances
        for (const it of (issue.items || [])) {
            const issuedQty = Number(it.actualIssuedQty) || 0;
            if (issuedQty > 0) {
                let rawMat = null;
                if (it.rawMaterial) {
                    rawMat = await RawMaterial.findById(it.rawMaterial);
                }
                if (!rawMat && it.materialName) {
                    rawMat = await RawMaterial.findOne({
                        name: { $regex: `^${it.materialName.trim()}$`, $options: 'i' }
                    });
                }
                if (rawMat) {
                    rawMat.currentStock = Math.max(0, parseFloat(((rawMat.currentStock || 0) + issuedQty).toFixed(4)));
                    await rawMat.save();
                }
            }

            if (Array.isArray(it.grnAllocations) && it.grnAllocations.length > 0) {
                for (const alloc of it.grnAllocations) {
                    const allocQty = Number(alloc.quantity) || 0;
                    if (!alloc.grnLedgerId || allocQty <= 0) continue;
                    const grnDoc = await StockLedger.findById(alloc.grnLedgerId);
                    if (grnDoc && grnDoc.transactionType === 'GRN') {
                        const currRem =
                            grnDoc.remainingQuantity !== null && grnDoc.remainingQuantity !== undefined
                                ? Number(grnDoc.remainingQuantity)
                                : 0;
                        const maxQty = Number(grnDoc.quantity) || (currRem + allocQty);
                        grnDoc.remainingQuantity = parseFloat(Math.min(maxQty, currRem + allocQty).toFixed(4));
                        await grnDoc.save();
                    }
                }
            }
        }

        // 2. Remove corresponding StockLedger entries created for this issue
        if (issue.issueNumber) {
            await StockLedger.deleteMany({
                referenceId: issue.issueNumber,
                transactionType: 'KITCHEN_ISSUE'
            });
        }

        const ledgerIds = [];
        (issue.items || []).forEach(it => {
            (it.lotsUsed || []).forEach(l => {
                if (l.ledgerId) ledgerIds.push(l.ledgerId);
            });
        });
        if (ledgerIds.length > 0) {
            await StockLedger.deleteMany({ _id: { $in: ledgerIds } });
        }

        // 3. Delete the issue document itself
        await MaterialIssue.findByIdAndDelete(req.params.id);

        res.status(200).json({
            success: true,
            message: 'Material issue deleted and stock reductions reverted successfully'
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 9. KITCHEN VARIANCE TRACKER & FILLING LOOKUP
// ==========================================

exports.lookupFillingData = async (req, res) => {
    try {
        const { batchCode, shift, productName, buyerName } = req.query;

        if (!batchCode && !productName) {
            return res.status(400).json({ success: false, message: 'Batch code or product name is required' });
        }

        const cleanBatch = String(batchCode || '').trim();
        const cleanProd = String(productName || '').trim().toLowerCase();
        const cleanBuyer = String(buyerName || '').trim().toLowerCase();
        const cleanShift = String(shift || '').trim().toLowerCase();

        const baseQuery = {
            sectionMain: { $regex: 'Filling', $options: 'i' }
        };
        if (cleanBatch) {
            baseQuery['dataList.batch'] = { $regex: `^\\s*${escapeRegex(cleanBatch)}\\s*$`, $options: 'i' };
        }

        const fillingDocs = await Data.find(baseQuery).sort({ createdAt: -1 }).limit(200);

        const normStr = (v) => String(v || '').trim().toLowerCase();

        // Collect all matching items from Filling logs with match priority scores
        const candidates = [];
        for (const doc of fillingDocs) {
            if (!doc.dataList || !Array.isArray(doc.dataList)) continue;
            const docShiftLow = normStr(doc.dayTime || 'Day');
            for (const item of doc.dataList) {
                const batchMatches = cleanBatch
                    ? normStr(item.batch) === cleanBatch.toLowerCase()
                    : true;
                if (!batchMatches) continue;

                const prodMatches = cleanProd ? normStr(item.productName) === cleanProd : false;
                const buyerMatches = cleanBuyer ? normStr(item.buyerName) === cleanBuyer : false;
                const shiftMatches = cleanShift && cleanShift !== 'all' ? docShiftLow === cleanShift : true;

                let score = 0;
                if (prodMatches) score += 8;
                if (buyerMatches) score += 4;
                if (shiftMatches) score += 2;

                candidates.push({
                    doc,
                    item,
                    score,
                    prodMatches,
                    buyerMatches,
                    shiftMatches
                });
            }
        }

        let match = null;
        if (candidates.length > 0) {
            // Pick highest-scoring group (prefer exact product + buyer + shift, fall back to batch match)
            candidates.sort((a, b) => {
                if (b.score !== a.score) return b.score - a.score;
                return new Date(b.doc.createdAt) - new Date(a.doc.createdAt);
            });

            const best = candidates[0];
            const bestProdLow = normStr(best.item.productName);
            const bestBuyerLow = normStr(best.item.buyerName);
            const bestShiftLow = normStr(best.doc.dayTime || 'Day');

            // Aggregate if the same batch + product + shift has multiple filling rows
            const matchingRows = candidates.filter(
                (c) =>
                    normStr(c.item.productName) === bestProdLow &&
                    normStr(c.item.buyerName) === bestBuyerLow &&
                    normStr(c.doc.dayTime || 'Day') === bestShiftLow
            );

            const totalPouchesProduced = matchingRows.reduce(
                (sum, c) => sum + (Number(c.item.pouchQuantity) || 0),
                0
            );
            const totalFilledWastageKg = parseFloat(
                matchingRows
                    .reduce((sum, c) => sum + (Number(c.item.filled) || 0), 0)
                    .toFixed(4)
            );
            const totalEmptyWaste = matchingRows.reduce(
                (sum, c) => sum + (Number(c.item.empty) || 0),
                0
            );

            const rawPackSize = Number(best.item.packSize) || 0;
            const packSizeG =
                rawPackSize > 0
                    ? rawPackSize <= 5
                        ? Math.round(rawPackSize * 1000)
                        : Math.round(rawPackSize)
                    : 250;

            match = {
                date: best.doc.createdAt,
                shift: best.doc.dayTime || 'Day',
                batchCode: best.item.batch || cleanBatch,
                buyerName: best.item.buyerName || buyerName || '',
                productName: best.item.productName || productName || '',
                pouchesFilled: totalPouchesProduced,
                packSizeG,
                emptyPouchWaste: totalEmptyWaste,
                wastageKg: totalFilledWastageKg
            };
        }

        res.status(200).json({
            success: true,
            found: !!match,
            data: match
        });
    } catch (err) {
        console.error('lookupFillingData error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.createKitchenVariance = async (req, res) => {
    try {
        const {
            issueNumber,
            buyerName,
            productName,
            productionDate,
            shift,
            issuedQuantityKg,
            batches,
            totalFilledPouches,
            totalFilledWeightKg,
            totalWastageKg,
            totalYieldKg,
            theoreticalGrossKg,
            varianceKg,
            variancePercent,
            ingredientBreakdown,
            supervisor,
            notes
        } = req.body;

        if (!productName) {
            return res.status(400).json({ success: false, message: 'Product name is required' });
        }

        const issuedKg = parseFloat((Number(issuedQuantityKg) || 0).toFixed(3));
        const finalYieldKg = parseFloat((Number(totalYieldKg) || 0).toFixed(3));
        const finalVarianceKg = parseFloat((finalYieldKg - issuedKg).toFixed(3));
        const finalVariancePct = issuedKg > 0 ? parseFloat(((finalVarianceKg / issuedKg) * 100).toFixed(3)) : 0;

        // Process batches array
        const processedBatches = (batches || []).map(b => {
            const pouches = Number(b.pouchesFilled) || 0;
            const packSize = Number(b.packSizeG) || 250;
            const extra = Number(b.extraWeightG) || 0;
            const actualUnitWeightKg = parseFloat(((packSize + extra) / 1000).toFixed(4));
            const filledWtKg = parseFloat((pouches * actualUnitWeightKg).toFixed(3));
            const waste = parseFloat((Number(b.wastageKg) || 0).toFixed(3));
            const bYield = parseFloat((filledWtKg + waste).toFixed(3));

            return {
                batchCode: (b.batchCode || '').trim(),
                shift: b.shift || 'Day',
                pouchesFilled: pouches,
                packSizeG: packSize,
                extraWeightG: extra,
                actualPouchWeightKg: actualUnitWeightKg,
                filledWeightKg: filledWtKg,
                wastageKg: waste,
                batchYieldKg: bYield
            };
        });

        const batchCodesStr = processedBatches.map(b => b.batchCode).filter(Boolean).join(', ');

        const record = await KitchenVariance.create({
            issueNumber: (issueNumber || '').trim(),
            buyerName: (buyerName || '').trim(),
            productName: productName.trim(),
            productionDate: productionDate ? new Date(productionDate) : new Date(),
            batchNumber: batchCodesStr || (issueNumber || 'Direct Issue'),
            shift: shift || (processedBatches[0]?.shift || 'Day'),
            issuedQuantityKg: issuedKg,
            batches: processedBatches,
            totalFilledPouches: Number(totalFilledPouches) || processedBatches.reduce((a, b) => a + b.pouchesFilled, 0),
            totalFilledWeightKg: parseFloat((Number(totalFilledWeightKg) || processedBatches.reduce((a, b) => a + b.filledWeightKg, 0)).toFixed(3)),
            totalWastageKg: parseFloat((Number(totalWastageKg) || processedBatches.reduce((a, b) => a + b.wastageKg, 0)).toFixed(3)),
            totalYieldKg: finalYieldKg,
            theoreticalGrossKg: parseFloat((Number(theoreticalGrossKg) || 0).toFixed(3)),
            varianceKg: finalVarianceKg,
            variancePercent: finalVariancePct,
            ingredientBreakdown: ingredientBreakdown || [],
            supervisor: supervisor || 'Kitchen Supervisor',
            notes: notes || ''
        });

        res.status(201).json({ success: true, data: record });
    } catch (err) {
        console.error('createKitchenVariance error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getKitchenVariances = async (req, res) => {
    try {
        const { search, shift, buyerName } = req.query;
        let query = {};
        if (shift && shift !== 'All') query.shift = shift;
        if (buyerName && buyerName !== 'All') query.buyerName = buyerName;
        if (search) {
            query.$or = [
                { batchNumber: { $regex: search, $options: 'i' } },
                { productName: { $regex: search, $options: 'i' } },
                { issueNumber: { $regex: search, $options: 'i' } },
                { buyerName: { $regex: search, $options: 'i' } }
            ];
        }

        const records = await KitchenVariance.find(query).sort({ productionDate: -1, createdAt: -1 });
        res.status(200).json({ success: true, count: records.length, data: records });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.getBatchSuggestions = async (req, res) => {
    try {
        const fillingDocs = await Data.find({ sectionMain: 'Filling' })
            .sort({ createdAt: -1 })
            .limit(150)
            .lean();

        const seen = new Set();
        const suggestions = [];

        for (const doc of fillingDocs) {
            const dateIso = doc.createdAt ? new Date(doc.createdAt).toISOString().slice(0, 10) : '';
            const shift = doc.dayTime || 'Day';
            for (const item of (doc.dataList || [])) {
                const rawBatch = String(item.batch || '').trim();
                if (!rawBatch) continue;
                const dedupeKey = `${rawBatch.toLowerCase()}__${(item.productName || '').trim().toLowerCase()}__${shift.toLowerCase()}`;
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);

                suggestions.push({
                    batchCode: rawBatch,
                    buyerName: String(item.buyerName || '').trim(),
                    productName: String(item.productName || '').trim(),
                    shift,
                    date: dateIso,
                    pouchesFilled: Number(item.pouchQuantity) || 0,
                    packSize: item.packSize || ''
                });
            }
        }

        res.status(200).json({ success: true, data: suggestions });
    } catch (err) {
        console.error('getBatchSuggestions error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==========================================
// 10. SLIP ISSUE: KITCHEN REQUISITION & STORE SLIP EXCEL GENERATORS
// ==========================================
function normalizeSlipIngredients(rawList = []) {
    return rawList.map((ing) => {
        const u = String(ing.unit || 'kg').trim().toLowerCase();
        const unitMult = u === 'g' || u === 'gm' || u === 'ml' ? 0.001 : 1;
        const baseEdibleKg = Number(ing.edibleQuantity || 0) * unitMult;
        const lossFactor = Number(ing.lossFactor) || 1.0;
        const baseGrossKg = baseEdibleKg * lossFactor;
        const displayUnit = u === 'g' || u === 'gm' ? 'kg' : u === 'ml' ? 'L' : (ing.unit || 'kg');
        return {
            materialName: String(ing.materialName || '').trim(),
            materialCode: String(ing.materialCode || '').trim(),
            baseEdibleKg,
            lossFactor,
            baseGrossKg,
            unit: displayUnit
        };
    });
}

function sanitizeFilenamePart(str) {
    return String(str || 'Recipe')
        .replace(/[^a-zA-Z0-9_\- ]/g, '')
        .trim()
        .replace(/\s+/g, '_') || 'Recipe';
}

exports.exportKitchenRequisitionSlip = async (req, res) => {
    try {
        const {
            recipeId,
            productName: bodyProductName,
            calcBasis = 'BATCH',
            batches = 1,
            recipeYieldKg: bodyRecipeYieldKg,
            givenYieldKg: bodyGivenYieldKg,
            dateStr = '',
            ingredients: bodyIngredients
        } = req.body || {};

        let recipe = null;
        if (recipeId) {
            recipe = await Recipe.findById(recipeId).lean();
        }

        const productName = bodyProductName || recipe?.productName || 'Recipe';
        const rawIngredients =
            Array.isArray(bodyIngredients) && bodyIngredients.length > 0
                ? bodyIngredients
                : (recipe?.ingredients || []);

        const normalized = normalizeSlipIngredients(rawIngredients);
        const sumEdible = normalized.reduce((s, i) => s + i.baseEdibleKg, 0);
        const stdYield =
            Number(bodyRecipeYieldKg) > 0
                ? Number(bodyRecipeYieldKg)
                : Number(recipe?.batchCookedWeightKg) > 0
                ? Number(recipe.batchCookedWeightKg)
                : sumEdible > 0
                ? sumEdible
                : 100;

        const batchNum = Number(batches) > 0 ? Number(batches) : 1;
        const givenY = Number(bodyGivenYieldKg) > 0 ? Number(bodyGivenYieldKg) : stdYield * batchNum;
        const factor = calcBasis === 'YIELD' && stdYield > 0 ? givenY / stdYield : batchNum;
        const targetYieldKg = calcBasis === 'YIELD' ? givenY : parseFloat((stdYield * batchNum).toFixed(4));

        // Kitchen Requisition = ALL ingredients WITHOUT loss factor (edibleQuantity * scale)
        const excelIngredients = normalized.map((ing) => ({
            materialName: ing.materialName,
            materialCode: ing.materialCode,
            kitchenQtyKg: parseFloat((ing.baseEdibleKg * factor).toFixed(4)),
            unit: ing.unit
        }));

        const buffer = buildKitchenRequisitionExcel({
            productName,
            dateStr,
            targetYieldKg,
            ingredients: excelIngredients
        });

        const safeName = sanitizeFilenamePart(productName);
        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="Kitchen_Requisition_${safeName}.xlsx"`
        );
        return res.status(200).send(buffer);
    } catch (err) {
        console.error('exportKitchenRequisitionSlip error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};

exports.exportStoreSlip = async (req, res) => {
    try {
        const {
            recipeId,
            productName: bodyProductName,
            buyerName: bodyBuyerName,
            calcBasis = 'BATCH',
            batches = 1,
            recipeYieldKg: bodyRecipeYieldKg,
            givenYieldKg: bodyGivenYieldKg,
            dateStr = '',
            issueSlipNo = '',
            batchNo = '',
            ingredients: bodyIngredients
        } = req.body || {};

        let recipe = null;
        if (recipeId) {
            recipe = await Recipe.findById(recipeId).lean();
        }

        const productName = bodyProductName || recipe?.productName || 'Recipe';
        const buyerName = bodyBuyerName || recipe?.buyerName || '';
        const rawIngredients =
            Array.isArray(bodyIngredients) && bodyIngredients.length > 0
                ? bodyIngredients
                : (recipe?.ingredients || []);

        const normalized = normalizeSlipIngredients(rawIngredients);
        const sumEdible = normalized.reduce((s, i) => s + i.baseEdibleKg, 0);
        const stdYield =
            Number(bodyRecipeYieldKg) > 0
                ? Number(bodyRecipeYieldKg)
                : Number(recipe?.batchCookedWeightKg) > 0
                ? Number(recipe.batchCookedWeightKg)
                : sumEdible > 0
                ? sumEdible
                : 100;

        const batchNum = Number(batches) > 0 ? Number(batches) : 1;
        const givenY = Number(bodyGivenYieldKg) > 0 ? Number(bodyGivenYieldKg) : stdYield * batchNum;

        // Store Slip = ALL ingredients AFTER loss factor (edibleQuantity * lossFactor)
        // Column F stores 1-batch/standard-yield gross qty; F5 = baseRef, G5 = targetRef; Col G = =F{r}/$F$5*$G$5
        const baseRefValue = calcBasis === 'YIELD' ? stdYield : 1;
        const targetRefValue = calcBasis === 'YIELD' ? givenY : batchNum;

        const excelIngredients = normalized.map((ing) => ({
            materialName: ing.materialName,
            materialCode: ing.materialCode,
            storeBaseGrossKg: parseFloat(ing.baseGrossKg.toFixed(4)),
            unit: ing.unit
        }));

        const buffer = buildStoreSlipExcel({
            productName,
            buyerName,
            dateStr,
            issueSlipNo,
            batchNo,
            baseRefValue,
            targetRefValue,
            ingredients: excelIngredients
        });

        const safeName = sanitizeFilenamePart(productName);
        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="Store_Slip_${safeName}.xlsx"`
        );
        return res.status(200).send(buffer);
    } catch (err) {
        console.error('exportStoreSlip error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
};


