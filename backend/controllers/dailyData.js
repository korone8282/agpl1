require("dotenv").config();
const Data = require('../models/dataModel');
const Container = require('../models/containerModel');
const DataVerification = require('../models/dataVerificationModel');
const { getActiveYear, setActiveYear, getDaysInMonth } = require('../utils/appYear');
const { syncAllProductsPouchLedger } = require('./product');

// Helper: parse any date string ("YYYY-MM-DD", "DD-MM-YYYY", day number, or Date) into Noon UTC (12:00:00.000Z)
// so it never shifts to the previous or next day across UTC / IST / US timezones.
function parseCalendarDate(input, fallbackMonth, activeYear = 2026) {
    const now = new Date();
    const defaultYear = Number(activeYear) || 2026;
    const defaultMonth = Number(fallbackMonth) || (now.getMonth() + 1);

    if (!input) {
        return {
            year: defaultYear,
            month: defaultMonth,
            day: now.getDate()
        };
    }

    const str = String(input).trim();
    // Match YYYY-MM-DD
    const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) {
        return {
            year: Number(ymd[1]),
            month: Number(ymd[2]),
            day: Number(ymd[3])
        };
    }

    // Match DD-MM-YYYY or DD/MM/YYYY
    const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (dmy) {
        return {
            year: Number(dmy[3]),
            month: Number(dmy[2]),
            day: Number(dmy[1])
        };
    }

    // Plain day-of-month number (e.g. "17")
    if (/^\d{1,2}$/.test(str)) {
        return {
            year: defaultYear,
            month: defaultMonth,
            day: Number(str)
        };
    }

    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        return {
            year: parsed.getUTCFullYear(),
            month: parsed.getUTCMonth() + 1,
            day: parsed.getUTCDate()
        };
    }

    return {
        year: defaultYear,
        month: defaultMonth,
        day: now.getDate()
    };
}

function getDayBoundsUTC(year, month, day) {
    const start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    const noon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
    return { start, end, noon };
}

exports.createData = async(req,res) => {
try {

    const {string,dayTime} = req.params;

    const activeYear = await getActiveYear(req);
    const dataItems = req.body;
    const section = string.split("_")[0];
    const rawDatePart = string.split("_").slice(1).join("_");
    const { year, month, day } = parseCalendarDate(rawDatePart, null, activeYear);
    const { start, end, noon: newdate } = getDayBoundsUTC(year, month, day);

     if(!dataItems.length){
       return res.status(400).json({
            message:"Empty Entry Submitted",
        })
     }

     const existData = await Data.find({
        createdAt: { $gte: start, $lte: end },
        sectionMain: new RegExp(`^${String(section || '').trim()}$`, 'i'),
        dayTime: new RegExp(`^${String(dayTime || 'Day').trim()}$`, 'i')
    });

        if(existData.length){
         return res.status(404).json({
         message:"Data for this date already exists",
         })
    }

    const newData = await Data.create({
        sectionMain: section,
        dataList: dataItems,
        dayTime:dayTime,
        createdAt:newdate,
    })

    res.status(200).json({
        success:true,
        data:newData,
        message:"Data created"
    });


} catch (error) {
    console.log(error);
    res.status(400).json({
        message:error
    })
}
}

