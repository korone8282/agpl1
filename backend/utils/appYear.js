const AppSetting = require('../models/appSettingModel');

const DEFAULT_YEAR = 2026;
let cachedYear = null;

function isValidYear(val) {
    const n = Number(val);
    return Number.isInteger(n) && n >= 2000 && n <= 2100;
}

async function getActiveYear(req = null) {
    if (req && req.query && isValidYear(req.query.year)) {
        return Number(req.query.year);
    }
    if (cachedYear !== null) {
        return cachedYear;
    }
    try {
        const setting = await AppSetting.findOne({ key: 'activeYear' }).lean();
        if (setting && isValidYear(setting.value)) {
            cachedYear = Number(setting.value);
            return cachedYear;
        }
    } catch (err) {
        console.error('Failed to read activeYear from DB:', err.message || err);
    }
    cachedYear = DEFAULT_YEAR;
    return cachedYear;
}

async function setActiveYear(newYear) {
    const parsed = Number(newYear);
    if (!isValidYear(parsed)) {
        throw new Error('Year must be a valid 4-digit integer between 2000 and 2100');
    }
    await AppSetting.findOneAndUpdate(
        { key: 'activeYear' },
        { key: 'activeYear', value: parsed },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    cachedYear = parsed;
    return parsed;
}

function getDaysInMonth(year, month1Based) {
    const y = Number(year) || DEFAULT_YEAR;
    const m = Number(month1Based) || 1;
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

module.exports = {
    DEFAULT_YEAR,
    getActiveYear,
    setActiveYear,
    getDaysInMonth,
    isValidYear
};
