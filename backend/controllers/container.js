require("dotenv").config();
const Container = require('../models/containerModel');
const Data = require('../models/dataModel');
const MaterialIssue = require('../models/materialIssueModel');
const KitchenVariance = require('../models/kitchenVarianceModel');
const StockLedger = require('../models/stockLedgerModel');
const RawMaterial = require('../models/rawMaterialModel');

exports.createData = async(req,res) => {
    try {
        let list = [];
        let type = 'Export';
        let priority = 1;

        if (Array.isArray(req.body)) {
            list = req.body;
        } else if (req.body && typeof req.body === 'object') {
            list = req.body.list || req.body.arr || [];
            if (req.body.type) type = req.body.type;
            if (req.body.priority !== undefined && req.body.priority !== null && req.body.priority !== '') {
                priority = Number(req.body.priority) || 1;
            }
        }

        const {name} = req.params;
        const containerName = (req.body && req.body.name) ? req.body.name : name;

        if(!list.length){
            return res.status(400).json({
                message:"Empty Entry Submitted",
            });
        }
    
        const newData = await Container.create({
            name: containerName,
            type: type === 'Domestic' ? 'Domestic' : 'Export',
            priority: Number(priority) || 1,
            list: list,
        });
    
        res.status(200).json({
            success:true,
            data:newData,
            message:"Data created"
        });
    } catch (error) {
        console.log(error);
        res.status(400).json({
            message: error?.message || error
        });
    }
}

exports.readData = async(req,res) => {
    try {
    
        const {start,end} = req.body;
        
        const startDate = new Date(start);
        startDate.setUTCHours(0, 0, 0, 0);
        const endDate = new Date(end);
        endDate.setUTCHours(23, 59, 59, 999);
      
        const existData = await Data.find({createdAt:{
            $gte:startDate,
            $lte:endDate
        }});

             if(!existData.length){
               return res.status(404).json({
              message:"Data doesn't exists",
                    })
                    }
      
                res.status(200).json({
                    success:true,
                    data:existData,
                })
                
        } catch (error) {
            console.log(error);
            res.status(400).json({
             message:error
        })
                }
         }

exports.readExport = async(req,res) => {
    try {

        const {exportId} = req.params;

        const existExport = await Container.findOne({_id:exportId});
    
        if(!existExport){
          return res.status(500).json({
                message:"Export doesn't exists",
            });
        }   
                                
                res.status(200).json({
                    success:true,
                    data:existExport,
                })
                
        } catch (error) {
            console.log(error);
            res.status(400).json({
             message:error
        })
                }
         }

exports.readAll = async(req,res) => {
    try {
        const existData = await Container.find({ status: { $ne: 'Dispatched' } });

        res.status(200).json({
            success:true,
            data:existData,
        })
                
    } catch (error) {
        console.log(error);
        res.status(400).json({
            message:error
        })
    }
}

exports.dispatchContainer = async (req, res) => {
    try {
        const { exportId } = req.params;
        const { dispatchDate } = req.body || {};

        let parsedDate = new Date();
        if (dispatchDate && /^\d{4}-\d{2}-\d{2}$/.test(String(dispatchDate).trim())) {
            const [y, m, d] = String(dispatchDate).trim().split('-').map(Number);
            parsedDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));
        } else if (dispatchDate) {
            const dt = new Date(dispatchDate);
            if (!isNaN(dt.getTime())) parsedDate = dt;
        }

        const updated = await Container.findByIdAndUpdate(
            exportId,
            { status: 'Dispatched', dispatchedAt: parsedDate },
            { new: true }
        );

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Container not found' });
        }

        res.status(200).json({
            success: true,
            data: updated,
            message: `Container "${updated.name}" marked as dispatched`
        });
    } catch (error) {
        console.log(error);
        res.status(400).json({
            success: false,
            message: error?.message || error
        });
    }
};

