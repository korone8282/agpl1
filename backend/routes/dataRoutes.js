const express = require('express');
const router = express.Router();
const {authorization, authorizeRoles} = require('../middlewares/authorization');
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
        getFGStock } = require('../controllers/dailyData');

router.get("/app-year", getAppYear);
router.put("/app-year", authorization, authorizeRoles('Admin', 'Manager'), updateAppYear);
router.get("/fg-stock", getFGStock);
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