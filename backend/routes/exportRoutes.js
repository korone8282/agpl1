const express = require('express');
const router = express.Router();
const {createData, 
       readAll, 
       deleteExport, 
       readExport, 
       readData,
       updateContainer,
       dispatchContainer,
       getDispatchedHistory} = require('../controllers/container');

router.get("/list",readAll);
router.get("/dispatched-history", getDispatchedHistory);
router.put("/dispatch/:exportId", dispatchContainer);
router.put("/update/:exportId", updateContainer);
router.put("/read",readData);
router.route("/:name").post(createData);
router.delete("/:exportId",deleteExport);
router.get("/:exportId",readExport);

module.exports = router;