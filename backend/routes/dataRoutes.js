const express = require('express');
const router = express.Router();
const {authorization, authAdmin} = require('../middlewares/authorization');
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
        getPouchMatch } = require('../controllers/dailyData');

router.get("/app-year", getAppYear);
router.put("/app-year", authorization, authAdmin, updateAppYear);
router.post("/pouch-match", getPouchMatch);
router.post("/:string/:dayTime",createData);
router.get("/List/:month",readMonthlyData); 
router.route("/:date/:month").get(readData);
router.route("/:id").delete(authorization,authAdmin,deleteData);
router.put("/List",readBuyerData);
router.put("/DvN",readDvN); 
router.put("/KvF",readKvF); 
router.put("/Product",ProductData); 
router.get("/Left",readLeft); 



module.exports = router;