exports.getDispatchedHistory = async (req, res) => {
    try {
        const dispatched = await Container.find({ status: 'Dispatched' })
            .sort({ dispatchedAt: -1, createdAt: -1 })
            .lean();

        res.status(200).json({
            success: true,
            data: dispatched
        });
    } catch (error) {
        console.log(error);
        res.status(400).json({
            success: false,
            message: error?.message || error
        });
    }
};

const normalizePackSizeKgLocal = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n > 10 ? parseFloat((n / 1000).toFixed(4)) : parseFloat(n.toFixed(4));
};

exports.getContainerAnalytics = async (req, res) => {
    try {
        const dispatchedContainers = await Container.find({ status: 'Dispatched' })
            .sort({ dispatchedAt: -1, createdAt: -1 })
            .lean();

        if (dispatchedContainers.length === 0) {
            return res.status(200).json({ success: true, data: [] });
        }

        const [dataDocs, issues, variances, grnLedgers, rawMaterials] = await Promise.all([
            Data.find({ sectionMain: { $in: ['Dispatch', 'Filling'] } }).lean(),
            MaterialIssue.find({}).lean(),
            KitchenVariance.find({}).lean(),
            StockLedger.find({ transactionType: 'GRN' }).select('_id rate').lean(),
            RawMaterial.find({}).lean()
        ]);

        // Raw material rate & GRN ledger rate lookup maps
        const rmById = new Map();
        const rmByName = new Map();
        rawMaterials.forEach((rm) => {
            rmById.set(String(rm._id), rm);
            if (rm.name) rmByName.set(rm.name.trim().toLowerCase(), rm);
        });

        const grnRateById = new Map();
        grnLedgers.forEach((g) => {
            if (Number(g.rate) > 0) grnRateById.set(String(g._id), Number(g.rate));
        });

        const getRmRatePerUnit = (rm) => Number(rm?.averagePurchaseRate || rm?.lastPurchaseRate) || 0;

        // Compute exact RM cost of a Kitchen Issue from its GRN allocations / lotsUsed & issued quantities
        const computeIssueCost = (issue) => {
            let cost = 0;
            (issue.items || []).forEach((it) => {
                const allocs =
                    Array.isArray(it.grnAllocations) && it.grnAllocations.length > 0
                        ? it.grnAllocations
                        : Array.isArray(it.lotsUsed) && it.lotsUsed.length > 0
                        ? it.lotsUsed
                        : [];

                let itemCost = 0;
                let qtyCoveredByRate = 0;
                allocs.forEach((a) => {
                    const q = Number(a.quantity) || 0;
                    const ledgerId = a.grnLedgerId || a.ledgerId;
                    const r = Number(a.rate) || (ledgerId ? grnRateById.get(String(ledgerId)) : 0) || 0;
                    if (q > 0 && r > 0) {
                        itemCost += q * r;
                        qtyCoveredByRate += q;
                    }
                });

                const actualQty = Number(it.actualIssuedQty) || 0;
                const remainingQty = Math.max(0, actualQty - qtyCoveredByRate);
                if (remainingQty > 0) {
                    const rm =
                        (it.rawMaterial ? rmById.get(String(it.rawMaterial)) : null) ||
                        (it.materialName ? rmByName.get(it.materialName.trim().toLowerCase()) : null);
                    itemCost += remainingQty * getRmRatePerUnit(rm);
                }
                cost += itemCost;
            });
            return parseFloat(cost.toFixed(2));
        };

        const issueByNumber = new Map();
        const issueCostByBatch = new Map(); // batchUpper -> { cost, issueNumbers: Set }
        const issueCostByProdBatch = new Map(); // buyer|||prod|||batchUpper -> { cost, issueNumbers: Set }

        const addBatchIssueCost = (map, key, cost, issueNo) => {
            if (!map.has(key)) {
                map.set(key, { cost: 0, issueNumbers: new Set() });
            }
            const entry = map.get(key);
            entry.cost = parseFloat((entry.cost + cost).toFixed(2));
            if (issueNo) entry.issueNumbers.add(issueNo);
        };

        issues.forEach((iss) => {
            const cost = computeIssueCost(iss);
            const issNo = String(iss.issueNumber || '').trim().toUpperCase();
            if (issNo) {
                issueByNumber.set(issNo, { issue: iss, cost });
            }
            const bCode = String(iss.batchCode || '').trim().toUpperCase();
            if (bCode) {
                addBatchIssueCost(issueCostByBatch, bCode, cost, issNo);
                const pbKey = `${String(iss.buyerName || '').trim().toLowerCase()}|||${String(iss.productName || '').trim().toLowerCase()}|||${bCode}`;
                addBatchIssueCost(issueCostByProdBatch, pbKey, cost, issNo);
            }
        });

        // Also link older Kitchen Issues via KitchenVariance (batchCode -> issueNumber)
        const linkedIssueNumbersByBatch = new Set();
        variances.forEach((kv) => {
            const bCode = String(kv.batchCode || '').trim().toUpperCase();
            const issNo = String(kv.issueNumber || '').trim().toUpperCase();
            if (!bCode || !issNo) return;
            const dedupeKey = `${bCode}|||${issNo}`;
            if (linkedIssueNumbersByBatch.has(dedupeKey)) return;
            const found = issueByNumber.get(issNo);
            if (!found) return;
            if (String(found.issue.batchCode || '').trim().toUpperCase() === bCode) return;
            linkedIssueNumbersByBatch.add(dedupeKey);
            addBatchIssueCost(issueCostByBatch, bCode, found.cost, issNo);
            const pbKey = `${String(kv.buyerName || '').trim().toLowerCase()}|||${String(kv.productName || '').trim().toLowerCase()}|||${bCode}`;
            addBatchIssueCost(issueCostByProdBatch, pbKey, found.cost, issNo);
        });

        // Active dispatched container name map
        const dispatchedNameMap = new Map();
        dispatchedContainers.forEach((c) => {
            const key = String(c.name || '').trim().toLowerCase();
            if (key) dispatchedNameMap.set(key, c);
        });

        // Aggregate Filling logs by (buyer|||product|||batch)
        const fillingByBatchKey = new Map();
        // Aggregate Dispatch logs by containerKey -> Map(batchKey -> metrics)
        const dispatchByContainer = new Map();
        const totalDispatchedPackedByBatchKey = new Map();

        dataDocs.forEach((doc) => {
            const sec = doc.sectionMain;
            (doc.dataList || []).forEach((it) => {
                const buyer = String(it.buyerName || '').trim();
                const product = String(it.productName || '').trim();
                const batch = String(it.batch || '').trim();
                if (!product) return;

                const batchUpper = batch.toUpperCase();
                const batchKey = `${buyer.toLowerCase()}|||${product.toLowerCase()}|||${batchUpper}`;

                if (sec === 'Filling') {
                    if (!batchUpper) return;
                    if (!fillingByBatchKey.has(batchKey)) {
                        fillingByBatchKey.set(batchKey, {
                            pouchFilled: 0,
                            emptyWastage: 0,
                            wastageKg: 0,
                            packSizeKg: 0
                        });
                    }
                    const f = fillingByBatchKey.get(batchKey);
                    f.pouchFilled += Number(it.pouchQuantity) || 0;
                    f.emptyWastage += Number(it.empty) || 0;
                    f.wastageKg += Number(it.filled) || 0;
                    const ps = normalizePackSizeKgLocal(it.packSize);
                    if (ps > 0 && !f.packSizeKg) f.packSizeKg = ps;
                } else if (sec === 'Dispatch') {
                    const cKey = String(it.container || '').trim().toLowerCase();
                    if (!cKey || !dispatchedNameMap.has(cKey)) return;

                    if (!dispatchByContainer.has(cKey)) {
                        dispatchByContainer.set(cKey, new Map());
                    }
                    const cMap = dispatchByContainer.get(cKey);
                    if (!cMap.has(batchKey)) {
                        cMap.set(batchKey, {
                            buyerName: buyer,
                            productName: product,
                            batch: batchUpper || '—',
                            pouchPacked: 0,
                            leaked: 0,
                            xRay: 0,
                            pouchLoss: 0,
                            boxes: 0,
                            packSizeKg: 0
                        });
                    }
                    const d = cMap.get(batchKey);
                    const packedQty = Number(it.pouchPacked) || 0;
                    d.pouchPacked += packedQty;
                    d.leaked += Number(it.leaked) || 0;
                    d.xRay += Number(it.foreignMatter) || 0;
                    d.pouchLoss += Number(it.pouchLoss) || 0;
                    d.boxes += Number(it.box) || 0;
                    const ps = normalizePackSizeKgLocal(it.packSize);
                    if (ps > 0 && !d.packSizeKg) d.packSizeKg = ps;

                    if (batchUpper) {
                        totalDispatchedPackedByBatchKey.set(
                            batchKey,
                            (totalDispatchedPackedByBatchKey.get(batchKey) || 0) + packedQty
                        );
                    }
                }
            });
        });

        // Build final Container Analytics rows (1 row per Dispatched Container, with full batch/SKU breakdown)
        const resultRows = dispatchedContainers.map((c) => {
            const cKey = String(c.name || '').trim().toLowerCase();
            const cDispatchMap = dispatchByContainer.get(cKey) || new Map();

            // Manifest pack size hints by buyer|||product
            const manifestPsMap = new Map();
            const buyersSet = new Set();
            const productsSet = new Set();
            let targetPouches = 0;

            (c.list || []).forEach((m) => {
                if (m.buyerName) buyersSet.add(m.buyerName.trim());
                if (m.productName) productsSet.add(m.productName.trim());
                targetPouches += Number(m.pouch) || 0;
                const ps = normalizePackSizeKgLocal(m.packSize);
                if (ps > 0 && m.productName) {
                    const mk = `${String(m.buyerName || '').trim().toLowerCase()}|||${m.productName.trim().toLowerCase()}`;
                    manifestPsMap.set(mk, ps);
                }
            });

            const batchRows = [];
            let totalFilled = 0;
            let totalPacked = 0;
            let totalLeaked = 0;
            let totalXRay = 0;
            let totalEmptyWastage = 0;
            let totalWastageKg = 0;
            let totalBoxes = 0;
            let totalRmCost = 0;
            const containerIssueNumbers = new Set();

            for (const [batchKey, d] of cDispatchMap.entries()) {
                if (d.buyerName) buyersSet.add(d.buyerName);
                if (d.productName) productsSet.add(d.productName);

                const f = d.batch && d.batch !== '—' ? fillingByBatchKey.get(batchKey) : null;
                const totalBatchPackedAllContainers = totalDispatchedPackedByBatchKey.get(batchKey) || 0;
                const splitShare =
                    totalBatchPackedAllContainers > 0 && d.pouchPacked > 0
                        ? Math.min(1, d.pouchPacked / totalBatchPackedAllContainers)
                        : 1;

                const rowFilled = f ? Math.round(f.pouchFilled * splitShare) : 0;
                const rowEmptyWastage = f ? Math.round(f.emptyWastage * splitShare) : 0;
                const rowWastageKg = f ? parseFloat((f.wastageKg * splitShare).toFixed(3)) : 0;

                // Strictly pick RM Cost from Kitchen Issue History by batch code
                let rowRmCost = 0;
                const bUpper = d.batch !== '—' ? d.batch : '';
                const matchedIssueInfo =
                    (bUpper ? issueCostByProdBatch.get(batchKey) : null) ||
                    (bUpper ? issueCostByBatch.get(bUpper) : null) ||
                    null;

                const rowIssueNumbers = matchedIssueInfo ? Array.from(matchedIssueInfo.issueNumbers) : [];
                if (matchedIssueInfo && matchedIssueInfo.cost > 0) {
                    rowRmCost = parseFloat((matchedIssueInfo.cost * splitShare).toFixed(2));
                    rowIssueNumbers.forEach((num) => containerIssueNumbers.add(num));
                }

                totalFilled += rowFilled;
                totalPacked += d.pouchPacked;
                totalLeaked += d.leaked;
                totalXRay += d.xRay;
                totalEmptyWastage += rowEmptyWastage;
                totalWastageKg += rowWastageKg;
                totalBoxes += d.boxes;
                totalRmCost += rowRmCost;

                batchRows.push({
                    key: `${c._id}:::${batchKey}`,
                    buyerName: d.buyerName,
                    productName: d.productName,
                    batch: d.batch,
                    pouchFilled: rowFilled,
                    pouchPacked: d.pouchPacked,
                    leaked: d.leaked,
                    xRay: d.xRay,
                    emptyWastage: rowEmptyWastage,
                    wastageKg: rowWastageKg,
                    boxes: d.boxes,
                    rmCost: rowRmCost,
                    issueNumbers: rowIssueNumbers
                });
            }

            const dispDateObj = new Date(c.dispatchedAt || c.createdAt || Date.now());
            const dispIso = !isNaN(dispDateObj.getTime())
                ? `${dispDateObj.getUTCFullYear()}-${String(dispDateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dispDateObj.getUTCDate()).padStart(2, '0')}`
                : '';

            return {
                _id: c._id,
                name: c.name,
                type: c.type || 'Export',
                dispatchedAt: c.dispatchedAt || c.createdAt,
                dispatchDateStr: dispIso,
                dispatchMonth: !isNaN(dispDateObj.getTime()) ? dispDateObj.getUTCMonth() + 1 : null,
                dispatchYear: !isNaN(dispDateObj.getTime()) ? dispDateObj.getUTCFullYear() : null,
                targetPouches,
                buyers: Array.from(buyersSet).sort(),
                products: Array.from(productsSet).sort(),
                pouchFilled: totalFilled,
                pouchPacked: totalPacked,
                leaked: totalLeaked,
                xRay: totalXRay,
                emptyWastage: totalEmptyWastage,
                wastageKg: parseFloat(totalWastageKg.toFixed(3)),
                boxes: totalBoxes,
                rmCost: parseFloat(totalRmCost.toFixed(2)),
                issueNumbers: Array.from(containerIssueNumbers),
                batches: batchRows.sort((a, b) => (a.buyerName || '').localeCompare(b.buyerName || '') || (a.productName || '').localeCompare(b.productName || ''))
            };
        });

        res.status(200).json({
            success: true,
            data: resultRows
        });
    } catch (error) {
        console.error('getContainerAnalytics error:', error);
        res.status(500).json({
            success: false,
            message: error?.message || 'Failed to compute container analytics'
        });
    }
};


