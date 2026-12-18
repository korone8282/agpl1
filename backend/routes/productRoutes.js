const express = require('express');
const router = express.Router();
const {authorization,authorizeRoles} = require('../middlewares/authorization');
const { createProduct ,
        updateProduct,
        deleteProduct,
        productList,
        readProduct, 
        updateDispProduct,
        updatePouches,
        updaterOne,
        getPouchSummary,
        updatePouchConfig,
        updateUniversalPouch } = require('../controllers/product');

router.get("/pouch-summary", getPouchSummary);
router.put("/pouch-config/:id", authorization, authorizeRoles('Admin', 'Manager', 'Store'), updatePouchConfig);
router.put("/universal-pouch", authorization, authorizeRoles('Admin', 'Manager', 'Store'), updateUniversalPouch);
router.get("/dispUpdater",updaterOne)
router.route("/:buyer").post(authorization,authorizeRoles('Admin', 'Manager'),createProduct);
router.delete("/:productId",authorization,authorizeRoles('Admin', 'Manager'),deleteProduct);
router.get("/products",productList);
router.get("/:id",readProduct);
router.post("/update/:productId",authorization,authorizeRoles('Admin', 'Manager'),updateProduct);
router.put("/update/:id",updateDispProduct)
router.put("/updatePouch/:id",updatePouches)

module.exports = router;