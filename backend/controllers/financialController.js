const xlsx = require('xlsx');
const FinancialRecord = require('../models/financialRecordModel');
const FinancialRateConfig = require('../models/financialRateConfigModel');
const Data = require('../models/dataModel');
const Container = require('../models/containerModel');
const Category = require('../models/categoryModel');
const Product = require('../models/productModel');
const Recipe = require('../models/recipeModel');
const MaterialIssue = require('../models/materialIssueModel');
const RawMaterial = require('../models/rawMaterialModel');
const { getActiveYear } = require('../utils/appYear');

const cleanNum = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return parseFloat(n.toFixed(2));
};

const cleanNullableNum = (val) => {
    if (val === null || val === undefined || String(val).trim() === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return null;
    return parseFloat(n.toFixed(2));
};

const normKey = (s) => String(s || '').trim().toLowerCase();

const normalizePackSizeNum = (val) => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') {
        if (!Number.isFinite(val) || val <= 0 || val > 50) return null;
        return parseFloat(val.toFixed(4));
    }
    const str = String(val).trim().toLowerCase();
    const m = str.match(/(\d+(?:\.\d+)?)/);
    if (!m) return null;
    let num = parseFloat(m[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (str.includes('g') && !str.includes('kg')) {
        num = num / 1000;
    } else if (num > 10) {
        num = num / 1000;
    }
    if (num <= 0 || num > 50) return null;
    return parseFloat(num.toFixed(4));
};

const normalizeRecord = (doc, year, month, monthErpRef = null) => {
    const manualRmProduction = cleanNullableNum(doc?.rm?.production);

    const revExport = cleanNum(monthErpRef?.autoRevenueExport);
    const revDomestic = cleanNum(monthErpRef?.autoRevenueDomestic);
    const totalRevenue = parseFloat((revExport + revDomestic).toFixed(2));

    const erpRmProduction = cleanNum(monthErpRef?.kitchenIssueRmCost);
    const rmProductionAuto = manualRmProduction === null;

    const rmProduction = rmProductionAuto ? erpRmProduction : manualRmProduction;
    const rmRnd = cleanNum(doc?.rm?.rnd);
    const rmPantry = cleanNum(doc?.rm?.pantry);
    const rmExpenseTotal = parseFloat((rmRnd + rmPantry).toFixed(2));
    const rmTotal = parseFloat((rmProduction + rmRnd + rmPantry).toFixed(2));

    const salStaff = cleanNum(doc?.salary?.staff);
    const salWorkers = cleanNum(doc?.salary?.workers);
    const salaryTotal = parseFloat((salStaff + salWorkers).toFixed(2));

    const rent = cleanNum(doc?.rent);
    const electricity = cleanNum(doc?.electricity);
    const gas = cleanNum(doc?.gas);

    const wasteFg = cleanNum(doc?.wastage?.fg);
    const wastePouch = cleanNum(doc?.wastage?.pouch);
    const wastePackingMat = cleanNum(doc?.wastage?.packingMat);
    const wasteKgCost = cleanNum(doc?.wastage?.wastageKgCost);
    const wastageTotal = parseFloat((wasteFg + wastePouch + wastePackingMat + wasteKgCost).toFixed(2));

    const misc = cleanNum(doc?.misc);
    const miscNote = String(doc?.miscNote || '').trim();

    const festBonus = cleanNum(doc?.festivities?.bonus);
    const festGifts = cleanNum(doc?.festivities?.gifts);
    const festFood = cleanNum(doc?.festivities?.food);
    const festivitiesTotal = parseFloat((festBonus + festGifts + festFood).toFixed(2));

    const maintenance = cleanNum(doc?.maintenance);
    const maintenanceNote = String(doc?.maintenanceNote || '').trim();

    // Total Operating Expenses = Salary (Staff + Workers) + Rent + Electricity + Gas + RM (R&D + Pantry) + Wastage + Misc + Festivities + Maintenance
    // (RM Production is tracked separately and excluded from operating expenses)
    const totalExpenses = parseFloat(
        (
            rmExpenseTotal +
            salaryTotal +
            rent +
            electricity +
            gas +
            wastageTotal +
            misc +
            festivitiesTotal +
            maintenance
        ).toFixed(2)
    );

    const fixedCosts = parseFloat((rent + salStaff + maintenance).toFixed(2));
    const variableCosts = parseFloat((totalExpenses - fixedCosts).toFixed(2));
    const netProfit = parseFloat((totalRevenue - totalExpenses).toFixed(2));
    const profitMarginPct =
        totalRevenue > 0 ? parseFloat(((netProfit / totalRevenue) * 100).toFixed(2)) : 0;

    const pouchesProducedOverride =
        doc?.pouchesProducedOverride !== undefined &&
        doc?.pouchesProducedOverride !== null &&
        doc?.pouchesProducedOverride !== '' &&
        Number(doc.pouchesProducedOverride) >= 0
            ? Math.round(Number(doc.pouchesProducedOverride))
            : null;

    const hasEntry = Boolean(
        totalRevenue > 0 ||
            totalExpenses > 0 ||
            miscNote ||
            maintenanceNote ||
            pouchesProducedOverride !== null
    );

    return {
        _id: doc?._id || null,
        year: Number(year),
        month: Number(month),
        hasEntry,
        manualOverrides: {
            rmProduction: manualRmProduction
        },
        autoFilled: {
            revenueExport: true,
            revenueDomestic: true,
            rmProduction: rmProductionAuto
        },
        revenue: {
            export: revExport,
            domestic: revDomestic,
            total: totalRevenue
        },
        rm: {
            production: rmProduction,
            rnd: rmRnd,
            pantry: rmPantry,
            expenseTotal: rmExpenseTotal,
            total: rmExpenseTotal,
            totalWithProduction: rmTotal
        },
        salary: {
            staff: salStaff,
            workers: salWorkers,
            total: salaryTotal
        },
        rent,
        electricity,
        gas,
        wastage: {
            fg: wasteFg,
            pouch: wastePouch,
            packingMat: wastePackingMat,
            wastageKgCost: wasteKgCost,
            total: wastageTotal
        },
        misc,
        miscNote,
        festivities: {
            bonus: festBonus,
            gifts: festGifts,
            food: festFood,
            total: festivitiesTotal
        },
        maintenance,
        maintenanceNote,
        pouchesProducedOverride,
        totals: {
            totalRevenue,
            totalExpenses,
            fixedCosts,
            variableCosts,
            netProfit,
            profitMarginPct
        },
        updatedBy: doc?.updatedBy || '',
        updatedAt: doc?.updatedAt || null
    };
};

// Build monthly ERP reference & auto-fill values for all 12 months of a given year
const buildMonthlyErpReferences = async (year) => {
    const startOfYear = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const endOfYear = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

    const refs = {};
    for (let m = 1; m <= 12; m++) {
        refs[m] = {
            autoRevenueExport: 0,
            autoRevenueDomestic: 0,
            dispatchedPouchesExport: 0,
            dispatchedPouchesDomestic: 0,
            kitchenIssueRmCost: 0,
            kitchenIssueCount: 0,
            workerSalaryRef: 0,
            totalWorkersManShifts: 0,
            pouchesFilled: 0,
            pouchesPacked: 0,
            pouchesDispatched: 0,
            emptyWastagePouches: 0,
            emptyPouchWastageCostRef: 0,
            leakedXrayPouches: 0,
            fgWastageCostRef: 0,
            fillingWastageKg: 0,
            wastageKgCostRef: 0
        };
    }

    const [shiftDocs, dispatchedContainers, products, recipes, rateConfig, issueDocs, rawMats] = await Promise.all([
        Data.find(
            { createdAt: { $gte: startOfYear, $lte: endOfYear } },
            'sectionMain dayTime createdAt dataList.buyerName dataList.productName dataList.packSize dataList.container dataList.workersQuantity dataList.pouchQuantity dataList.pouchPacked dataList.empty dataList.filled dataList.leaked dataList.foreignMatter'
        ).lean(),
        Container.find(
            { status: 'Dispatched' },
            'name type dispatchedAt createdAt list'
        ).lean(),
        Product.find({}, 'buyer name packSize processingCostPerPouch revenueChannel').lean(),
        Recipe.find({}, 'buyerName productName packSizes batchCookedWeightKg cookedBatchWeight ingredients').lean(),
        FinancialRateConfig.findOne({ key: 'GLOBAL' }).lean(),
        MaterialIssue.find(
            { issueDate: { $gte: startOfYear, $lte: endOfYear } },
            'issueDate createdAt items.rawMaterial items.materialName items.actualIssuedQty items.grnAllocations items.lotsUsed'
        ).lean(),
        RawMaterial.find({}, 'name baseUnit unitWeightKg unitWeightVariants averagePurchaseRate lastPurchaseRate').lean()
    ]);

    // 1. Processing Cost maps (Revenue: Product Exception > Buyer Default)
    const buyerProcRateMap = new Map();
    (rateConfig?.buyerProcessingRates || []).forEach((br) => {
        const bKey = normKey(br.buyer);
        if (bKey && br.rate !== null && br.rate !== undefined && Number(br.rate) >= 0) {
            buyerProcRateMap.set(bKey, {
                rate: Number(br.rate),
                channel: String(br.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
            });
        }
    });

    const prodProcOverrideByBuyerAndName = new Map();
    const prodProcOverrideByName = new Map();
    (rateConfig?.productProcessingOverrides || []).forEach((ov) => {
        const bKey = normKey(ov.buyer);
        const pKey = normKey(ov.productName);
        if (!pKey) return;
        const info = {
            rate: Number(ov.rate) || 0,
            channel: String(ov.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
        };
        if (bKey) prodProcOverrideByBuyerAndName.set(`${bKey}|||${pKey}`, info);
        if (!prodProcOverrideByName.has(pKey)) prodProcOverrideByName.set(pKey, info);
    });

    // 2. Pouch Cost maps (Empty Pouch Cost: Product Exception > Pack Size Default)
    const packSizePouchCostMap = new Map();
    (rateConfig?.packSizeRates || []).forEach((pr) => {
        const ps = normalizePackSizeNum(pr.packSize);
        if (ps !== null && pr.rate !== null && pr.rate !== undefined && Number(pr.rate) >= 0) {
            packSizePouchCostMap.set(ps, Number(pr.rate));
        }
    });

    const pouchOverrideByBuyerAndName = new Map();
    const pouchOverrideByName = new Map();
    (rateConfig?.productOverrides || []).forEach((ov) => {
        const bKey = normKey(ov.buyer);
        const pKey = normKey(ov.productName);
        if (!pKey) return;
        const rate = Number(ov.rate) || 0;
        if (bKey) pouchOverrideByBuyerAndName.set(`${bKey}|||${pKey}`, rate);
        if (!pouchOverrideByName.has(pKey)) pouchOverrideByName.set(pKey, rate);
    });

    // 3. Fallback pack size lookup per (buyer, product)
    const fallbackPsByBuyerAndName = new Map();
    const fallbackPsByName = new Map();

    products.forEach((p) => {
        const bKey = normKey(p.buyer);
        const pKey = normKey(p.name);
        const ps = normalizePackSizeNum(p.packSize);
        if (ps !== null) {
            if (bKey && pKey) fallbackPsByBuyerAndName.set(`${bKey}|||${pKey}`, ps);
            if (pKey && !fallbackPsByName.has(pKey)) fallbackPsByName.set(pKey, ps);
        }
    });

    recipes.forEach((r) => {
        const bKey = normKey(r.buyerName);
        const pKey = normKey(r.productName);
        const ps = Array.isArray(r.packSizes) && r.packSizes.length > 0 ? normalizePackSizeNum(r.packSizes[0]) : null;
        if (ps !== null) {
            if (bKey && pKey && !fallbackPsByBuyerAndName.has(`${bKey}|||${pKey}`)) {
                fallbackPsByBuyerAndName.set(`${bKey}|||${pKey}`, ps);
            }
            if (pKey && !fallbackPsByName.has(pKey)) {
                fallbackPsByName.set(pKey, ps);
            }
        }
    });

    shiftDocs.forEach((doc) => {
        (doc.dataList || []).forEach((it) => {
            const ps = normalizePackSizeNum(it.packSize);
            if (ps === null) return;
            const bKey = normKey(it.buyerName);
            const pKey = normKey(it.productName);
            if (bKey && pKey && !fallbackPsByBuyerAndName.has(`${bKey}|||${pKey}`)) {
                fallbackPsByBuyerAndName.set(`${bKey}|||${pKey}`, ps);
            }
            if (pKey && !fallbackPsByName.has(pKey)) {
                fallbackPsByName.set(pKey, ps);
            }
        });
    });

    // Processing Cost lookup (drives Revenue)
    const lookupProductRate = (buyerName, productName) => {
        const bKey = normKey(buyerName);
        const pKey = normKey(productName);

        // Priority 1: Exclusive Product Processing Cost Override
        const exclusive =
            (bKey && prodProcOverrideByBuyerAndName.get(`${bKey}|||${pKey}`)) ||
            prodProcOverrideByName.get(pKey);
        if (exclusive) return exclusive;

        // Priority 2: Buyer Default Processing Cost
        if (bKey && buyerProcRateMap.has(bKey)) {
            return buyerProcRateMap.get(bKey);
        }

        return { rate: 0, channel: 'Export' };
    };

    // Pouch Cost lookup (drives Empty Pouch Wastage Cost ref)
    const lookupPouchCost = (buyerName, productName, rawPackSize) => {
        const bKey = normKey(buyerName);
        const pKey = normKey(productName);

        const exclusive =
            (bKey && pouchOverrideByBuyerAndName.has(`${bKey}|||${pKey}`))
                ? pouchOverrideByBuyerAndName.get(`${bKey}|||${pKey}`)
                : pouchOverrideByName.has(pKey)
                ? pouchOverrideByName.get(pKey)
                : null;
        if (exclusive !== null) return exclusive;

        const ps =
            normalizePackSizeNum(rawPackSize) ||
            (bKey && fallbackPsByBuyerAndName.get(`${bKey}|||${pKey}`)) ||
            fallbackPsByName.get(pKey);
        if (ps !== null && packSizePouchCostMap.has(ps)) {
            return packSizePouchCostMap.get(ps);
        }
        return 0;
    };

    const rmRateById = new Map();
    const rmRateByName = new Map();
    const rmPerKgRateById = new Map();
    const rmPerKgRateByName = new Map();
    rawMats.forEach((rm) => {
        const rate = Number(rm.averagePurchaseRate) || Number(rm.lastPurchaseRate) || 0;
        const baseU = String(rm.baseUnit || 'kg').trim().toLowerCase();
        let perKgRate = rate;
        if (baseU === 'g' || baseU === 'gm' || baseU === 'ml') {
            perKgRate = rate * 1000;
        } else if (!['kg', 'kgs', 'l', 'ltr', 'litre', 'liter'].includes(baseU)) {
            const wt =
                Number(rm.unitWeightKg) > 0
                    ? Number(rm.unitWeightKg)
                    : Array.isArray(rm.unitWeightVariants) && Number(rm.unitWeightVariants[0]) > 0
                    ? Number(rm.unitWeightVariants[0])
                    : 0;
            perKgRate = wt > 0 ? rate / wt : rate;
        }
        rmRateById.set(String(rm._id), rate);
        rmPerKgRateById.set(String(rm._id), perKgRate);
        if (rm.name) {
            rmRateByName.set(normKey(rm.name), rate);
            rmPerKgRateByName.set(normKey(rm.name), perKgRate);
        }
    });

    // Compute Recipe RM cost per cooked kg (used for FG wastage & Wastage (kg) = FG cost - Pouch cost)
    const recipeRmCostPerKgByBuyerAndName = new Map();
    const recipeRmCostPerKgByName = new Map();
    recipes.forEach((r) => {
        const bKey = normKey(r.buyerName);
        const pKey = normKey(r.productName);
        if (!pKey || !Array.isArray(r.ingredients) || r.ingredients.length === 0) return;

        let batchRmCost = 0;
        let sumIngKg = 0;
        r.ingredients.forEach((ing) => {
            const u = String(ing.unit || 'kg').trim().toLowerCase();
            const mult = u === 'g' || u === 'gm' || u === 'ml' ? 0.001 : 1;
            const edibleKg = (Number(ing.edibleQuantity) || 0) * mult;
            const grossKg = edibleKg * (Number(ing.lossFactor) || 1.0);
            sumIngKg += edibleKg;
            const perKgRate =
                (ing.rawMaterial && rmPerKgRateById.get(String(ing.rawMaterial))) ||
                (ing.materialName && rmPerKgRateByName.get(normKey(ing.materialName))) ||
                0;
            batchRmCost += grossKg * perKgRate;
        });

        const cookedKg =
            Number(r.batchCookedWeightKg) > 0
                ? Number(r.batchCookedWeightKg)
                : Number(r.cookedBatchWeight) > 0
                ? Number(r.cookedBatchWeight)
                : sumIngKg;
        if (cookedKg > 0 && batchRmCost > 0) {
            const costPerKg = batchRmCost / cookedKg;
            if (bKey) recipeRmCostPerKgByBuyerAndName.set(`${bKey}|||${pKey}`, costPerKg);
            if (!recipeRmCostPerKgByName.has(pKey)) recipeRmCostPerKgByName.set(pKey, costPerKg);
        }
    });

    const lookupRmCostPerKg = (buyerName, productName) => {
        const bKey = normKey(buyerName);
        const pKey = normKey(productName);
        return (
            (bKey && recipeRmCostPerKgByBuyerAndName.get(`${bKey}|||${pKey}`)) ||
            recipeRmCostPerKgByName.get(pKey) ||
            0
        );
    };

    const lookupEffectivePackSize = (buyerName, productName, rawPackSize) => {
        const bKey = normKey(buyerName);
        const pKey = normKey(productName);
        return (
            normalizePackSizeNum(rawPackSize) ||
            (bKey && fallbackPsByBuyerAndName.get(`${bKey}|||${pKey}`)) ||
            fallbackPsByName.get(pKey) ||
            0.25
        );
    };

    // Index all dispatched container names across all time so direct Dispatch shift rows aren't double-counted
    const dispatchedContainerNameSet = new Set(
        dispatchedContainers.map((c) => normKey(c.name)).filter(Boolean)
    );

    // Pre-aggregate actual packed pouches per (containerName, buyerName, productName) from Dispatch shift logs (across all dates for containers dispatched in this year)
    const yearDispatchedContainers = dispatchedContainers.filter((c) => {
        const dt = new Date(c.dispatchedAt || c.createdAt);
        return !isNaN(dt.getTime()) && dt >= startOfYear && dt <= endOfYear;
    });

    const packedByContainerSku = new Map();
    if (yearDispatchedContainers.length > 0) {
        const targetContNames = yearDispatchedContainers.map((c) => c.name).filter(Boolean);
        const contDispatchDocs = await Data.find(
            {
                sectionMain: 'Dispatch',
                'dataList.container': { $in: targetContNames }
            },
            'dataList.container dataList.buyerName dataList.productName dataList.pouchPacked'
        ).lean();

        contDispatchDocs.forEach((doc) => {
            (doc.dataList || []).forEach((it) => {
                const cKey = normKey(it.container);
                if (!cKey) return;
                const skuKey = `${cKey}|||${normKey(it.buyerName)}|||${normKey(it.productName)}`;
                packedByContainerSku.set(
                    skuKey,
                    (packedByContainerSku.get(skuKey) || 0) + (Number(it.pouchPacked) || 0)
                );
            });
        });
    }

    // 1. Dispatched Containers in this year -> Dispatched Pouches & Auto Revenue (Export / Domestic)
    yearDispatchedContainers.forEach((cont) => {
        const dt = new Date(cont.dispatchedAt || cont.createdAt);
        const m = dt.getUTCMonth() + 1;
        if (!refs[m]) return;

        const contChannel = String(cont.type || 'Export').toLowerCase() === 'domestic' ? 'Domestic' : 'Export';
        const cKey = normKey(cont.name);

        (cont.list || []).forEach((item) => {
            const skuKey = `${cKey}|||${normKey(item.buyerName)}|||${normKey(item.productName)}`;
            const actualPacked = packedByContainerSku.get(skuKey) || 0;
            const pouches = actualPacked > 0 ? actualPacked : (Number(item.pouch) || 0);
            if (pouches <= 0) return;

            const prodInfo = lookupProductRate(item.buyerName, item.productName, item.packSize);
            const revAmt = pouches * prodInfo.rate;

            refs[m].pouchesDispatched += pouches;
            if (contChannel === 'Domestic') {
                refs[m].dispatchedPouchesDomestic += pouches;
                refs[m].autoRevenueDomestic += revAmt;
            } else {
                refs[m].dispatchedPouchesExport += pouches;
                refs[m].autoRevenueExport += revAmt;
            }
        });
    });

    // 2. Shift Data -> Workers Cost (@ ₹900/worker), Filling/Dispatch totals, and non-container Dispatch rows
    const seenWorkerSlots = new Set();
    shiftDocs.forEach((doc) => {
        if (!doc.createdAt) return;
        const dt = new Date(doc.createdAt);
        const m = dt.getUTCMonth() + 1;
        if (!refs[m]) return;

        const list = Array.isArray(doc.dataList) ? doc.dataList : [];
        if (list.length === 0) return;

        const dateIso = dt.toISOString().slice(0, 10);
        const shift = String(doc.dayTime || 'Day').trim().toLowerCase() === 'night' ? 'Night' : 'Day';
        const sec = String(doc.sectionMain || '').trim();

        const workerSlotKey = `${dateIso}|||${shift}|||${sec}`;
        if (!seenWorkerSlots.has(workerSlotKey)) {
            seenWorkerSlots.add(workerSlotKey);
            const workers = Number(list[0]?.workersQuantity) || 0;
            if (workers > 0) {
                refs[m].totalWorkersManShifts += workers;
                refs[m].workerSalaryRef += workers * 900;
            }
        }

        if (sec === 'Filling') {
            list.forEach((it) => {
                refs[m].pouchesFilled += Number(it.pouchQuantity) || 0;
                const emptyCount = Number(it.empty) || 0;
                refs[m].emptyWastagePouches += emptyCount;
                if (emptyCount > 0) {
                    const pCost = lookupPouchCost(it.buyerName, it.productName, it.packSize);
                    refs[m].emptyPouchWastageCostRef += emptyCount * pCost;
                }
                const fillWasteKg = Number(it.filled) || 0;
                refs[m].fillingWastageKg += fillWasteKg;
                if (fillWasteKg > 0) {
                    // Wastage (kg) cost = FG cost - Pouch cost of the same pouch -> food content cost per kg
                    const rmCostPerKg = lookupRmCostPerKg(it.buyerName, it.productName);
                    if (rmCostPerKg > 0) {
                        refs[m].wastageKgCostRef += fillWasteKg * rmCostPerKg;
                    } else {
                        const psKg = lookupEffectivePackSize(it.buyerName, it.productName, it.packSize);
                        const procCost = lookupProductRate(it.buyerName, it.productName).rate || 0;
                        const pCost = lookupPouchCost(it.buyerName, it.productName, it.packSize);
                        const netPerPouch = Math.max(0, procCost - pCost);
                        if (psKg > 0 && netPerPouch > 0) {
                            refs[m].wastageKgCostRef += (fillWasteKg / psKg) * netPerPouch;
                        }
                    }
                }
            });
        } else if (sec === 'Dispatch') {
            list.forEach((it) => {
                const packed = Number(it.pouchPacked) || 0;
                refs[m].pouchesPacked += packed;
                const leakedXray = (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0);
                refs[m].leakedXrayPouches += leakedXray;
                if (leakedXray > 0) {
                    const psKg = lookupEffectivePackSize(it.buyerName, it.productName, it.packSize);
                    const rmCostPerKg = lookupRmCostPerKg(it.buyerName, it.productName);
                    const pCost = lookupPouchCost(it.buyerName, it.productName, it.packSize);
                    const procCost = lookupProductRate(it.buyerName, it.productName).rate || 0;
                    const fgUnitCost =
                        rmCostPerKg > 0
                            ? rmCostPerKg * psKg + pCost
                            : procCost > 0
                            ? procCost
                            : pCost;
                    refs[m].fgWastageCostRef += leakedXray * fgUnitCost;
                }

                // Count direct Dispatch shift rows that are NOT already covered by a dispatched Container manifest
                const cKey = normKey(it.container);
                if (packed > 0 && (!cKey || !dispatchedContainerNameSet.has(cKey))) {
                    const prodInfo = lookupProductRate(it.buyerName, it.productName, it.packSize);
                    const revAmt = packed * prodInfo.rate;
                    refs[m].pouchesDispatched += packed;
                    if (prodInfo.channel === 'Domestic') {
                        refs[m].dispatchedPouchesDomestic += packed;
                        refs[m].autoRevenueDomestic += revAmt;
                    } else {
                        refs[m].dispatchedPouchesExport += packed;
                        refs[m].autoRevenueExport += revAmt;
                    }
                }
            });
        }
    });

    // 3. Kitchen Material Issue History -> RM Production Cost (sum of all Kitchen Issues in month)
    issueDocs.forEach((iss) => {
        const dt = new Date(iss.issueDate || iss.createdAt);
        if (isNaN(dt.getTime())) return;
        const m = dt.getUTCMonth() + 1;
        if (!refs[m]) return;

        refs[m].kitchenIssueCount += 1;

        (iss.items || []).forEach((it) => {
            let itemCost = 0;
            if (Array.isArray(it.grnAllocations) && it.grnAllocations.length > 0) {
                it.grnAllocations.forEach((ga) => {
                    itemCost += (Number(ga.quantity) || 0) * (Number(ga.rate) || 0);
                });
            } else if (Array.isArray(it.lotsUsed) && it.lotsUsed.length > 0) {
                it.lotsUsed.forEach((lu) => {
                    itemCost += (Number(lu.quantity) || 0) * (Number(lu.rate) || 0);
                });
            }
            if (itemCost <= 0) {
                const fallbackRate =
                    (it.rawMaterial && rmRateById.get(String(it.rawMaterial))) ||
                    (it.materialName && rmRateByName.get(normKey(it.materialName))) ||
                    0;
                itemCost = (Number(it.actualIssuedQty) || 0) * fallbackRate;
            }
            refs[m].kitchenIssueRmCost += itemCost;
        });
    });

    // Round cleanly
    for (let m = 1; m <= 12; m++) {
        refs[m].autoRevenueExport = parseFloat(refs[m].autoRevenueExport.toFixed(2));
        refs[m].autoRevenueDomestic = parseFloat(refs[m].autoRevenueDomestic.toFixed(2));
        refs[m].dispatchedPouchesExport = Math.round(refs[m].dispatchedPouchesExport);
        refs[m].dispatchedPouchesDomestic = Math.round(refs[m].dispatchedPouchesDomestic);
        refs[m].pouchesDispatched = Math.round(refs[m].pouchesDispatched);
        refs[m].kitchenIssueRmCost = parseFloat(refs[m].kitchenIssueRmCost.toFixed(2));
        refs[m].workerSalaryRef = parseFloat(refs[m].workerSalaryRef.toFixed(2));
        refs[m].pouchesFilled = Math.round(refs[m].pouchesFilled);
        refs[m].pouchesPacked = Math.round(refs[m].pouchesPacked);
        refs[m].emptyWastagePouches = Math.round(refs[m].emptyWastagePouches);
        refs[m].emptyPouchWastageCostRef = parseFloat(refs[m].emptyPouchWastageCostRef.toFixed(2));
        refs[m].leakedXrayPouches = Math.round(refs[m].leakedXrayPouches);
        refs[m].fgWastageCostRef = parseFloat(refs[m].fgWastageCostRef.toFixed(2));
        refs[m].fillingWastageKg = parseFloat(refs[m].fillingWastageKg.toFixed(2));
        refs[m].wastageKgCostRef = parseFloat(refs[m].wastageKgCostRef.toFixed(2));
    }

    return refs;
};

exports.getFinancialOverview = async (req, res) => {
    try {
        const activeYear = await getActiveYear();
        const yearParam = Number(req.query.year);
        const year =
            Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100
                ? yearParam
                : activeYear;

        const [yearDocs, prevYearDecDoc, erpRefs, prevYearErpRefs] = await Promise.all([
            FinancialRecord.find({ year }).lean(),
            FinancialRecord.findOne({ year: year - 1, month: 12 }).lean(),
            buildMonthlyErpReferences(year),
            buildMonthlyErpReferences(year - 1)
        ]);

        const byMonth = new Map();
        yearDocs.forEach((d) => byMonth.set(Number(d.month), d));

        const months = [];
        for (let m = 1; m <= 12; m++) {
            months.push(normalizeRecord(byMonth.get(m), year, m, erpRefs[m]));
        }

        const prevYearDec = normalizeRecord(prevYearDecDoc, year - 1, 12, prevYearErpRefs[12]);

        return res.status(200).json({
            success: true,
            year,
            months,
            prevYearDec,
            erpRefs
        });
    } catch (err) {
        console.error('getFinancialOverview error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.upsertFinancialMonth = async (req, res) => {
    try {
        const year = Number(req.params.year);
        const month = Number(req.params.month);

        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            return res.status(400).json({ success: false, message: 'Valid year is required' });
        }
        if (!Number.isInteger(month) || month < 1 || month > 12) {
            return res.status(400).json({ success: false, message: 'Month must be between 1 and 12' });
        }

        const body = req.body || {};
        const pouchesOverrideRaw = body.pouchesProducedOverride;
        const pouchesProducedOverride =
            pouchesOverrideRaw !== undefined &&
            pouchesOverrideRaw !== null &&
            String(pouchesOverrideRaw).trim() !== '' &&
            Number(pouchesOverrideRaw) >= 0
                ? Math.round(Number(pouchesOverrideRaw))
                : null;

        const updatePayload = {
            year,
            month,
            rm: {
                production: cleanNullableNum(body?.rm?.production),
                rnd: cleanNum(body?.rm?.rnd),
                pantry: cleanNum(body?.rm?.pantry)
            },
            salary: {
                staff: cleanNum(body?.salary?.staff),
                workers: cleanNum(body?.salary?.workers)
            },
            rent: cleanNum(body?.rent),
            electricity: cleanNum(body?.electricity),
            gas: cleanNum(body?.gas),
            wastage: {
                fg: cleanNum(body?.wastage?.fg),
                pouch: cleanNum(body?.wastage?.pouch),
                packingMat: cleanNum(body?.wastage?.packingMat),
                wastageKgCost: cleanNum(body?.wastage?.wastageKgCost)
            },
            misc: cleanNum(body?.misc),
            miscNote: String(body?.miscNote || '').trim(),
            festivities: {
                bonus: cleanNum(body?.festivities?.bonus),
                gifts: cleanNum(body?.festivities?.gifts),
                food: cleanNum(body?.festivities?.food)
            },
            maintenance: cleanNum(body?.maintenance),
            maintenanceNote: String(body?.maintenanceNote || '').trim(),
            pouchesProducedOverride,
            updatedBy: req.user?.fname || req.user?.email || 'Admin'
        };

        const [saved, erpRefs] = await Promise.all([
            FinancialRecord.findOneAndUpdate(
                { year, month },
                { $set: updatePayload },
                { new: true, upsert: true, setDefaultsOnInsert: true }
            ).lean(),
            buildMonthlyErpReferences(year)
        ]);

        return res.status(200).json({
            success: true,
            message: 'Financial data saved',
            data: normalizeRecord(saved, year, month, erpRefs[month])
        });
    } catch (err) {
        console.error('upsertFinancialMonth error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.copyPreviousFinancialMonth = async (req, res) => {
    try {
        const year = Number(req.params.year);
        const month = Number(req.params.month);
        const mode = String(req.body?.mode || 'ALL').toUpperCase();

        if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
            return res.status(400).json({ success: false, message: 'Valid year and month are required' });
        }

        const prevYear = month === 1 ? year - 1 : year;
        const prevMonth = month === 1 ? 12 : month - 1;

        const prevDoc = await FinancialRecord.findOne({ year: prevYear, month: prevMonth }).lean();
        if (!prevDoc) {
            return res.status(404).json({
                success: false,
                message: `No financial entry found for ${prevMonth}/${prevYear} to copy`
            });
        }

        return res.status(200).json({
            success: true,
            source: { year: prevYear, month: prevMonth },
            mode,
            data: normalizeRecord(prevDoc, year, month, null)
        });
    } catch (err) {
        console.error('copyPreviousFinancialMonth error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getProductProcessingRates = async (req, res) => {
    try {
        const [rateConfig, categories, products, recipes, containers, dataPackSizes, dataBuyers] = await Promise.all([
            FinancialRateConfig.findOne({ key: 'GLOBAL' }).lean(),
            Category.find({}, 'name').sort({ name: 1 }).lean(),
            Product.find({}, 'buyer name packSize').sort({ buyer: 1, name: 1 }).lean(),
            Recipe.find({}, 'buyerName productName packSizes').lean(),
            Container.find({}, 'list.buyerName list.packSize').lean(),
            Data.distinct('dataList.packSize'),
            Data.distinct('dataList.buyerName')
        ]);

        // 1. Discover all persistent Buyers (Category + Product + Container + Data + saved config)
        const buyerDisplayMap = new Map();
        const addBuyer = (raw) => {
            const clean = String(raw || '').trim();
            if (!clean) return;
            const k = clean.toLowerCase();
            if (!buyerDisplayMap.has(k)) buyerDisplayMap.set(k, clean);
        };
        categories.forEach((c) => addBuyer(c.name));
        products.forEach((p) => addBuyer(p.buyer));
        recipes.forEach((r) => addBuyer(r.buyerName));
        containers.forEach((c) => (c.list || []).forEach((it) => addBuyer(it.buyerName)));
        (dataBuyers || []).forEach(addBuyer);

        const savedBuyerMap = new Map();
        (rateConfig?.buyerProcessingRates || []).forEach((br) => {
            const clean = String(br.buyer || '').trim();
            if (!clean) return;
            const k = clean.toLowerCase();
            addBuyer(clean);
            savedBuyerMap.set(k, {
                buyer: clean,
                rate: br.rate !== null && br.rate !== undefined && br.rate !== '' ? Number(br.rate) : null,
                channel: String(br.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
            });
        });

        const buyerProcessingRates = Array.from(buyerDisplayMap.entries())
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([k, displayName]) => {
                const existing = savedBuyerMap.get(k);
                return existing
                    ? { ...existing, isNew: existing.rate === null }
                    : { buyer: displayName, rate: null, channel: 'Export', isNew: true };
            });

        const productProcessingOverrides = (rateConfig?.productProcessingOverrides || []).map((ov) => ({
            productId: ov.productId ? String(ov.productId) : '',
            buyer: ov.buyer || '',
            productName: ov.productName || '',
            packSize: normalizePackSizeNum(ov.packSize),
            rate: Number(ov.rate) || 0,
            channel: String(ov.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
        }));

        // 2. Discover all persistent Pack Sizes
        const discoveredSet = new Set();
        const addPs = (raw) => {
            const ps = normalizePackSizeNum(raw);
            if (ps !== null) discoveredSet.add(ps);
        };

        (dataPackSizes || []).forEach(addPs);
        products.forEach((p) => addPs(p.packSize));
        recipes.forEach((r) => (r.packSizes || []).forEach(addPs));
        containers.forEach((c) => (c.list || []).forEach((it) => addPs(it.packSize)));

        const savedPackMap = new Map();
        (rateConfig?.packSizeRates || []).forEach((pr) => {
            const ps = normalizePackSizeNum(pr.packSize);
            if (ps === null) return;
            discoveredSet.add(ps);
            savedPackMap.set(ps, {
                packSize: ps,
                rate: pr.rate !== null && pr.rate !== undefined && pr.rate !== '' ? Number(pr.rate) : null
            });
        });

        const packSizeRates = Array.from(discoveredSet)
            .sort((a, b) => a - b)
            .map((ps) => {
                const existing = savedPackMap.get(ps);
                return existing
                    ? { ...existing, isNew: existing.rate === null }
                    : { packSize: ps, rate: null, isNew: true };
            });

        const productOverrides = (rateConfig?.productOverrides || []).map((ov) => ({
            productId: ov.productId ? String(ov.productId) : '',
            buyer: ov.buyer || '',
            productName: ov.productName || '',
            packSize: normalizePackSizeNum(ov.packSize),
            rate: Number(ov.rate) || 0
        }));

        const productCatalog = products.map((p) => ({
            _id: String(p._id),
            buyer: p.buyer || '',
            name: p.name || '',
            packSize: normalizePackSizeNum(p.packSize)
        }));

        return res.status(200).json({
            success: true,
            buyerProcessingRates,
            productProcessingOverrides,
            packSizeRates,
            productOverrides,
            products: productCatalog
        });
    } catch (err) {
        console.error('getProductProcessingRates error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.saveProductProcessingRates = async (req, res) => {
    try {
        const {
            buyerProcessingRates,
            productProcessingOverrides,
            packSizeRates,
            productOverrides
        } = req.body || {};

        const cleanBuyerRates = [];
        const seenBuyers = new Set();
        if (Array.isArray(buyerProcessingRates)) {
            buyerProcessingRates.forEach((br) => {
                const buyer = String(br?.buyer || '').trim();
                if (!buyer) return;
                const k = buyer.toLowerCase();
                if (seenBuyers.has(k)) return;
                seenBuyers.add(k);
                cleanBuyerRates.push({
                    buyer,
                    rate: cleanNullableNum(br?.rate),
                    channel: String(br?.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
                });
            });
        }
        cleanBuyerRates.sort((a, b) => a.buyer.localeCompare(b.buyer));

        const cleanProcOverrides = [];
        const seenProcOv = new Set();
        if (Array.isArray(productProcessingOverrides)) {
            productProcessingOverrides.forEach((ov) => {
                const pName = String(ov?.productName || '').trim();
                if (!pName) return;
                const buyer = String(ov?.buyer || '').trim();
                const key = `${normKey(buyer)}|||${normKey(pName)}`;
                if (seenProcOv.has(key)) return;
                seenProcOv.add(key);
                const rateVal = cleanNullableNum(ov?.rate);
                if (rateVal === null) return;
                cleanProcOverrides.push({
                    productId: ov.productId || null,
                    buyer,
                    productName: pName,
                    packSize: normalizePackSizeNum(ov?.packSize),
                    rate: rateVal,
                    channel: String(ov?.channel || 'Export') === 'Domestic' ? 'Domestic' : 'Export'
                });
            });
        }

        const cleanPackRates = [];
        const seenPs = new Set();
        if (Array.isArray(packSizeRates)) {
            packSizeRates.forEach((pr) => {
                const ps = normalizePackSizeNum(pr?.packSize);
                if (ps === null || seenPs.has(ps)) return;
                seenPs.add(ps);
                cleanPackRates.push({
                    packSize: ps,
                    rate: cleanNullableNum(pr?.rate)
                });
            });
        }
        cleanPackRates.sort((a, b) => a.packSize - b.packSize);

        const cleanOverrides = [];
        const seenOv = new Set();
        if (Array.isArray(productOverrides)) {
            productOverrides.forEach((ov) => {
                const pName = String(ov?.productName || '').trim();
                if (!pName) return;
                const buyer = String(ov?.buyer || '').trim();
                const key = `${normKey(buyer)}|||${normKey(pName)}`;
                if (seenOv.has(key)) return;
                seenOv.add(key);
                const rateVal = cleanNullableNum(ov?.rate);
                if (rateVal === null) return;
                cleanOverrides.push({
                    productId: ov.productId || null,
                    buyer,
                    productName: pName,
                    packSize: normalizePackSizeNum(ov?.packSize),
                    rate: rateVal
                });
            });
        }

        const saved = await FinancialRateConfig.findOneAndUpdate(
            { key: 'GLOBAL' },
            {
                $set: {
                    key: 'GLOBAL',
                    buyerProcessingRates: cleanBuyerRates,
                    productProcessingOverrides: cleanProcOverrides,
                    packSizeRates: cleanPackRates,
                    productOverrides: cleanOverrides,
                    updatedBy: req.user?.fname || req.user?.email || 'Admin'
                }
            },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        ).lean();

        return res.status(200).json({
            success: true,
            message: 'Rates saved',
            data: saved
        });
    } catch (err) {
        console.error('saveProductProcessingRates error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.exportFinancialExcel = async (req, res) => {
    try {
        const activeYear = await getActiveYear();
        const yearParam = Number(req.query.year);
        const year =
            Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100
                ? yearParam
                : activeYear;

        const [yearDocs, erpRefs] = await Promise.all([
            FinancialRecord.find({ year }).lean(),
            buildMonthlyErpReferences(year)
        ]);

        const byMonth = new Map();
        yearDocs.forEach((d) => byMonth.set(Number(d.month), d));

        const months = [];
        for (let m = 1; m <= 12; m++) {
            months.push(normalizeRecord(byMonth.get(m), year, m, erpRefs[m]));
        }

        const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

        const s1Headers = [
            'Month',
            'Revenue - Export (₹)',
            'Revenue - Domestic (₹)',
            'Total Revenue (₹)',
            'RM - Production (Ref ₹)',
            'RM - R&D (₹)',
            'RM - Pantry (₹)',
            'RM Expense (R&D+Pantry ₹)',
            'Salary - Staff (₹)',
            'Salary - Workers (₹)',
            'Salary Total (₹)',
            'Rent (₹)',
            'Electricity (₹)',
            'Gas (₹)',
            'Wastage - FG (₹)',
            'Wastage - Pouch (₹)',
            'Wastage - Packing Mat (₹)',
            'Wastage - (kg) Cost (₹)',
            'Wastage Total (₹)',
            'Misc (₹)',
            'Misc Note',
            'Festivities - Bonus (₹)',
            'Festivities - Gifts (₹)',
            'Festivities - Food (₹)',
            'Festivities Total (₹)',
            'Maintenance (₹)',
            'Maintenance Note',
            'Total Expenses (₹)',
            'Net Profit (₹)',
            'Profit Margin (%)',
            'Pouches Dispatched',
            'Cost / Pouch (₹)'
        ];

        const s1Rows = [s1Headers];
        const annualSums = new Array(s1Headers.length).fill(0);
        let annualPouches = 0;

        months.forEach((m) => {
            const erpPouches = Number(erpRefs[m.month]?.pouchesDispatched) || Number(erpRefs[m.month]?.pouchesFilled) || 0;
            const pouches =
                m.pouchesProducedOverride !== null && m.pouchesProducedOverride !== undefined
                    ? Number(m.pouchesProducedOverride)
                    : erpPouches;
            const costPerPouch = pouches > 0 ? parseFloat((m.totals.totalExpenses / pouches).toFixed(2)) : 0;
            annualPouches += pouches;

            const row = [
                `${MONTH_SHORT[m.month - 1]} ${year}`,
                m.revenue.export,
                m.revenue.domestic,
                m.totals.totalRevenue,
                m.rm.production,
                m.rm.rnd,
                m.rm.pantry,
                m.rm.total,
                m.salary.staff,
                m.salary.workers,
                m.salary.total,
                m.rent,
                m.electricity,
                m.gas,
                m.wastage.fg,
                m.wastage.pouch,
                m.wastage.packingMat,
                m.wastage.wastageKgCost,
                m.wastage.total,
                m.misc,
                m.miscNote || '',
                m.festivities.bonus,
                m.festivities.gifts,
                m.festivities.food,
                m.festivities.total,
                m.maintenance,
                m.maintenanceNote || '',
                m.totals.totalExpenses,
                m.totals.netProfit,
                m.totals.profitMarginPct,
                pouches,
                costPerPouch
            ];

            row.forEach((val, idx) => {
                if (typeof val === 'number') annualSums[idx] += val;
            });
            s1Rows.push(row);
        });

        const totalRevAll = parseFloat(annualSums[3].toFixed(2));
        const totalExpAll = parseFloat(annualSums[27].toFixed(2));
        const netProfitAll = parseFloat((totalRevAll - totalExpAll).toFixed(2));
        const marginAll = totalRevAll > 0 ? parseFloat(((netProfitAll / totalRevAll) * 100).toFixed(2)) : 0;
        const costPerPouchAll = annualPouches > 0 ? parseFloat((totalExpAll / annualPouches).toFixed(2)) : 0;

        const totalRow = annualSums.map((v, idx) => {
            if (idx === 0) return `TOTAL (${year})`;
            if (idx === 20 || idx === 26) return '';
            if (idx === 29) return marginAll;
            if (idx === 30) return Math.round(annualPouches);
            if (idx === 31) return costPerPouchAll;
            return parseFloat(v.toFixed(2));
        });
        s1Rows.push(totalRow);

        const s2Header = ['Category / Sub-Category', ...MONTH_SHORT.map((m) => `${m} ${year}`), `Total ${year}`];
        const buildMatrixRow = (label, getter) => {
            const vals = months.map((m) => parseFloat((Number(getter(m)) || 0).toFixed(2)));
            const sum = parseFloat(vals.reduce((a, b) => a + b, 0).toFixed(2));
            return [label, ...vals, sum];
        };

        const s2Rows = [
            s2Header,
            buildMatrixRow('Revenue - Export', (m) => m.revenue.export),
            buildMatrixRow('Revenue - Domestic', (m) => m.revenue.domestic),
            buildMatrixRow('TOTAL REVENUE', (m) => m.totals.totalRevenue),
            [],
            buildMatrixRow('1. Raw Material — R&D & Pantry (Expense)', (m) => m.rm.expenseTotal ?? m.rm.total),
            buildMatrixRow('   - R&D', (m) => m.rm.rnd),
            buildMatrixRow('   - Pantry', (m) => m.rm.pantry),
            buildMatrixRow('   - Production (Ref — excl. from expenses)', (m) => m.rm.production),
            buildMatrixRow('2. Salary (Total)', (m) => m.salary.total),
            buildMatrixRow('   - Staff', (m) => m.salary.staff),
            buildMatrixRow('   - Workers', (m) => m.salary.workers),
            buildMatrixRow('3. Rent', (m) => m.rent),
            buildMatrixRow('4. Electricity', (m) => m.electricity),
            buildMatrixRow('5. Gas', (m) => m.gas),
            buildMatrixRow('6. Wastage (Total)', (m) => m.wastage.total),
            buildMatrixRow('   - FG', (m) => m.wastage.fg),
            buildMatrixRow('   - Pouch', (m) => m.wastage.pouch),
            buildMatrixRow('   - Packing Mat', (m) => m.wastage.packingMat),
            buildMatrixRow('   - Wastage (kg) Cost', (m) => m.wastage.wastageKgCost),
            buildMatrixRow('7. Misc', (m) => m.misc),
            buildMatrixRow('8. Festivities (Total)', (m) => m.festivities.total),
            buildMatrixRow('   - Bonus', (m) => m.festivities.bonus),
            buildMatrixRow('   - Gifts', (m) => m.festivities.gifts),
            buildMatrixRow('   - Food', (m) => m.festivities.food),
            buildMatrixRow('9. Maintenance', (m) => m.maintenance),
            [],
            buildMatrixRow('TOTAL EXPENSES', (m) => m.totals.totalExpenses),
            buildMatrixRow('NET PROFIT', (m) => m.totals.netProfit)
        ];

        const wb = xlsx.utils.book_new();
        const ws1 = xlsx.utils.aoa_to_sheet(s1Rows);
        ws1['!cols'] = s1Headers.map((h, i) => ({ wch: i === 0 ? 14 : Math.max(14, h.length + 2) }));
        xlsx.utils.book_append_sheet(wb, ws1, 'Monthly Summary');

        const ws2 = xlsx.utils.aoa_to_sheet(s2Rows);
        ws2['!cols'] = [{ wch: 28 }, ...MONTH_SHORT.map(() => ({ wch: 13 })), { wch: 15 }];
        xlsx.utils.book_append_sheet(wb, ws2, 'Category Breakdown');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="AGPL_Financial_Dashboard_${year}.xlsx"`
        );
        return res.status(200).send(buffer);
    } catch (err) {
        console.error('exportFinancialExcel error:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.normalizeRecord = normalizeRecord;
exports.buildMonthlyErpReferences = buildMonthlyErpReferences;