exports.deleteExport = async(req,res) => {
        try {

            const {exportId} = req.params;
       
        const existExport = await Container.findOne({_id:exportId});
    
        if(!existExport){
          return res.status(500).json({
                message:"Export doesn't exists",
            });
        }   
            
             await Container.findOneAndDelete({_id:exportId});
            
            res.status(200).json({
                success:true,
                message:"Container deleted"
            });
        
        } catch (error) {
            console.log(error);
            res.status(400).json({
                message:error
            })
        }
}

exports.updateContainer = async(req,res) => {
    try {
        const { exportId } = req.params;
        const { priority, type, name } = req.body;
        const updateFields = {};
        if (priority !== undefined && priority !== null && priority !== '') {
            updateFields.priority = Number(priority) || 1;
        }
        if (type) {
            updateFields.type = type === 'Domestic' ? 'Domestic' : 'Export';
        }
        if (name) {
            updateFields.name = name;
        }

        const updated = await Container.findByIdAndUpdate(exportId, updateFields, { new: true });
        if (!updated) {
            return res.status(404).json({ message: "Container not found" });
        }
        res.status(200).json({ success: true, data: updated, message: "Container updated" });
    } catch (error) {
        console.log(error);
        res.status(400).json({ message: error?.message || error });
    }
};
