const mongoose = require('mongoose');
const Data = require('../models/dataModel');
const AppSetting = require('../models/appSettingModel');
const { syncAllProductsPouchLedger } = require('../controllers/product');

const DEDUPE_SETTING_KEY = 'lastDailyDataDedupeDateIST';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30

let schedulerStarted = false;
let isRunning = false;
let cachedLastRunDateIST = null;

function getNowISTParts(now = new Date()) {
    const ist = new Date(now.getTime() + IST_OFFSET_MS);
    const yyyy = ist.getUTCFullYear();
    const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(ist.getUTCDate()).padStart(2, '0');
    const hours = ist.getUTCHours();
    const minutes = ist.getUTCMinutes();
    return {
        dateStr: `${yyyy}-${mm}-${dd}`,
        hours,
        minutes,
        isAtOrAfter1230: hours > 12 || (hours === 12 && minutes >= 30)
    };
}

function msUntilNext1230IST(now = new Date()) {
    // 12:30 PM IST === 07:00:00.000 UTC
    const target = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate(),
            7,
            0,
            0,
            0
        )
    );
    if (target.getTime() <= now.getTime()) {
        target.setUTCDate(target.getUTCDate() + 1);
    }
    return target.getTime() - now.getTime();
}

function normalizeSection(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'kitchen') return 'Kitchen';
    if (s === 'filling') return 'Filling';
    if (s === 'dispatch') return 'Dispatch';
    return null;
}

function normalizeShift(raw) {
    return String(raw || 'Day').trim().toLowerCase() === 'night' ? 'Night' : 'Day';
}

async function deduplicateDailyData(trigger = 'SCHEDULED_1230_IST') {
    if (isRunning) {
        return { skipped: true, reason: 'already_running' };
    }
    if (mongoose.connection.readyState !== 1) {
        return { skipped: true, reason: 'db_not_connected' };
    }

    isRunning = true;
    try {
        const docs = await Data.find({}, '_id sectionMain dayTime createdAt').lean();
        const groups = new Map();

        for (const doc of docs) {
            if (!doc.createdAt) continue;
            const sec = normalizeSection(doc.sectionMain);
            if (!sec) continue;
            const dt = new Date(doc.createdAt);
            if (isNaN(dt.getTime())) continue;
            const dateKey = dt.toISOString().slice(0, 10);
            const shift = normalizeShift(doc.dayTime);
            const groupKey = `${dateKey}|||${sec}|||${shift}`;
            if (!groups.has(groupKey)) groups.set(groupKey, []);
            groups.get(groupKey).push(doc);
        }

        const idsToDelete = [];
        const duplicateGroups = [];
        let touchedFilling = false;

        for (const [groupKey, list] of groups.entries()) {
            if (list.length <= 1) continue;

            // Sort descending by MongoDB ObjectId (newest inserted entry first)
            list.sort((a, b) => String(b._id).localeCompare(String(a._id)));
            const kept = list[0];
            const removed = list.slice(1);
            const [dateKey, section, shift] = groupKey.split('|||');

            if (section === 'Filling') touchedFilling = true;
            removed.forEach((d) => idsToDelete.push(d._id));
            duplicateGroups.push({
                date: dateKey,
                section,
                shift,
                keptId: String(kept._id),
                deletedCount: removed.length
            });
        }

        let deletedCount = 0;
        if (idsToDelete.length > 0) {
            const delRes = await Data.deleteMany({ _id: { $in: idsToDelete } });
            deletedCount = delRes.deletedCount || 0;

            if (touchedFilling) {
                try {
                    await syncAllProductsPouchLedger();
                } catch (syncErr) {
                    console.error('[DailyDedupe] Pouch ledger resync warning:', syncErr.message);
                }
            }
        }

        const { dateStr: todayIST } = getNowISTParts();
        cachedLastRunDateIST = todayIST;
        await AppSetting.findOneAndUpdate(
            { key: DEDUPE_SETTING_KEY },
            { key: DEDUPE_SETTING_KEY, value: todayIST },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        console.log(
            `[DailyDedupe][${trigger}] Checked ${docs.length} docs across ${groups.size} day+section+shift slots -> deleted ${deletedCount} duplicate(s) from ${duplicateGroups.length} group(s).`
        );

        return {
            success: true,
            trigger,
            dateIST: todayIST,
            totalScanned: docs.length,
            duplicateGroupsCount: duplicateGroups.length,
            deletedCount,
            duplicateGroups
        };
    } catch (err) {
        console.error('[DailyDedupe] Error:', err.message || err);
        return { success: false, error: err.message };
    } finally {
        isRunning = false;
    }
}

async function checkAndCatchUpIfMissedToday() {
    try {
        if (mongoose.connection.readyState !== 1) return;
        const { dateStr: todayIST, isAtOrAfter1230 } = getNowISTParts();
        if (!isAtOrAfter1230) return;
        if (cachedLastRunDateIST === todayIST) return;

        const setting = await AppSetting.findOne({ key: DEDUPE_SETTING_KEY }).lean();
        if (setting && String(setting.value) === todayIST) {
            cachedLastRunDateIST = todayIST;
            return;
        }

        await deduplicateDailyData('CATCHUP_POST_1230_IST');
    } catch (err) {
        console.error('[DailyDedupe] Catch-up check failed:', err.message || err);
    }
}

function scheduleNextRun() {
    const delayMs = msUntilNext1230IST();
    const timer = setTimeout(async () => {
        await deduplicateDailyData('SCHEDULED_1230_IST');
        scheduleNextRun();
    }, delayMs);

    if (typeof timer.unref === 'function') {
        timer.unref();
    }
}

function startDailyDataDedupeScheduler() {
    if (schedulerStarted) return;
    schedulerStarted = true;

    const nextMs = msUntilNext1230IST();
    const nextUtc = new Date(Date.now() + nextMs).toISOString();
    console.log(`[DailyDedupe] Scheduled daily at 12:30 PM IST (next run: ${nextUtc})`);

    scheduleNextRun();

    // Once DB connects on startup, check if today's 12:30 PM IST run was missed while sleeping
    const startupTimer = setTimeout(() => {
        checkAndCatchUpIfMissedToday();
    }, 5000);
    if (typeof startupTimer.unref === 'function') {
        startupTimer.unref();
    }
}

function catchUpDailyDedupeMiddleware(req, res, next) {
    const { dateStr: todayIST, isAtOrAfter1230 } = getNowISTParts();
    if (isAtOrAfter1230 && cachedLastRunDateIST !== todayIST && !isRunning) {
        checkAndCatchUpIfMissedToday();
    }
    next();
}

module.exports = {
    deduplicateDailyData,
    startDailyDataDedupeScheduler,
    catchUpDailyDedupeMiddleware
};
