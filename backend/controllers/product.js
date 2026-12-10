require("dotenv").config();
const Product = require('../models/productModel');
const Dispatch = require('../models/dispatchModel');
const Data = require('../models/dataModel');
const UniversalPouch = require('../models/universalPouchModel');
const { DEFAULT_YEAR, getActiveYear, getDaysInMonth, isValidYear } = require('../utils/appYear');

const LEGACY_BASE_YEAR = DEFAULT_YEAR; // 2026: original year stored in legacy `pouches` array

function createDefaultYearMonths() {
    const list = [];
    for (let i = 1; i <= 12; i++) {
        list.push({
            month: String(i),
            stock: 0,
            prevBalance: 0,
            remain: 0,
            entries: []
        });
    }
    return list;
}

function normalizeYearMonths(rawList) {
    const base = createDefaultYearMonths();
    if (!Array.isArray(rawList)) return base;
    for (let i = 0; i < 12; i++) {
        const src = rawList[i] || rawList.find((m) => Number(m?.month) === i + 1);
        if (!src) continue;
        base[i] = {
            month: String(i + 1),
            stock: Number(src.stock) || 0,
            prevBalance: Number(src.prevBalance) || 0,
            remain: Number(src.remain) || 0,
            entries: Array.isArray(src.entries)
                ? src.entries.map((e) => ({
                    date: e?.date || '',
                    quantity: Number(e?.quantity) || 0
                }))
                : []
        };
    }
    return base;
}

function getYearlyMapValue(yearlyPouches, yearKey) {
    if (!yearlyPouches) return null;
    if (typeof yearlyPouches.get === 'function') {
        return yearlyPouches.get(yearKey) || null;
    }
    return yearlyPouches[yearKey] || null;
}

function getYearlyMapKeys(yearlyPouches) {
    if (!yearlyPouches) return [];
    if (typeof yearlyPouches.keys === 'function') {
        return Array.from(yearlyPouches.keys());
    }
    return Object.keys(yearlyPouches);
}

function ensureLegacyYearMigrated(doc) {
    if (!doc) return;
    if (!doc.yearlyPouches || typeof doc.yearlyPouches.set !== 'function') {
        const existingObj = doc.yearlyPouches && typeof doc.yearlyPouches === 'object' ? doc.yearlyPouches : {};
        doc.yearlyPouches = new Map(Object.entries(existingObj));
    }
    const legacyKey = String(LEGACY_BASE_YEAR);
    const existingLegacy = doc.yearlyPouches.get(legacyKey);
    if ((!existingLegacy || existingLegacy.length === 0) && Array.isArray(doc.pouches) && doc.pouches.length > 0) {
        doc.yearlyPouches.set(legacyKey, normalizeYearMonths(doc.pouches));
    }
}

function getStoredYearMonths(doc, year) {
    const yearKey = String(year);
    const fromMap = getYearlyMapValue(doc?.yearlyPouches, yearKey);
    if (Array.isArray(fromMap) && fromMap.length > 0) {
        return normalizeYearMonths(fromMap);
    }
    // Only fall back to legacy `pouches` for the original base year (2026) when `yearlyPouches["2026"]` hasn't been seeded yet
    if (Number(year) === LEGACY_BASE_YEAR && Array.isArray(doc?.pouches) && doc.pouches.length > 0) {
        return normalizeYearMonths(doc.pouches);
    }
    return createDefaultYearMonths();
}

function getYearSpanForDocs(docs, targetYear) {
    const years = [Number(targetYear) || LEGACY_BASE_YEAR];
    let hasLegacyPouches = false;
    (docs || []).forEach((doc) => {
        const keys = getYearlyMapKeys(doc?.yearlyPouches);
        keys.forEach((k) => {
            const n = Number(k);
            if (isValidYear(n)) years.push(n);
        });
        if (Array.isArray(doc?.pouches) && doc.pouches.length > 0) {
            hasLegacyPouches = true;
        }
    });
    if (hasLegacyPouches) {
        years.push(LEGACY_BASE_YEAR);
    }
    return {
        minYear: Math.min(...years),
        maxYear: Math.max(...years)
    };
}