exports.readData = async(req,res) => {
    try {
    
        const activeYear = await getActiveYear(req);
        const {date,month} = req.params;
        const parsed = parseCalendarDate(date, month, activeYear);
        const targetMonth = Number(month) || parsed.month;
        const { start, end } = getDayBoundsUTC(parsed.year || activeYear, targetMonth, parsed.day);

        const existData = await Data.find({createdAt:{
            $gte:start,
            $lte:end
        }});

            if(!existData.length){
             return res.status(404).json({
             message:"data doesn't exists",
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

exports.deleteData = async(req,res)=>{
    try {
        const data = await Data.findById(req.params.id);

        if(!data){
            res.status(404).json({
                success:false,
                data:"no product exists",
            }); 
            return;
        }
        
        await Data.findOneAndDelete({_id:req.params.id});

        
        res.status(200).json({
            success:true,
            message:"data successfully deleted",
        })

    } catch (error) {
    console.log(error);
        res.status(500).json({
            success:false,
            data:error,
    });
    }
}

function escapeRegex(str) {
    return String(str || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTrimmedRegex(str) {
    return new RegExp(`^\\s*${escapeRegex(str)}\\s*$`, 'i');
}

exports.readBuyerData = async(req,res) => {
    try {

        const {start,end,buyer} = req.body;

        if(!start||!end||!buyer){
            return res.status(400).json({
                success:false,
                data:"no data found"
    
            })
         }
    
        const activeYear = await getActiveYear(req);
        const sParsed = parseCalendarDate(start, null, activeYear);
        const eParsed = parseCalendarDate(end, null, activeYear);
        const startDate = getDayBoundsUTC(sParsed.year, sParsed.month, sParsed.day).start;
        const endDate = getDayBoundsUTC(eParsed.year, eParsed.month, eParsed.day).end;

        const existData = await Data.find({createdAt:{
            $gte:startDate,
            $lte:endDate
        },dataList:{ $elemMatch: { buyerName: buildTrimmedRegex(buyer) } } });

            if(!existData.length){
             return res.status(404).json({
             message:"data doesn't exists",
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

exports.readMonthlyData = async(req,res) => {
            try {

                const activeYear = await getActiveYear(req);
                const {month} = req.params;
                const m = Number(month);
                const daysInMonth = getDaysInMonth(activeYear, m);
                const startDate = new Date(Date.UTC(activeYear, m - 1, 1, 0, 0, 0, 0));
                const endDate = new Date(Date.UTC(activeYear, m - 1, daysInMonth, 23, 59, 59, 999));

                const existData = await Data.find({createdAt:{
                    $gte:startDate,
                    $lte:endDate
                } });
        
                    if(!existData.length){
                     return res.status(404).json({
                     message:"data doesn't exists",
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


exports.readDvN = async(req,res) => {
                    try {

                        const {start,end} = req.body;
                  
                        const activeYear = await getActiveYear(req);
                        const sParsed = parseCalendarDate(start, null, activeYear);
                        const eParsed = parseCalendarDate(end, null, activeYear);
                        const startDate = getDayBoundsUTC(sParsed.year, sParsed.month, sParsed.day).start;
                        const endDate = getDayBoundsUTC(eParsed.year, eParsed.month, eParsed.day).end;
                
                        const existData = await Data.find({createdAt:{
                            $gte:startDate,
                            $lte:endDate
                        }}).sort({"createdAt": -1});
                      
                            if(!existData.length){
                             return res.status(404).json({
                             message:"data doesn't exists",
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

exports.readKvF = async(req,res) => {
                            try {

                                const {datey} = req.body;

                                const activeYear = await getActiveYear(req);
                                const parsed = parseCalendarDate(datey, null, activeYear);
                                const { start: startDate, end: endDate } = getDayBoundsUTC(parsed.year, parsed.month, parsed.day);

                                const existData = await Data.find({createdAt:{
                                    $gte:startDate,
                                    $lte:endDate,    
                                }});
                              
                                    if(!existData.length){
                                     return res.status(404).json({
                                     message:"data doesn't exists",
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


exports.ProductData = async(req,res) => {
                    try {

                        const {start,end,product} = req.body;

                        if (!start || !end || !product || (!product.name && !product.buyer)) {
                            return res.status(400).json({
                                message: "Missing date range or product/buyer selection",
                            });
                        }

                        const activeYear = await getActiveYear(req);
                        const sParsed = parseCalendarDate(start, null, activeYear);
                        const eParsed = parseCalendarDate(end, null, activeYear);
                        const startDate = getDayBoundsUTC(sParsed.year, sParsed.month, sParsed.day).start;
                        const endDate = getDayBoundsUTC(eParsed.year, eParsed.month, eParsed.day).end;

                        const elemMatchQuery = {};
                        if (product.buyer && String(product.buyer).trim()) {
                            elemMatchQuery.buyerName = buildTrimmedRegex(product.buyer);
                        }
                        if (product.name && String(product.name).trim() && String(product.name).trim().toUpperCase() !== 'ALL') {
                            elemMatchQuery.productName = buildTrimmedRegex(product.name);
                        }

                        const existData = await Data.find({
                            createdAt: {
                                $gte: startDate,
                                $lte: endDate
                            },
                            dataList: { $elemMatch: elemMatchQuery },
                        }).sort({ createdAt: 1 });

                        if(!existData.length){
                            return res.status(404).json({
                                message:"Data Doesn't Exists",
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
                                  
                         
exports.readLeft = async(req,res) => {
                            try {
                            
                                const activeYear = await getActiveYear(req);
                                const now = new Date();
                                let existData;

                                if (activeYear === now.getUTCFullYear()) {
                                    const upperDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
                                    const lowerDate = new Date(upperDate.getTime() - 14 * 24 * 60 * 60 * 1000);
                                    lowerDate.setUTCHours(0, 0, 0, 0);

                                    existData = await Data.find({createdAt:{
                                        $gte:lowerDate,
                                        $lte:upperDate
                                    }}).sort({"createdAt": -1});
                                } else {
                                    const startOfYear = new Date(Date.UTC(activeYear, 0, 1, 0, 0, 0, 0));
                                    const endOfYear = new Date(Date.UTC(activeYear, 11, 31, 23, 59, 59, 999));
                                    existData = await Data.find({createdAt:{
                                        $gte:startOfYear,
                                        $lte:endOfYear
                                    }}).sort({"createdAt": -1}).limit(60);
                                }

                                    if(!existData.length){
                                     return res.status(404).json({
                                     message:"data doesn't exists",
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

exports.getAppYear = async (req, res) => {
    try {
        const year = await getActiveYear(req);
        res.status(200).json({ success: true, year });
    } catch (error) {
        console.error('getAppYear error:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to get active year' });
    }
};

exports.updateAppYear = async (req, res) => {
    try {
        const { year, password } = req.body || {};
        if (String(password || '').trim() !== '6767') {
            return res.status(403).json({
                success: false,
                message: 'Invalid admin confirmation password'
            });
        }
        const updatedYear = await setActiveYear(year);
        try {
            await syncAllProductsPouchLedger(updatedYear);
        } catch (syncErr) {
            console.error('syncAllProductsPouchLedger on year switch error:', syncErr);
        }
        res.status(200).json({
            success: true,
            year: updatedYear,
            message: `Active year updated to ${updatedYear}`
        });
    } catch (error) {
        console.error('updateAppYear error:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Failed to update active year'
        });
    }
};

exports.getPouchMatch = async (req, res) => {
    try {
        const rawInput = req.body?.batchCodes;
        let tokens = [];
        if (Array.isArray(rawInput)) {
            tokens = rawInput
                .flatMap((v) => String(v || '').split(/[\s,;]+/))
                .map((s) => s.trim())
                .filter(Boolean);
        } else if (typeof rawInput === 'string') {
            tokens = rawInput
                .split(/[\s,;]+/)
                .map((s) => s.trim())
                .filter(Boolean);
        }

        // Deduplicate tokens (case-insensitive) while preserving order
        const uniqueTokens = [];
        const seenTok = new Set();
        for (const t of tokens) {
            const low = t.toLowerCase();
            if (!seenTok.has(low)) {
                seenTok.add(low);
                uniqueTokens.push(t);
            }
        }

        if (uniqueTokens.length === 0) {
            return res.status(200).json({
                success: true,
                data: [],
                notFoundCodes: []
            });
        }

        const regexes = uniqueTokens.map((t) => new RegExp(escapeRegex(t), 'i'));

        // Query ALL dates across Filling and Dispatch sections
        const docs = await Data.find({
            sectionMain: { $in: ['Filling', 'Dispatch'] },
            'dataList.batch': { $in: regexes }
        }).sort({ createdAt: 1 });

        const normSpace = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

        // Collect all candidate items that match at least one token
        const candidateEntries = [];
        for (const doc of docs) {
            const section = doc.sectionMain;
            const dateIso = doc.createdAt ? new Date(doc.createdAt).toISOString() : '';
            const dateKey = dateIso ? dateIso.substring(0, 10) : '';
            const dayTime = doc.dayTime || 'Day';

            (doc.dataList || []).forEach((item, idx) => {
                const rawBatch = String(item.batch || '').trim();
                if (!rawBatch) return;
                const batchLow = rawBatch.toLowerCase();

                const isMatch = uniqueTokens.some((tok) => {
                    const tLow = tok.toLowerCase();
                    return batchLow === tLow || batchLow.includes(tLow);
                });
                if (!isMatch) return;

                candidateEntries.push({
                    docId: String(doc._id),
                    itemIdx: idx,
                    date: dateIso,
                    dateKey,
                    dayTime,
                    section,
                    buyerName: String(item.buyerName || '').trim(),
                    productName: String(item.productName || '').trim(),
                    batch: rawBatch,
                    batchLow,
                    container: String(item.container || '').trim(),
                    packSize: item.packSize ?? '',
                    pouchFilled: section === 'Filling' ? (Number(item.pouchQuantity) || 0) : null,
                    pouchWasted: section === 'Filling' ? (Number(item.empty) || 0) : null,
                    pouchPacked: section === 'Dispatch' ? (Number(item.pouchPacked) || 0) : null,
                    pouchLeaked: section === 'Dispatch' ? (Number(item.leaked) || 0) : null,
                    xRay: section === 'Dispatch' ? (Number(item.foreignMatter) || 0) : null,
                    box: section === 'Dispatch' ? (Number(item.box) || 0) : null
                });
            });
        }

        // For each token: prefer exact case-insensitive batch matches if any exist; otherwise allow partial matches
        const matchedEntryIds = new Set();
        const notFoundCodes = [];

        uniqueTokens.forEach((tok) => {
            const tLow = tok.toLowerCase();
            const exact = candidateEntries.filter((e) => e.batchLow === tLow);
            const chosen = exact.length > 0
                ? exact
                : candidateEntries.filter((e) => e.batchLow.includes(tLow));

            if (chosen.length === 0) {
                notFoundCodes.push(tok);
            } else {
                chosen.forEach((e) => matchedEntryIds.add(`${e.docId}_${e.itemIdx}`));
            }
        });

        const finalEntries = candidateEntries.filter((e) => matchedEntryIds.has(`${e.docId}_${e.itemIdx}`));

        // Group into summary rows by (normalizedBatch, normalizedBuyer, normalizedProduct)
        const groupMap = new Map();

        finalEntries.forEach((entry) => {
            const groupKey = `${normSpace(entry.batch)}|||${normSpace(entry.buyerName)}|||${normSpace(entry.productName)}`;
            if (!groupMap.has(groupKey)) {
                groupMap.set(groupKey, {
                    key: groupKey,
                    buyerName: entry.buyerName,
                    productName: entry.productName,
                    batch: entry.batch,
                    pouchFilled: 0,
                    pouchWasted: 0,
                    pouchPacked: 0,
                    pouchLeaked: 0,
                    xRay: 0,
                    difference: 0,
                    entries: []
                });
            }

            const grp = groupMap.get(groupKey);
            if (entry.section === 'Filling') {
                grp.pouchFilled += entry.pouchFilled || 0;
                grp.pouchWasted += entry.pouchWasted || 0;
            } else if (entry.section === 'Dispatch') {
                grp.pouchPacked += entry.pouchPacked || 0;
                grp.pouchLeaked += entry.pouchLeaked || 0;
                grp.xRay += entry.xRay || 0;
            }

            grp.entries.push({
                id: `${entry.docId}_${entry.itemIdx}`,
                date: entry.date,
                dateKey: entry.dateKey,
                dayTime: entry.dayTime,
                section: entry.section,
                container: entry.container,
                packSize: entry.packSize,
                buyerName: entry.buyerName,
                productName: entry.productName,
                batch: entry.batch,
                pouchFilled: entry.pouchFilled,
                pouchWasted: entry.pouchWasted,
                pouchPacked: entry.pouchPacked,
                pouchLeaked: entry.pouchLeaked,
                xRay: entry.xRay,
                box: entry.box
            });
        });

        const results = Array.from(groupMap.values()).map((grp) => {
            // Difference = Pouch Filled - (Pouch Packed + Pouch Leaked + X-Ray)
            grp.difference = grp.pouchFilled - (grp.pouchPacked + grp.pouchLeaked + grp.xRay);
            grp.entries.sort((a, b) => {
                if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
                if (a.section !== b.section) return a.section === 'Filling' ? -1 : 1;
                return a.dayTime.localeCompare(b.dayTime);
            });
            return grp;
        });

        // Sort results following the order of user's entered batch codes
        results.sort((a, b) => {
            const aLow = a.batch.toLowerCase();
            const bLow = b.batch.toLowerCase();
            const idxA = uniqueTokens.findIndex((t) => aLow === t.toLowerCase() || aLow.includes(t.toLowerCase()));
            const idxB = uniqueTokens.findIndex((t) => bLow === t.toLowerCase() || bLow.includes(t.toLowerCase()));
            if (idxA !== idxB) return idxA - idxB;
            const buyComp = a.buyerName.localeCompare(b.buyerName);
            if (buyComp !== 0) return buyComp;
            return a.productName.localeCompare(b.productName);
        });

        res.status(200).json({
            success: true,
            data: results,
            notFoundCodes
        });
    } catch (error) {
        console.error('getPouchMatch error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to compute pouch match'
        });
    }
};

exports.getPouchMatchBatchSuggestions = async (req, res) => {
    try {
        const docs = await Data.aggregate([
            { $match: { sectionMain: { $in: ['Filling', 'Dispatch'] } } },
            { $unwind: '$dataList' },
            { $match: { 'dataList.batch': { $exists: true, $type: 'string', $ne: '' } } },
            {
                $project: {
                    createdAt: 1,
                    sectionMain: 1,
                    batchTrimmed: { $trim: { input: '$dataList.batch' } },
                    buyerName: { $ifNull: ['$dataList.buyerName', ''] },
                    productName: { $ifNull: ['$dataList.productName', ''] },
                    pouchQuantity: { $ifNull: ['$dataList.pouchQuantity', 0] },
                    pouchPacked: { $ifNull: ['$dataList.pouchPacked', 0] }
                }
            },
            { $match: { batchTrimmed: { $ne: '' } } },
            { $sort: { createdAt: -1 } },
            {
                $group: {
                    _id: { $toLower: '$batchTrimmed' },
                    batchCode: { $first: '$batchTrimmed' },
                    buyerName: { $first: '$buyerName' },
                    productName: { $first: '$productName' },
                    latestDate: { $max: '$createdAt' },
                    sections: { $addToSet: '$sectionMain' },
                    pouchFilled: {
                        $sum: { $cond: [{ $eq: ['$sectionMain', 'Filling'] }, '$pouchQuantity', 0] }
                    },
                    pouchPacked: {
                        $sum: { $cond: [{ $eq: ['$sectionMain', 'Dispatch'] }, '$pouchPacked', 0] }
                    }
                }
            },
            { $sort: { latestDate: -1 } },
            { $limit: 1000 }
        ]);

        const suggestions = docs.map((d) => ({
            batchCode: d.batchCode,
            buyerName: String(d.buyerName || '').trim(),
            productName: String(d.productName || '').trim(),
            latestDate: d.latestDate ? new Date(d.latestDate).toISOString().slice(0, 10) : '',
            hasFilling: Array.isArray(d.sections) && d.sections.includes('Filling'),
            hasDispatch: Array.isArray(d.sections) && d.sections.includes('Dispatch'),
            pouchFilled: Number(d.pouchFilled) || 0,
            pouchPacked: Number(d.pouchPacked) || 0
        }));

        res.status(200).json({
            success: true,
            data: suggestions
        });
    } catch (error) {
        console.error('getPouchMatchBatchSuggestions error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to fetch batch suggestions'
        });
    }
};

exports.getFGStock = async (req, res) => {
    try {
        const [dispatchedContainers, docs] = await Promise.all([
            Container.find({ status: 'Dispatched' })
                .select('name type dispatchedAt')
                .lean(),
            Data.find({ sectionMain: { $in: ['Filling', 'Dispatch'] } })
                .select(
                    'sectionMain createdAt dayTime dataList.batch dataList.buyerName dataList.productName dataList.container dataList.pouchQuantity dataList.pouchPacked dataList.leaked dataList.foreignMatter'
                )
                .sort({ createdAt: 1 })
                .lean()
        ]);

        const normSpace = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

        const dispatchedContainerMap = new Map();
        dispatchedContainers.forEach((c) => {
            const k = normSpace(c.name);
            if (k) {
                dispatchedContainerMap.set(k, {
                    name: c.name,
                    type: c.type || 'Export',
                    dispatchedAt: c.dispatchedAt ? new Date(c.dispatchedAt).toISOString().slice(0, 10) : ''
                });
            }
        });

        if (dispatchedContainerMap.size === 0) {
            return res.status(200).json({
                success: true,
                data: []
            });
        }

        const groupMap = new Map();

        for (const doc of docs) {
            const section = doc.sectionMain;
            const dateKey = doc.createdAt ? new Date(doc.createdAt).toISOString().slice(0, 10) : '';

            for (const item of (doc.dataList || [])) {
                const rawBatch = String(item.batch || '').trim();
                if (!rawBatch) continue;

                const buyerName = String(item.buyerName || '').trim();
                const productName = String(item.productName || '').trim();
                const containerName = String(item.container || '').trim();
                const groupKey = `${normSpace(rawBatch)}|||${normSpace(buyerName)}|||${normSpace(productName)}`;

                if (!groupMap.has(groupKey)) {
                    groupMap.set(groupKey, {
                        key: groupKey,
                        buyerName,
                        productName,
                        batch: rawBatch,
                        pouchFilled: 0,
                        pouchPacked: 0,
                        pouchLeaked: 0,
                        xRay: 0,
                        containers: new Set(),
                        dispatchItems: [],
                        dates: new Set(),
                        firstDate: dateKey,
                        latestDate: dateKey
                    });
                }

                const grp = groupMap.get(groupKey);
                if (containerName) grp.containers.add(containerName);
                if (dateKey) {
                    grp.dates.add(dateKey);
                    if (!grp.firstDate || dateKey < grp.firstDate) grp.firstDate = dateKey;
                    if (!grp.latestDate || dateKey > grp.latestDate) grp.latestDate = dateKey;
                }

                if (section === 'Filling') {
                    grp.pouchFilled += Number(item.pouchQuantity) || 0;
                } else if (section === 'Dispatch') {
                    const packedVal = Number(item.pouchPacked) || 0;
                    grp.pouchPacked += packedVal;
                    grp.pouchLeaked += Number(item.leaked) || 0;
                    grp.xRay += Number(item.foreignMatter) || 0;
                    grp.dispatchItems.push({
                        container: containerName,
                        pouchPacked: packedVal
                    });
                }
            }
        }

        const rows = [];
        for (const grp of groupMap.values()) {
            const matchedDispatchedContainers = new Set();
            let pouchDispatched = 0;

            const groupContainerList = Array.from(grp.containers);
            groupContainerList.forEach((c) => {
                const cKey = normSpace(c);
                if (dispatchedContainerMap.has(cKey)) {
                    matchedDispatchedContainers.add(dispatchedContainerMap.get(cKey).name);
                }
            });

            // Only show batch codes whose container has been marked as dispatched
            if (matchedDispatchedContainers.size === 0) {
                continue;
            }

            const fallbackDispatchedContainer = groupContainerList.find((c) =>
                dispatchedContainerMap.has(normSpace(c))
            );

            for (const dItem of grp.dispatchItems) {
                if (dItem.container) {
                    const cKey = normSpace(dItem.container);
                    if (dispatchedContainerMap.has(cKey)) {
                        pouchDispatched += dItem.pouchPacked;
                    }
                } else if (fallbackDispatchedContainer) {
                    pouchDispatched += dItem.pouchPacked;
                }
            }

            // Pouch Leaked column = Leaked + X-Ray
            const pouchLeakedTotal = grp.pouchLeaked + grp.xRay;
            // Remaining Stock = Pouch Filled - (Pouch Dispatched + Pouch Leaked + X-Ray)
            const remainingStock = grp.pouchFilled - (pouchDispatched + pouchLeakedTotal);

            rows.push({
                key: grp.key,
                buyerName: grp.buyerName,
                productName: grp.productName,
                batch: grp.batch,
                pouchFilled: grp.pouchFilled,
                pouchPacked: grp.pouchPacked,
                pouchDispatched,
                pouchLeaked: grp.pouchLeaked,
                xRay: grp.xRay,
                pouchLeakedTotal,
                dueStock: remainingStock,
                remainingStock,
                containers: groupContainerList,
                dispatchedContainers: Array.from(matchedDispatchedContainers),
                firstDate: grp.firstDate,
                latestDate: grp.latestDate,
                dates: Array.from(grp.dates).sort()
            });
        }

        rows.sort((a, b) => {
            if (a.latestDate !== b.latestDate) return (b.latestDate || '').localeCompare(a.latestDate || '');
            const bComp = (a.buyerName || '').localeCompare(b.buyerName || '');
            if (bComp !== 0) return bComp;
            const pComp = (a.productName || '').localeCompare(b.productName || '');
            if (pComp !== 0) return pComp;
            return (a.batch || '').localeCompare(b.batch || '');
        });

        res.status(200).json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error('getFGStock error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to compute FG stock'
        });
    }
};

exports.getRecentFillingBatches = async (req, res) => {
    try {
        const activeYear = await getActiveYear(req);
        const daysParam = Number(req.query.days);
        const lookbackDays = Number.isInteger(daysParam) && daysParam >= 1 && daysParam <= 30 ? daysParam : 5;

        const { year, month, day } = parseCalendarDate(req.query.date, null, activeYear);
        const refEnd = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
        // Inclusive window of `lookbackDays` calendar days including the selected date (e.g., days=5 => today + past 4 days)
        const refStart = new Date(Date.UTC(year, month - 1, day - (lookbackDays - 1), 0, 0, 0, 0));

        const fillingDocs = await Data.find(
            {
                sectionMain: /^filling$/i,
                createdAt: { $gte: refStart, $lte: refEnd }
            },
            'createdAt dayTime dataList'
        )
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        const seen = new Set();
        const suggestions = [];

        for (const doc of fillingDocs) {
            const dateStr = doc.createdAt ? new Date(doc.createdAt).toISOString().slice(0, 10) : '';
            const shift = String(doc.dayTime || 'Day').trim().toLowerCase() === 'night' ? 'Night' : 'Day';
            const list = Array.isArray(doc.dataList) ? doc.dataList : [];

            for (let i = list.length - 1; i >= 0; i--) {
                const it = list[i];
                const batch = String(it?.batch || '').trim();
                if (!batch) continue;
                const productName = String(it.productName || '').trim();
                const key = `${batch.toUpperCase()}||${productName.toLowerCase()}`;
                if (seen.has(key)) continue;
                seen.add(key);

                suggestions.push({
                    batch,
                    container: String(it.container || '').trim(),
                    buyerName: String(it.buyerName || '').trim(),
                    productName,
                    packSize:
                        it.packSize !== undefined && it.packSize !== null && it.packSize !== ''
                            ? Number(it.packSize)
                            : '',
                    pouchQuantity: Number(it.pouchQuantity) || 0,
                    date: dateStr,
                    shift
                });
            }
        }

        return res.status(200).json({
            success: true,
            count: suggestions.length,
            data: suggestions
        });
    } catch (error) {
        console.error('getRecentFillingBatches error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to fetch recent filling batches'
        });
    }
};

const VERIFY_SECTIONS = ['Filling', 'Kitchen'];
const VERIFY_SHIFTS = ['Day', 'Night'];
const VALID_VERIFY_STATUSES = new Set(['unverified', 'verified', 'missing', 'holiday']);

function normalizeVerifySection(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'filling') return 'Filling';
    if (s === 'kitchen') return 'Kitchen';
    return null;
}

function normalizeVerifyShift(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'night') return 'Night';
    if (s === 'day') return 'Day';
    return null;
}

function getTodayIstKey() {
    const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    return nowIst.toISOString().slice(0, 10);
}

function getPackSizeKg(val) {
    const n = Number(val) || 0;
    if (n <= 0) return 0.25;
    if (n > 5) return n / 1000;
    return n;
}

function buildDayPreviewRows(docsForDay = []) {
    const map = new Map();

    const getRow = (shift, buyerName, productName) => {
        const bClean = String(buyerName || '').trim();
        const pClean = String(productName || '').trim();
        const key = `${shift}|||${bClean.toLowerCase()}|||${pClean.toLowerCase()}`;
        if (!map.has(key)) {
            map.set(key, {
                shift,
                buyerName: bClean,
                productName: pClean,
                pouchesFilled: 0,
                filledPouchWeightKg: 0,
                yieldKg: 0,
                wastageKg: 0,
                wastageP: 0
            });
        }
        return map.get(key);
    };

    for (const doc of docsForDay) {
        const sec = normalizeVerifySection(doc.sectionMain);
        if (sec !== 'Kitchen' && sec !== 'Filling') continue;
        const shift = normalizeVerifyShift(doc.dayTime) || 'Day';
        const list = Array.isArray(doc.dataList) ? doc.dataList : [];
        for (const item of list) {
            if (!item) continue;
            const row = getRow(shift, item.buyerName, item.productName);
            if (sec === 'Kitchen') {
                row.yieldKg += (Number(item.yield) || 0) * (Number(item.batchQuantity) || 0);
            } else if (sec === 'Filling') {
                const pouches = Number(item.pouchQuantity) || 0;
                const packSize = getPackSizeKg(item.packSize);
                row.pouchesFilled += pouches;
                row.wastageP += Number(item.empty) || 0;
                row.wastageKg += Number(item.filled) || 0;
                row.filledPouchWeightKg += pouches * (packSize + 0.005);
            }
        }
    }

    return Array.from(map.values())
        .map((r) => {
            const productionQty = Number(r.filledPouchWeightKg) + Number(r.wastageKg);
            const variance = Number(r.yieldKg) - productionQty;
            return {
                shift: r.shift,
                buyerName: r.buyerName,
                productName: r.productName,
                pouchesFilled: Math.round(r.pouchesFilled),
                productionQty: Number(productionQty.toFixed(2)),
                yieldKg: Number(r.yieldKg.toFixed(2)),
                wastageKg: Number(r.wastageKg.toFixed(2)),
                wastageP: Math.round(r.wastageP),
                variance: Number(variance.toFixed(2))
            };
        })
        .sort((a, b) => {
            const shiftRank = (s) => (s === 'Day' ? 0 : 1);
            if (shiftRank(a.shift) !== shiftRank(b.shift)) {
                return shiftRank(a.shift) - shiftRank(b.shift);
            }
            const bCmp = a.buyerName.localeCompare(b.buyerName);
            if (bCmp !== 0) return bCmp;
            return a.productName.localeCompare(b.productName);
        });
}

function buildDayVerificationPayload({ dateKey, year, month, day, todayKey, savedDoc, dataCountsForDay, previewRows = [] }) {
    const isFuture = dateKey > todayKey;
    const status = {};
    const hasData = {};
    const rowCounts = {};
    const bothVerified = {};

    for (const sec of VERIFY_SECTIONS) {
        status[sec] = {};
        hasData[sec] = {};
        rowCounts[sec] = {};

        for (const shift of VERIFY_SHIFTS) {
            const count = Number(dataCountsForDay?.[sec]?.[shift]) || 0;
            const exists = count > 0;
            rowCounts[sec][shift] = count;
            hasData[sec][shift] = exists;

            const saved = savedDoc?.[sec]?.[shift] || null;
            if (saved && VALID_VERIFY_STATUSES.has(saved)) {
                status[sec][shift] = saved;
            } else if (exists) {
                status[sec][shift] = 'unverified';
            } else if (isFuture) {
                status[sec][shift] = 'empty';
            } else {
                status[sec][shift] = 'missing';
            }
        }

        bothVerified[sec] = status[sec].Day === 'verified' && status[sec].Night === 'verified';
    }

    return {
        dateKey,
        year,
        month,
        day,
        isFuture,
        status,
        hasData,
        rowCounts,
        bothVerified,
        previewRows,
        remarks: savedDoc?.remarks || ''
    };
}

exports.getMonthlyVerification = async (req, res) => {
    try {
        const activeYear = await getActiveYear(req);
        const year = Number(req.params.year) || activeYear;
        const month = Number(req.params.month);

        if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
            return res.status(400).json({
                success: false,
                message: 'Valid year and month (1-12) are required'
            });
        }

        const daysInMonth = getDaysInMonth(year, month);
        const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
        const endDate = new Date(Date.UTC(year, month - 1, daysInMonth, 23, 59, 59, 999));

        const [dataDocs, savedDocs] = await Promise.all([
            Data.find(
                { createdAt: { $gte: startDate, $lte: endDate } },
                'createdAt sectionMain dayTime dataList'
            ).lean(),
            DataVerification.find({ year, month }).lean()
        ]);

        const dataCountsByDay = {};
        const docsByDay = {};
        for (const doc of dataDocs) {
            if (!doc?.createdAt) continue;
            const sec = normalizeVerifySection(doc.sectionMain);
            const shift = normalizeVerifyShift(doc.dayTime) || 'Day';
            if (!sec) continue;
            const listLen = Array.isArray(doc.dataList) ? doc.dataList.length : 0;
            if (listLen <= 0) continue;

            const dKey = new Date(doc.createdAt).toISOString().slice(0, 10);
            if (!dataCountsByDay[dKey]) dataCountsByDay[dKey] = {};
            if (!dataCountsByDay[dKey][sec]) dataCountsByDay[dKey][sec] = {};
            dataCountsByDay[dKey][sec][shift] = Math.max(dataCountsByDay[dKey][sec][shift] || 0, listLen);
            if (!docsByDay[dKey]) docsByDay[dKey] = [];
            docsByDay[dKey].push(doc);
        }

        const savedByKey = {};
        for (const sd of savedDocs) {
            if (sd?.dateKey) savedByKey[sd.dateKey] = sd;
        }

        const todayKey = getTodayIstKey();
        const days = [];
        for (let day = 1; day <= daysInMonth; day++) {
            const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            days.push(
                buildDayVerificationPayload({
                    dateKey,
                    year,
                    month,
                    day,
                    todayKey,
                    savedDoc: savedByKey[dateKey] || null,
                    dataCountsForDay: dataCountsByDay[dateKey] || null,
                    previewRows: buildDayPreviewRows(docsByDay[dateKey] || [])
                })
            );
        }

        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        return res.status(200).json({
            success: true,
            year,
            month,
            daysInMonth,
            todayKey,
            data: days
        });
    } catch (error) {
        console.error('getMonthlyVerification error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to load verification data'
        });
    }
};

exports.updateDataVerification = async (req, res) => {
    try {
        const dateKey = String(req.params.dateKey || '').trim();
        const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) {
            return res.status(400).json({
                success: false,
                message: 'dateKey must be in YYYY-MM-DD format'
            });
        }

        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const { section, shift, status, remarks, markDayHoliday, markShiftHoliday } = req.body || {};

        const updateSet = {
            year,
            month,
            day,
            updatedBy: req.user?.username || req.user?.email || ''
        };

        if (markShiftHoliday && typeof markShiftHoliday === 'object') {
            const normShift = normalizeVerifyShift(markShiftHoliday.shift);
            if (!normShift) {
                return res.status(400).json({
                    success: false,
                    message: 'Valid shift (Day/Night) is required for markShiftHoliday'
                });
            }
            const isHol = Boolean(markShiftHoliday.value);
            for (const sec of VERIFY_SECTIONS) {
                updateSet[`${sec}.${normShift}`] = isHol ? 'holiday' : null;
            }
        } else if (typeof markDayHoliday === 'boolean') {
            for (const sec of VERIFY_SECTIONS) {
                for (const sh of VERIFY_SHIFTS) {
                    updateSet[`${sec}.${sh}`] = markDayHoliday ? 'holiday' : null;
                }
            }
        } else if (section !== undefined || shift !== undefined || status !== undefined) {
            const normSec = normalizeVerifySection(section);
            const normShift = normalizeVerifyShift(shift);
            if (!normSec || !normShift) {
                return res.status(400).json({
                    success: false,
                    message: 'Valid section (Filling/Kitchen) and shift (Day/Night) are required'
                });
            }
            if (status !== null && status !== '' && !VALID_VERIFY_STATUSES.has(status)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid status value'
                });
            }
            updateSet[`${normSec}.${normShift}`] = status === '' ? null : status;
        }

        if (remarks !== undefined) {
            updateSet.remarks = String(remarks || '').trim();
        }

        const savedDoc = await DataVerification.findOneAndUpdate(
            { dateKey },
            {
                $set: updateSet,
                $setOnInsert: { dateKey }
            },
            { upsert: true, new: true, setDefaultsOnInsert: false }
        ).lean();

        const dayStart = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
        const dayEnd = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
        const dayDocs = await Data.find(
            { createdAt: { $gte: dayStart, $lte: dayEnd } },
            'sectionMain dayTime dataList'
        ).lean();

        const dataCountsForDay = {};
        for (const doc of dayDocs) {
            const sec = normalizeVerifySection(doc.sectionMain);
            const sh = normalizeVerifyShift(doc.dayTime) || 'Day';
            if (!sec) continue;
            const listLen = Array.isArray(doc.dataList) ? doc.dataList.length : 0;
            if (listLen <= 0) continue;
            if (!dataCountsForDay[sec]) dataCountsForDay[sec] = {};
            dataCountsForDay[sec][sh] = Math.max(dataCountsForDay[sec][sh] || 0, listLen);
        }

        const payload = buildDayVerificationPayload({
            dateKey,
            year,
            month,
            day,
            todayKey: getTodayIstKey(),
            savedDoc,
            dataCountsForDay,
            previewRows: buildDayPreviewRows(dayDocs)
        });

        return res.status(200).json({
            success: true,
            data: payload
        });
    } catch (error) {
        console.error('updateDataVerification error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to update verification status'
        });
    }
};
     
        
