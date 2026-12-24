const express = require('express');
const router = express.Router();
const {authorization, authAdmin, authorizeRoles} = require('../middlewares/authorization');
const {
    deduplicateDailyData,
    startDailyDataDedupeScheduler,
    catchUpDailyDedupeMiddleware
} = require('../utils/dailyDataDedupeJob');
const { createData,
        deleteData,
        readData, 
        readBuyerData,
        readMonthlyData,
        readDvN,
        readKvF,
        ProductData,
        readLeft,
        getAppYear,
        updateAppYear,
        getPouchMatch,
        getPouchMatchBatchSuggestions,
        getFGStock,
        getRecentFillingBatches,
        getMonthlyVerification,
        updateDataVerification } = require('../controllers/dailyData');
const {
        getTodayDailyMeeting,
        updateDailyMeeting,
        getDailyMeetingHistory } = require('../controllers/dailyMeetingController');

startDailyDataDedupeScheduler();

router.use(catchUpDailyDedupeMiddleware);
router.post("/deduplicate", authorization, authAdmin, async (req, res) => {
    const result = await deduplicateDailyData('MANUAL_ADMIN');
    return res.status(200).json(result);
});
router.get("/app-year", getAppYear);
router.put("/app-year", authorization, authorizeRoles('Admin', 'Manager'), updateAppYear);
router.get("/fg-stock", getFGStock);
router.get("/recent-filling-batches", getRecentFillingBatches);
router.get("/verification/:year/:month", getMonthlyVerification);
router.put("/verification/:dateKey", authorization, authorizeRoles('Admin', 'Manager', 'Executive'), updateDataVerification);
router.get("/daily-meeting/today", authorization, authorizeRoles('Admin', 'Manager'), getTodayDailyMeeting);
router.get("/daily-meeting/history", authorization, authorizeRoles('Admin', 'Manager'), getDailyMeetingHistory);
router.put("/daily-meeting/:dateKey", authorization, authorizeRoles('Admin', 'Manager'), updateDailyMeeting);
router.get("/pouch-match/suggestions", getPouchMatchBatchSuggestions);
router.post("/pouch-match", getPouchMatch);
router.post("/:string/:dayTime",createData);
router.get("/List/:month",readMonthlyData); 
router.route("/:date/:month").get(readData);
router.route("/:id").delete(authorization,authorizeRoles('Admin', 'Manager', 'Executive'),deleteData);
router.put("/List",readBuyerData);
router.put("/DvN",readDvN); 
router.put("/KvF",readKvF); 
router.put("/Product",ProductData); 
router.get("/Left",readLeft); 



module.exports = router;