require("dotenv").config();
const Data = require('../models/dataModel');
const Container = require('../models/containerModel');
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
     
        
