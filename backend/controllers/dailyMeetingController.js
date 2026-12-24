const DailyMeeting = require('../models/dailyMeetingModel');

const STEP_KEYS = DailyMeeting.STEP_KEYS;
const VALID_STEP_STATUSES = new Set(['pending', 'done', 'skipped']);

function getTodayIstInfo() {
    const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    return {
        dateKey: nowIst.toISOString().slice(0, 10),
        hourIst: nowIst.getUTCHours(),
        minuteIst: nowIst.getUTCMinutes()
    };
}

function normalizeSteps(rawSteps = []) {
    const byKey = new Map();
    if (Array.isArray(rawSteps)) {
        for (const s of rawSteps) {
            if (s && s.key && STEP_KEYS.includes(s.key)) {
                byKey.set(s.key, {
                    key: s.key,
                    status: VALID_STEP_STATUSES.has(s.status) ? s.status : 'pending',
                    hidden: Boolean(s.hidden),
                    updatedAt: s.updatedAt || null
                });
            }
        }
    }
    return STEP_KEYS.map((key) => {
        if (byKey.has(key)) return byKey.get(key);
        return { key, status: 'pending', hidden: false, updatedAt: null };
    });
}

function formatMeetingPayload(doc, fallbackDateKey) {
    if (!doc) {
        return {
            exists: false,
            dateKey: fallbackDateKey,
            steps: normalizeSteps([]),
            notes: '',
            status: 'in_progress',
            startedAt: null,
            completedAt: null,
            updatedBy: ''
        };
    }
    return {
        exists: true,
        _id: doc._id,
        dateKey: doc.dateKey,
        steps: normalizeSteps(doc.steps),
        notes: doc.notes || '',
        status: doc.status || 'in_progress',
        startedAt: doc.startedAt || null,
        completedAt: doc.completedAt || null,
        updatedBy: doc.updatedBy || '',
        updatedAt: doc.updatedAt || null
    };
}

exports.getTodayDailyMeeting = async (req, res) => {
    try {
        const { dateKey, hourIst, minuteIst } = getTodayIstInfo();
        const doc = await DailyMeeting.findOne({ dateKey }).lean();

        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        return res.status(200).json({
            success: true,
            todayKey: dateKey,
            istTime: { hour: hourIst, minute: minuteIst },
            data: formatMeetingPayload(doc, dateKey)
        });
    } catch (error) {
        console.error('getTodayDailyMeeting error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to load daily meeting'
        });
    }
};

exports.updateDailyMeeting = async (req, res) => {
    try {
        const dateKey = String(req.params.dateKey || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
            return res.status(400).json({
                success: false,
                message: 'dateKey must be in YYYY-MM-DD format'
            });
        }

        const { stepKey, stepStatus, hiddenSteps, steps: fullSteps, notes, status, startMeeting } = req.body || {};
        const actor = req.user?.fname || req.user?.username || req.user?.email || '';

        let doc = await DailyMeeting.findOne({ dateKey });
        if (!doc) {
            doc = new DailyMeeting({
                dateKey,
                steps: normalizeSteps([]),
                notes: '',
                status: 'in_progress',
                startedAt: new Date(),
                updatedBy: actor
            });
        }

        const currentSteps = normalizeSteps(doc.steps);

        if (startMeeting && !doc.startedAt) {
            doc.startedAt = new Date();
        }

        if (Array.isArray(fullSteps)) {
            doc.steps = normalizeSteps(fullSteps);
        } else {
            let nextSteps = currentSteps;

            if (stepKey && STEP_KEYS.includes(stepKey) && VALID_STEP_STATUSES.has(stepStatus)) {
                nextSteps = nextSteps.map((s) =>
                    s.key === stepKey ? { ...s, status: stepStatus, updatedAt: new Date() } : s
                );
            }

            if (Array.isArray(hiddenSteps)) {
                const hiddenSet = new Set(hiddenSteps.filter((k) => STEP_KEYS.includes(k)));
                nextSteps = nextSteps.map((s) => ({
                    ...s,
                    hidden: hiddenSet.has(s.key)
                }));
            }

            doc.steps = nextSteps;
        }

        if (notes !== undefined) {
            doc.notes = String(notes || '').trim();
        }

        if (status === 'completed') {
            doc.status = 'completed';
            doc.completedAt = new Date();
        } else if (status === 'in_progress') {
            doc.status = 'in_progress';
            doc.completedAt = null;
        }

        if (!doc.startedAt) {
            doc.startedAt = new Date();
        }
        doc.updatedBy = actor;

        await doc.save();

        return res.status(200).json({
            success: true,
            data: formatMeetingPayload(doc.toObject(), dateKey)
        });
    } catch (error) {
        console.error('updateDailyMeeting error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to update daily meeting'
        });
    }
};

exports.getDailyMeetingHistory = async (req, res) => {
    try {
        const dateParam = String(req.query.date || '').trim();
        const query = {};

        if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
            query.dateKey = dateParam;
        } else {
            const daysParam = Number(req.query.days);
            const lookbackDays =
                Number.isInteger(daysParam) && daysParam >= 1 && daysParam <= 90 ? daysParam : 5;
            const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
            const endKey = nowIst.toISOString().slice(0, 10);
            const startIst = new Date(nowIst.getTime() - (lookbackDays - 1) * 24 * 60 * 60 * 1000);
            const startKey = startIst.toISOString().slice(0, 10);
            query.dateKey = { $gte: startKey, $lte: endKey };
        }

        const docs = await DailyMeeting.find(query)
            .sort({ dateKey: -1 })
            .limit(90)
            .lean();

        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        return res.status(200).json({
            success: true,
            count: docs.length,
            data: docs.map((d) => formatMeetingPayload(d, d.dateKey))
        });
    } catch (error) {
        console.error('getDailyMeetingHistory error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to fetch meeting history'
        });
    }
};
