import express from "express";
import ProductController from "./product.controller.js";
import { superAdminOnly } from "../../middleware/auth.js";
import validate from "../../middleware/validate.js";

const router = express.Router();

// Define product-related routes
router.get("/", ProductController.getAllProducts);
router.get("/search", ProductController.searchProductsByName);
router.get("/selection", ProductController.getProductSelection);
router.get("/category",ProductController.getProductsBycategory)
router.get("/:id", ProductController.getProductById);
//check product and varient id exist or not
// router.get("/check/:productId/:varientId", ProductController.checkProductAndVarientExists);
router.post("/",superAdminOnly,validate("createProductSchema"), ProductController.createProduct);
// Products Import CSV: { rows: [...] } -> counts + the rows that failed (productImport.service.js).
router.post("/import",superAdminOnly,validate("importProductsSchema"), ProductController.importProducts);
router.put("/:id",superAdminOnly,validate("updateProductSchema"), ProductController.updateProduct);
router.delete("/:id",superAdminOnly,validate("deleteProductSchema"), ProductController.deleteProduct);



export default router;