async function fetchFillingDocsByYearMonth(minYear, maxYear) {
    const start = new Date(Date.UTC(minYear, 0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(maxYear, 11, 31, 23, 59, 59, 999));
    const allFillingDocs = await Data.find({
        sectionMain: 'Filling',
        createdAt: { $gte: start, $lte: end }
    })
        .select('sectionMain createdAt dataList.productName dataList.buyerName dataList.packSize dataList.pouchQuantity dataList.empty')
        .lean();

    const docsByYearMonth = new Map();
    for (const doc of allFillingDocs) {
        if (!doc.createdAt) continue;
        const dt = new Date(doc.createdAt);
        const y = dt.getUTCFullYear();
        const mIdx = dt.getUTCMonth();
        const key = `${y}-${mIdx}`;
        if (!docsByYearMonth.has(key)) {
            docsByYearMonth.set(key, []);
        }
        docsByYearMonth.get(key).push(doc);
    }
    return docsByYearMonth;
}

function computeMultiYearLedgerForDoc(doc, docsByYearMonth, minYear, maxYear, isUniversalModel = false) {
    const byYear = {};
    let runningBalance = 0;
    const pName = isUniversalModel ? '' : doc.name;
    const pBuyer = doc.buyer || '';
    const pType = isUniversalModel ? 'universal' : (doc.pouchType || 'exclusive');
    const pSize = doc.packSize || '';

    for (let y = minYear; y <= maxYear; y++) {
        const storedMonths = getStoredYearMonths(doc, y);
        const computedMonths = [];
        for (let mIdx = 0; mIdx < 12; mIdx++) {
            const prevBalance = runningBalance;
            const stockIn = Number(storedMonths[mIdx]?.stock) || 0;
            const entries = storedMonths[mIdx]?.entries || [];
            const monthDocs = docsByYearMonth.get(`${y}-${mIdx}`) || [];
            const { filled, waste } = sumFillingUsage(monthDocs, pName, pBuyer, pType, pSize);
            const remain = prevBalance + stockIn - filled - waste;
            runningBalance = remain;
            computedMonths.push({
                month: String(mIdx + 1),
                stock: stockIn,
                prevBalance,
                filled,
                waste,
                remain,
                entries
            });
        }
        byYear[y] = computedMonths;
    }
    return byYear;
}

function stripMonthForPersistence(m) {
    return {
        month: String(m.month),
        stock: Number(m.stock) || 0,
        prevBalance: Number(m.prevBalance) || 0,
        remain: Number(m.remain) || 0,
        entries: Array.isArray(m.entries)
            ? m.entries.map((e) => ({ date: e?.date || '', quantity: Number(e?.quantity) || 0 }))
            : []
    };
}

function persistLedgerToDoc(doc, byYear, activeYear) {
    ensureLegacyYearMigrated(doc);
    Object.keys(byYear).forEach((yStr) => {
        const months = byYear[yStr].map(stripMonthForPersistence);
        doc.yearlyPouches.set(String(yStr), months);
    });
    const activeMonths = (byYear[activeYear] || createDefaultYearMonths()).map(stripMonthForPersistence);
    doc.pouches = activeMonths;
    doc.markModified('yearlyPouches');
    doc.markModified('pouches');
}

exports.createProduct = async(req,res) => {
try {
    const{name} = req.body;
    const {buyer} = req.params;

    if(!name||!buyer){
        return res.json({error:"Name is required"});
    }

    const existProduct = await Product.find({buyer:buyer,name:name});

    if(existProduct.length){
      return res.status(500).json({
            message:"Product already exists",
        });
    }

    const newProduct = await Product.create({
        buyer,
        name,
    })

    const activeYear = await getActiveYear(req);
    const defaultMonths = createDefaultYearMonths();
    for(let i=0; i<12;i++){
        newProduct.pouches.push(defaultMonths[i]);
        newProduct.dispatched.push({
            month:i+1,
            dispatch:0,
            balance:0,
        })
    }
    newProduct.yearlyPouches = new Map([[String(activeYear), defaultMonths.map((m) => ({ ...m }))]]);

    await newProduct.save();

    res.status(200).json({
        success:true,
        data:newProduct,
        message:"Product created"
    });


} catch (error) {
    console.log(error);
    res.status(400).json({
        message:error
    })
}
}

exports.updateProduct = async(req,res) => {
    try {
   
        const {updatedName} = req.body;
        const {productId} = req.params;
 
        if(!updatedName){
            return res.json({error:"Name is required"});
        }
        
        const existProduct = await Product.findOne({_id:productId});

        if(!existProduct){
          return res.status(500).json({
                message:"Product doesn't exists",
            });
        }

        existProduct.name = updatedName;
        const updatedProduct = await existProduct.save();


        res.status(200).json({
            success:true,
            data:updatedProduct,
            message:"Category updated"
        });
    
    } catch (error) {
        console.log(error);
        res.status(400).json({
            message:error
        })
    }
    }

exports.deleteProduct = async(req,res) => {
        try {

            const {productId} = req.params;
       
        const existProduct = await Product.findOne({_id:productId});
    
        if(!existProduct){
          return res.status(500).json({
                message:"category doesn't exists",
            });
        }   
            
             await Product.findOneAndDelete({_id:productId});
            
            res.status(200).json({
                success:true,
                message:"Product deleted"
            });
        
        } catch (error) {
            console.log(error);
            res.status(400).json({
                message:error
            })
        }
        }

exports.productList = async(req,res) => {
            try {
                const includeLedger = req.query.withPouchLedger === 'true' || req.query.withPouchLedger === '1';
                if (!includeLedger) {
                    const products = await Product.find({});
                    return res.status(200).json({
                        success: true,
                        data: products,
                    });
                }

                const activeYear = await getActiveYear(req);
                const products = await Product.find({}).lean();
                const { minYear } = getYearSpanForDocs(products, activeYear);
                const docsByYearMonth = await fetchFillingDocsByYearMonth(minYear, activeYear);

                const enriched = products.map((p) => {
                    const byYear = computeMultiYearLedgerForDoc(p, docsByYearMonth, minYear, activeYear, false);
                    const yearMonths = (byYear[activeYear] || createDefaultYearMonths()).map(stripMonthForPersistence);
                    return {
                        ...p,
                        activeYear,
                        pouches: yearMonths
                    };
                });

                res.status(200).json({
                    success:true,
                    year: activeYear,
                    data:enriched,    
                });
            
            } catch (error) {
                console.log(error);
                res.status(400).json({
                    message:error
                })
            }
            }

exports.readProduct = async(req,res) => {
                try {
                      
                const existProduct = await Product.findOne({_id:req.params.id});
            
                if(!existProduct){
                  return res.status(500).json({
                        message:"Product doesn't exists",
                    });
                }
                    
            
                    res.status(200).json({
                        success:true,
                        data:existProduct,
                    });
                
                } catch (error) {
                    console.log(error);
                    res.status(400).json({
                        message:error
                    })
                }
                }


function normStr(s) {
    return String(s || '').trim().toLowerCase();
}

exports.updateDispProduct = async(req,res) => {
                try {
                      
                const existProduct = await Product.findOne({_id:req.params.id});
                    
                const {buyer,box,dispatched,issue,month,product} = req.body;

                const activeYear = await getActiveYear(req);
                const mIdx = Number(month) - 1;
                const daysInMonth = getDaysInMonth(activeYear, Number(month));
                const startDate = new Date(Date.UTC(activeYear, mIdx, 1, 0, 0, 0, 0));
                const endDate = new Date(Date.UTC(activeYear, mIdx, daysInMonth, 23, 59, 59, 999));

                const existData = await Data.find({createdAt:{
                    $gte:startDate,
                    $lte:endDate
                } });

                if(!existProduct){
                  return res.status(500).json({
                        message:"Product doesn't exists",
                    });
                }

                if(dispatched && issue && box){

                    existProduct.dispatched[month-1].dispatch = parseInt(dispatched) + (existProduct.dispatched[month-1].dispatch || 0);
                    existProduct.dispatched[month-1].balance = ( existData.reduce((acc,obj)=> acc+(obj.dataList || []).filter(item=>normStr(item.productName) === normStr(product) && normStr(item.buyerName) === normStr(buyer) ).reduce( (accumulator, obj) => accumulator + (Number(obj.pouchPacked) || 0),0),0) -  existProduct.dispatched[month-1].dispatch ) 
            
                       await Dispatch.create({
                            buyerName:buyer,
                            productName:existProduct.name,
                            pouchDispatched:dispatched,
                            box,
                            lDate:issue,
                        })
                    
                    await existProduct.save();
                    }
                
                    res.status(200).json({
                        success:true,
                        message:"updateDispProduct"
                    });
                
                } catch (error) {
                    console.log(error);
                    res.status(400).json({
                        message:error
                    })
                }
                }


function normalizePackSize(val) {
    if (!val && val !== 0) return '';
    const s = String(val).trim().toLowerCase();
    const num = parseFloat(s.replace(/[^0-9.]/g, ''));
    if (isNaN(num) || num <= 0) return s;
    if (s.includes('kg') || num < 5) {
        // e.g. 0.14 kg -> 140g, 0.25 -> 250g
        const grams = Math.round(num * 1000);
        return `${grams}g`;
    }
    const grams = Math.round(num);
    return `${grams}g`;
}

function sumFillingUsage(existData, productName, buyerName, pouchType = 'exclusive', packSize = '') {
    let filled = 0;
    let waste = 0;
    const pNorm = normStr(productName);
    const bNorm = normStr(buyerName);
    const sizeNorm = normalizePackSize(packSize);

    existData
        .filter((doc) => doc.sectionMain === "Filling")
        .forEach((doc) => {
            (doc.dataList || []).forEach((item) => {
                if (pouchType === 'universal' && sizeNorm) {
                    // Universal pouch deduction: deducted based on pack size whatever the product
                    const itemSize = normalizePackSize(item.packSize);
                    const itemBuyerNorm = normStr(item.buyerName);
                    // Match buyer if specified for buyer-specific shared packaging (e.g. Buyer C fixed 140g packaging)
                    const buyerMatch = !bNorm || itemBuyerNorm === bNorm || bNorm === 'universal' || bNorm === 'general';
                    if (itemSize === sizeNorm && buyerMatch) {
                        filled += Number(item.pouchQuantity) || 0;
                        waste += Number(item.empty) || 0;
                    }
                } else {
                    // Exclusive pouch deduction: using buyer name and product name (no changes)
                    if (normStr(item.productName) === pNorm && normStr(item.buyerName) === bNorm) {
                        filled += Number(item.pouchQuantity) || 0;
                        waste += Number(item.empty) || 0;
                    }
                }
            });
        });
    return { filled, waste };
}

exports.updatePouches = async(req,res) => {
    try {
        const existProduct = await Product.findOne({_id:req.params.id});
        const {pouches,month,mode,date,year} = req.body;
        const monthIndex = Number(month) - 1;
        const qty = parseInt(pouches, 10);

        if(!existProduct){
            return res.status(500).json({ message:"Product doesn't exist" });
        }

        if (pouches === undefined || pouches === null || pouches === "") {
            return res.status(400).json({ message:"Pouch count is required" });
        }

        if (Number.isNaN(qty)) {
            return res.status(400).json({ message: "Invalid pouch count" });
        }

        if (monthIndex < 0 || monthIndex > 11) {
            return res.status(400).json({ message: "Invalid month" });
        }

        if (mode === "add" && !date) {
            return res.status(400).json({ message: "Date is required to add pouches" });
        }

        const activeYear = isValidYear(year) ? Number(year) : await getActiveYear(req);

        const isUniversal = existProduct.pouchType === 'universal' && existProduct.packSize;
        const targetSize = normalizePackSize(existProduct.packSize);

        // Find all sibling products if this is a shared universal pouch
        const sharedProducts = isUniversal
            ? await Product.find({
                pouchType: 'universal',
                $or: [
                    { packSize: existProduct.packSize },
                    { packSize: targetSize }
                ],
                ...(existProduct.buyer ? { buyer: existProduct.buyer } : {})
            })
            : [existProduct];

        // First migrate legacy 2026 data and apply the stock update for activeYear / monthIndex
        for (const prod of sharedProducts) {
            ensureLegacyYearMigrated(prod);
            const yearMonths = getStoredYearMonths(prod, activeYear);
            const pouchMonth = yearMonths[monthIndex];
            if (!Array.isArray(pouchMonth.entries)) {
                pouchMonth.entries = [];
            }

            if (mode === "add") {
                pouchMonth.stock = (Number(pouchMonth.stock) || 0) + qty;
                pouchMonth.entries.push({ date, quantity: qty });
            } else {
                pouchMonth.stock = qty;
            }

            prod.yearlyPouches.set(String(activeYear), yearMonths);
            prod.markModified('yearlyPouches');
        }

        // Recompute full multi-year carryover chain across all years so Dec -> Jan propagates automatically
        const { minYear, maxYear } = getYearSpanForDocs(sharedProducts, activeYear);
        const docsByYearMonth = await fetchFillingDocsByYearMonth(minYear, maxYear);

        for (const prod of sharedProducts) {
            const byYear = computeMultiYearLedgerForDoc(prod, docsByYearMonth, minYear, maxYear, false);
            persistLedgerToDoc(prod, byYear, activeYear);
            await prod.save();
        }

        // Also sync UniversalPouch record if universal
        if (isUniversal) {
            let uPouch = await UniversalPouch.findOne({
                packSize: targetSize,
                buyer: existProduct.buyer || ''
            });
            if (!uPouch) {
                uPouch = new UniversalPouch({
                    name: `Universal ${targetSize} Pouch`,
                    packSize: targetSize,
                    buyer: existProduct.buyer || '',
                    pouches: UniversalPouch.createDefaultMonths()
                });
            }
            const refProd = sharedProducts[0];
            ensureLegacyYearMigrated(uPouch);
            const refYearMonths = getStoredYearMonths(refProd, activeYear);
            const uYearMonths = getStoredYearMonths(uPouch, activeYear);
            uYearMonths[monthIndex].stock = refYearMonths[monthIndex].stock;
            uYearMonths[monthIndex].entries = refYearMonths[monthIndex].entries;
            uPouch.yearlyPouches.set(String(activeYear), uYearMonths);
            const uByYear = computeMultiYearLedgerForDoc(uPouch, docsByYearMonth, minYear, maxYear, true);
            persistLedgerToDoc(uPouch, uByYear, activeYear);
            await uPouch.save();
        }

        res.status(200).json({ success: true });
    } catch (error) {
        console.log(error);
        res.status(400).json({ message: error.message || error });
    }
};

exports.syncAllProductsPouchLedger = async (targetYear) => {
    const activeYear = isValidYear(targetYear) ? Number(targetYear) : await getActiveYear();
    const [products, universalPouches] = await Promise.all([
        Product.find({}),
        UniversalPouch.find({})
    ]);

    const { minYear, maxYear } = getYearSpanForDocs([...products, ...universalPouches], activeYear);
    const docsByYearMonth = await fetchFillingDocsByYearMonth(minYear, maxYear);

    for (const prod of products) {
        const byYear = computeMultiYearLedgerForDoc(prod, docsByYearMonth, minYear, maxYear, false);
        persistLedgerToDoc(prod, byYear, activeYear);
    }
    for (const uPouch of universalPouches) {
        const byYear = computeMultiYearLedgerForDoc(uPouch, docsByYearMonth, minYear, maxYear, true);
        persistLedgerToDoc(uPouch, byYear, activeYear);
    }

    await Promise.all([
        ...products.map((p) => p.save()),
        ...universalPouches.map((u) => u.save())
    ]);
};

exports.updaterOne = async(req,res) => {
    try {
        const activeYear = await getActiveYear(req);
        const [existProduct, universalPouches] = await Promise.all([
            Product.find({}),
            UniversalPouch.find({})
        ]);

        const startOfYear = new Date(Date.UTC(activeYear, 0, 1, 0, 0, 0, 0));
        const endOfYear = new Date(Date.UTC(activeYear, 11, 31, 23, 59, 59, 999));

        const { minYear, maxYear } = getYearSpanForDocs([...existProduct, ...universalPouches], activeYear);

        const [allYearDispatchData, docsByYearMonth] = await Promise.all([
            Data.find({
                createdAt: { $gte: startOfYear, $lte: endOfYear }
            }).lean(),
            fetchFillingDocsByYearMonth(minYear, maxYear)
        ]);

        const docsByMonth = Array.from({ length: 12 }, () => []);
        for (const doc of allYearDispatchData) {
            const mIdx = new Date(doc.createdAt).getUTCMonth();
            if (mIdx >= 0 && mIdx < 12) {
                docsByMonth[mIdx].push(doc);
            }
        }

        for (let index = 0; index < existProduct.length; index++) {
            const newProduct = existProduct[index];
            const pNorm = normStr(newProduct.name);
            const bNorm = normStr(newProduct.buyer);

            for (let mIdx = 0; mIdx < 12; mIdx++) {
                const existData = docsByMonth[mIdx];
                const packedSum = existData.reduce(
                    (acc, obj) =>
                        acc +
                        (obj.dataList || [])
                            .filter((item) => normStr(item.productName) === pNorm && normStr(item.buyerName) === bNorm)
                            .reduce((accumulator, obj) => accumulator + (Number(obj.pouchPacked) || 0), 0),
                    0
                );

                if (newProduct.dispatched?.[mIdx]) {
                    newProduct.dispatched[mIdx].balance =
                        packedSum - (newProduct.dispatched[mIdx]?.dispatch ? Number(newProduct.dispatched[mIdx].dispatch) : 0);
                }
            }

            const byYear = computeMultiYearLedgerForDoc(newProduct, docsByYearMonth, minYear, maxYear, false);
            persistLedgerToDoc(newProduct, byYear, activeYear);
        }

        for (const uPouch of universalPouches) {
            const byYear = computeMultiYearLedgerForDoc(uPouch, docsByYearMonth, minYear, maxYear, true);
            persistLedgerToDoc(uPouch, byYear, activeYear);
        }

        await Promise.all([
            ...existProduct.map((p) => p.save()),
            ...universalPouches.map((u) => u.save())
        ]);

        res.status(200).json({ success: true });
    } catch (error) {
        console.log(error);
        res.status(400).json({ message: error.message || error });
    }
};

exports.getPouchSummary = async (req, res) => {
    try {
        const month = Number(req.query.month) || (new Date().getMonth() + 1);
        const monthIndex = Math.max(0, Math.min(11, month - 1));

        const activeYear = await getActiveYear(req);
        const products = await Product.find({}).lean();
        const { minYear } = getYearSpanForDocs(products, activeYear);
        const docsByYearMonth = await fetchFillingDocsByYearMonth(minYear, activeYear);

        const productSummaries = products.map((p) => {
            const byYear = computeMultiYearLedgerForDoc(p, docsByYearMonth, minYear, activeYear, false);
            const mData = byYear[activeYear]?.[monthIndex] || {
                stock: 0,
                prevBalance: 0,
                filled: 0,
                waste: 0,
                remain: 0,
                entries: []
            };

            return {
                _id: p._id,
                name: p.name,
                buyer: p.buyer,
                pouchType: p.pouchType || 'exclusive',
                packSize: p.packSize || '',
                universalPouchName: p.universalPouchName || '',
                stockIn: mData.stock,
                prevBalance: mData.prevBalance,
                filled: mData.filled,
                waste: mData.waste,
                currentBalance: mData.remain,
                remain: mData.remain,
                entries: mData.entries || []
            };
        });

        const universalPoolsMap = new Map();
        productSummaries.forEach((ps) => {
            if (ps.pouchType === 'universal' && ps.packSize) {
                const normSize = normalizePackSize(ps.packSize);
                const poolKey = `${normStr(ps.buyer)}_${normSize}`;
                if (!universalPoolsMap.has(poolKey)) {
                    universalPoolsMap.set(poolKey, {
                        poolKey,
                        buyer: ps.buyer,
                        packSize: normSize,
                        name: `Universal ${normSize} Pouch (${ps.buyer})`,
                        stockIn: ps.stockIn,
                        prevBalance: ps.prevBalance,
                        filled: ps.filled,
                        waste: ps.waste,
                        currentBalance: ps.currentBalance,
                        products: [ps.name]
                    });
                } else {
                    const existing = universalPoolsMap.get(poolKey);
                    if (!existing.products.includes(ps.name)) {
                        existing.products.push(ps.name);
                    }
                }
            }
        });

        res.status(200).json({
            success: true,
            year: activeYear,
            month,
            products: productSummaries,
            universalPools: Array.from(universalPoolsMap.values())
        });
    } catch (error) {
        console.error('getPouchSummary error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

exports.updatePouchConfig = async (req, res) => {
    try {
        const { id } = req.params;
        const { pouchType, packSize, universalPouchName } = req.body;

        const product = await Product.findById(id);
        if (!product) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }

        if (pouchType && ['exclusive', 'universal'].includes(pouchType)) {
            product.pouchType = pouchType;
        }
        if (packSize !== undefined) {
            product.packSize = normalizePackSize(packSize);
        }
        if (universalPouchName !== undefined) {
            product.universalPouchName = universalPouchName;
        }

        await product.save();
        res.status(200).json({ success: true, message: 'Pouch configuration updated', data: product });
    } catch (error) {
        console.error('updatePouchConfig error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

exports.updateUniversalPouch = async (req, res) => {
    try {
        const { packSize, buyer, pouches, month, mode, date, year } = req.body;
        const monthIndex = Number(month) - 1;
        const qty = parseInt(pouches, 10);
        const normSize = normalizePackSize(packSize);

        if (!normSize) {
            return res.status(400).json({ success: false, message: 'Pack size is required' });
        }
        if (monthIndex < 0 || monthIndex > 11) {
            return res.status(400).json({ success: false, message: 'Invalid month' });
        }
        if (mode === 'add' && !date) {
            return res.status(400).json({ success: false, message: 'Date is required to add pouches' });
        }

        const activeYear = isValidYear(year) ? Number(year) : await getActiveYear(req);

        let uPouch = await UniversalPouch.findOne({
            packSize: normSize,
            ...(buyer ? { buyer: buyer } : {})
        });
        if (!uPouch) {
            uPouch = new UniversalPouch({
                name: `Universal ${normSize} Pouch`,
                packSize: normSize,
                buyer: buyer || '',
                pouches: UniversalPouch.createDefaultMonths()
            });
        }

        ensureLegacyYearMigrated(uPouch);
        const uYearMonths = getStoredYearMonths(uPouch, activeYear);
        const uMonth = uYearMonths[monthIndex];
        if (!Array.isArray(uMonth.entries)) uMonth.entries = [];

        if (mode === 'add') {
            uMonth.stock = (Number(uMonth.stock) || 0) + qty;
            uMonth.entries.push({ date, quantity: qty });
        } else {
            uMonth.stock = qty;
        }
        uPouch.yearlyPouches.set(String(activeYear), uYearMonths);
        uPouch.markModified('yearlyPouches');

        const query = {
            pouchType: 'universal',
            $or: [{ packSize: normSize }, { packSize: packSize }]
        };
        if (buyer) query.buyer = buyer;
        const matchingProducts = await Product.find(query);

        for (const prod of matchingProducts) {
            ensureLegacyYearMigrated(prod);
            const pYearMonths = getStoredYearMonths(prod, activeYear);
            pYearMonths[monthIndex].stock = uMonth.stock;
            pYearMonths[monthIndex].entries = uMonth.entries;
            prod.yearlyPouches.set(String(activeYear), pYearMonths);
            prod.markModified('yearlyPouches');
        }

        const { minYear, maxYear } = getYearSpanForDocs([uPouch, ...matchingProducts], activeYear);
        const docsByYearMonth = await fetchFillingDocsByYearMonth(minYear, maxYear);

        const uByYear = computeMultiYearLedgerForDoc(uPouch, docsByYearMonth, minYear, maxYear, true);
        persistLedgerToDoc(uPouch, uByYear, activeYear);
        await uPouch.save();

        for (const prod of matchingProducts) {
            const pByYear = computeMultiYearLedgerForDoc(prod, docsByYearMonth, minYear, maxYear, false);
            persistLedgerToDoc(prod, pByYear, activeYear);
            await prod.save();
        }

        res.status(200).json({ success: true, message: 'Universal pouch updated', data: uPouch });
    } catch (error) {
        console.error('updateUniversalPouch error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

