const xlsx = require('xlsx');
const FinancialRecord = require('../models/financialRecordModel');
const Data = require('../models/dataModel');
const StockLedger = require('../models/stockLedgerModel');
const MaterialIssue = require('../models/materialIssueModel');
const RawMaterial = require('../models/rawMaterialModel');
const { getActiveYear } = require('../utils/appYear');

const cleanNum = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return parseFloat(n.toFixed(2));
};

const normalizeRecord = (doc, year, month) => {
    const revExport = cleanNum(doc?.revenue?.export);
    const revDomestic = cleanNum(doc?.revenue?.domestic);
    const totalRevenue = parseFloat((revExport + revDomestic).toFixed(2));

    const pkgPrimary = cleanNum(doc?.packaging?.primary);
    const pkgSecondary = cleanNum(doc?.packaging?.secondary);
    const packagingTotal = parseFloat((pkgPrimary + pkgSecondary).toFixed(2));

    const rmProduction = cleanNum(doc?.rm?.production);
    const rmRnd = cleanNum(doc?.rm?.rnd);
    const rmPantry = cleanNum(doc?.rm?.pantry);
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

    const totalExpenses = parseFloat(
        (
            packagingTotal +
            rmTotal +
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
        doc?._id &&
            (totalRevenue > 0 ||
                totalExpenses > 0 ||
                miscNote ||
                maintenanceNote ||
                pouchesProducedOverride !== null)
    );

    return {
        _id: doc?._id || null,
        year: Number(year),
        month: Number(month),
        hasEntry,
        revenue: {
            export: revExport,
            domestic: revDomestic,
            total: totalRevenue
        },
        packaging: {
            primary: pkgPrimary,
            secondary: pkgSecondary,
            total: packagingTotal
        },
        rm: {
            production: rmProduction,
            rnd: rmRnd,
            pantry: rmPantry,
            total: rmTotal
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

// Build subtle monthly ERP reference values for all 12 months of a given year
const buildMonthlyErpReferences = async (year) => {
    const startOfYear = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const endOfYear = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

    const refs = {};
    for (let m = 1; m <= 12; m++) {
        refs[m] = {
            grnSpend: 0,
            kitchenIssueRmCost: 0,
            workerSalaryRef: 0,
            totalWorkersManShifts: 0,
            pouchesFilled: 0,
            pouchesPacked: 0,
            emptyWastagePouches: 0,
            leakedXrayPouches: 0,
            fillingWastageKg: 0
        };
    }

    const [shiftDocs, grnDocs, issueDocs, rawMats] = await Promise.all([
        Data.find(
            { createdAt: { $gte: startOfYear, $lte: endOfYear } },
            'sectionMain dayTime createdAt dataList.workersQuantity dataList.pouchQuantity dataList.pouchPacked dataList.empty dataList.filled dataList.leaked dataList.foreignMatter'
        ).lean(),
        StockLedger.find(
            { transactionType: 'GRN', createdAt: { $gte: startOfYear, $lte: endOfYear } },
            'createdAt quantity rate totalAmount'
        ).lean(),
        MaterialIssue.find(
            { issueDate: { $gte: startOfYear, $lte: endOfYear } },
            'issueDate createdAt items.rawMaterial items.materialName items.actualIssuedQty items.grnAllocations items.lotsUsed'
        ).lean(),
        RawMaterial.find({}, 'name averagePurchaseRate lastPurchaseRate').lean()
    ]);

    const rmRateById = new Map();
    const rmRateByName = new Map();
    rawMats.forEach((rm) => {
        const rate = Number(rm.averagePurchaseRate) || Number(rm.lastPurchaseRate) || 0;
        rmRateById.set(String(rm._id), rate);
        if (rm.name) rmRateByName.set(rm.name.trim().toLowerCase(), rate);
    });

    // 1. Shift Data -> Workers Cost (@ ₹900/worker per unique date+shift+section), Pouches, Wastage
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
                refs[m].emptyWastagePouches += Number(it.empty) || 0;
                refs[m].fillingWastageKg += Number(it.filled) || 0;
            });
        } else if (sec === 'Dispatch') {
            list.forEach((it) => {
                refs[m].pouchesPacked += Number(it.pouchPacked) || 0;
                refs[m].leakedXrayPouches += (Number(it.leaked) || 0) + (Number(it.foreignMatter) || 0);
            });
        }
    });

    // 2. GRN Spend
    grnDocs.forEach((g) => {
        if (!g.createdAt) return;
        const m = new Date(g.createdAt).getUTCMonth() + 1;
        if (!refs[m]) return;
        const amt =
            Number(g.totalAmount) > 0
                ? Number(g.totalAmount)
                : (Number(g.quantity) || 0) * (Number(g.rate) || 0);
        refs[m].grnSpend += amt;
    });

    // 3. Kitchen Material Issue RM Cost
    issueDocs.forEach((iss) => {
        const dt = new Date(iss.issueDate || iss.createdAt);
        if (isNaN(dt.getTime())) return;
        const m = dt.getUTCMonth() + 1;
        if (!refs[m]) return;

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
                    (it.materialName && rmRateByName.get(it.materialName.trim().toLowerCase())) ||
                    0;
                itemCost = (Number(it.actualIssuedQty) || 0) * fallbackRate;
            }
            refs[m].kitchenIssueRmCost += itemCost;
        });
    });

    // Round cleanly
    for (let m = 1; m <= 12; m++) {
        refs[m].grnSpend = parseFloat(refs[m].grnSpend.toFixed(2));
        refs[m].kitchenIssueRmCost = parseFloat(refs[m].kitchenIssueRmCost.toFixed(2));
        refs[m].workerSalaryRef = parseFloat(refs[m].workerSalaryRef.toFixed(2));
        refs[m].pouchesFilled = Math.round(refs[m].pouchesFilled);
        refs[m].pouchesPacked = Math.round(refs[m].pouchesPacked);
        refs[m].emptyWastagePouches = Math.round(refs[m].emptyWastagePouches);
        refs[m].leakedXrayPouches = Math.round(refs[m].leakedXrayPouches);
        refs[m].fillingWastageKg = parseFloat(refs[m].fillingWastageKg.toFixed(2));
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

        const [yearDocs, prevYearDecDoc, erpRefs] = await Promise.all([
            FinancialRecord.find({ year }).lean(),
            FinancialRecord.findOne({ year: year - 1, month: 12 }).lean(),
            buildMonthlyErpReferences(year)
        ]);

        const byMonth = new Map();
        yearDocs.forEach((d) => byMonth.set(Number(d.month), d));

        const months = [];
        for (let m = 1; m <= 12; m++) {
            months.push(normalizeRecord(byMonth.get(m), year, m));
        }

        const prevYearDec = normalizeRecord(prevYearDecDoc, year - 1, 12);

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
            revenue: {
                export: cleanNum(body?.revenue?.export),
                domestic: cleanNum(body?.revenue?.domestic)
            },
            packaging: {
                primary: cleanNum(body?.packaging?.primary),
                secondary: cleanNum(body?.packaging?.secondary)
            },
            rm: {
                production: cleanNum(body?.rm?.production),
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

        const saved = await FinancialRecord.findOneAndUpdate(
            { year, month },
            { $set: updatePayload },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        ).lean();

        return res.status(200).json({
            success: true,
            message: 'Financial data saved',
            data: normalizeRecord(saved, year, month)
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
            data: normalizeRecord(prevDoc, year, month)
        });
    } catch (err) {
        console.error('copyPreviousFinancialMonth error:', err);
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
            months.push(normalizeRecord(byMonth.get(m), year, m));
        }

        const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

        // Sheet 1: Monthly P&L & Expense Sheet (Rows = Months + Annual Total)
        const s1Headers = [
            'Month',
            'Revenue - Export (₹)',
            'Revenue - Domestic (₹)',
            'Total Revenue (₹)',
            'Packaging - Primary (₹)',
            'Packaging - Secondary (₹)',
            'Packaging Total (₹)',
            'RM - Production (₹)',
            'RM - R&D (₹)',
            'RM - Pantry (₹)',
            'RM Total (₹)',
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
            'Pouches Produced',
            'Cost / Pouch (₹)'
        ];

        const s1Rows = [s1Headers];
        const annualSums = new Array(s1Headers.length).fill(0);
        let annualPouches = 0;

        months.forEach((m) => {
            const pouches =
                m.pouchesProducedOverride !== null && m.pouchesProducedOverride !== undefined
                    ? Number(m.pouchesProducedOverride)
                    : Number(erpRefs[m.month]?.pouchesFilled) || 0;
            const costPerPouch = pouches > 0 ? parseFloat((m.totals.totalExpenses / pouches).toFixed(2)) : 0;
            annualPouches += pouches;

            const row = [
                `${MONTH_SHORT[m.month - 1]} ${year}`,
                m.revenue.export,
                m.revenue.domestic,
                m.totals.totalRevenue,
                m.packaging.primary,
                m.packaging.secondary,
                m.packaging.total,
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
        const totalExpAll = parseFloat(annualSums[30].toFixed(2));
        const netProfitAll = parseFloat((totalRevAll - totalExpAll).toFixed(2));
        const marginAll = totalRevAll > 0 ? parseFloat(((netProfitAll / totalRevAll) * 100).toFixed(2)) : 0;
        const costPerPouchAll = annualPouches > 0 ? parseFloat((totalExpAll / annualPouches).toFixed(2)) : 0;

        const totalRow = annualSums.map((v, idx) => {
            if (idx === 0) return `TOTAL (${year})`;
            if (idx === 23 || idx === 29) return '';
            if (idx === 32) return marginAll;
            if (idx === 33) return Math.round(annualPouches);
            if (idx === 34) return costPerPouchAll;
            return parseFloat(v.toFixed(2));
        });
        s1Rows.push(totalRow);

        // Sheet 2: Vertical Category Matrix (Categories x Months + Annual Total)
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
            buildMatrixRow('1. Packaging (Total)', (m) => m.packaging.total),
            buildMatrixRow('   - Primary', (m) => m.packaging.primary),
            buildMatrixRow('   - Secondary', (m) => m.packaging.secondary),
            buildMatrixRow('2. Raw Material (Total)', (m) => m.rm.total),
            buildMatrixRow('   - Production', (m) => m.rm.production),
            buildMatrixRow('   - R&D', (m) => m.rm.rnd),
            buildMatrixRow('   - Pantry', (m) => m.rm.pantry),
            buildMatrixRow('3. Salary (Total)', (m) => m.salary.total),
            buildMatrixRow('   - Staff', (m) => m.salary.staff),
            buildMatrixRow('   - Workers', (m) => m.salary.workers),
            buildMatrixRow('4. Rent', (m) => m.rent),
            buildMatrixRow('5. Electricity', (m) => m.electricity),
            buildMatrixRow('6. Gas', (m) => m.gas),
            buildMatrixRow('7. Wastage (Total)', (m) => m.wastage.total),
            buildMatrixRow('   - FG', (m) => m.wastage.fg),
            buildMatrixRow('   - Pouch', (m) => m.wastage.pouch),
            buildMatrixRow('   - Packing Mat', (m) => m.wastage.packingMat),
            buildMatrixRow('   - Wastage (kg) Cost', (m) => m.wastage.wastageKgCost),
            buildMatrixRow('8. Misc', (m) => m.misc),
            buildMatrixRow('9. Festivities (Total)', (m) => m.festivities.total),
            buildMatrixRow('   - Bonus', (m) => m.festivities.bonus),
            buildMatrixRow('   - Gifts', (m) => m.festivities.gifts),
            buildMatrixRow('   - Food', (m) => m.festivities.food),
            buildMatrixRow('10. Maintenance', (m) => m.maintenance),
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
