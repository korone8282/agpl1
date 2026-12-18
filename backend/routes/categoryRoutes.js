const express = require('express');
const router = express.Router();
const {authorization,authorizeRoles} = require('../middlewares/authorization');
const {createCategory ,updateCategory,deleteCategory,categoryList,readCategory} = require('../controllers/category');

router.route("/").post(authorization,authorizeRoles('Admin','Manager'),createCategory);
router.post("/:categoryId",authorization,authorizeRoles('Admin','Manager'),updateCategory);
router.delete("/:categoryId",authorization,authorizeRoles('Admin','Manager'),deleteCategory);
router.get("/categories",categoryList);
router.get("/:id",authorization,readCategory);

module.exports = router;