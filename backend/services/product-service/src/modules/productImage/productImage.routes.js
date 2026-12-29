import express from "express";
import productImageController from "./productImage.controller.js";
import { superAdminOnly } from "../../middleware/auth.js";
import validate from "../../middleware/validate.js";
import uploadImage from "../../middleware/upload.js";
import { IMAGE_DIR } from "../../utils/imageStorage.js";

const router = express.Router();

/* ---- uploaded files (product images, brand logos) ---- */
// Public, through the gateway's /product-image route. Names are random and never reused, so a year's immutable cache
// is safe. serve-static refuses paths outside IMAGE_DIR; an unknown name falls through to the 404 handler.
// cross-origin: helmet's default same-origin CORP would stop the shop (another origin) from showing them.
router.use("/files", express.static(IMAGE_DIR, {
    index: false,
    maxAge: "1y",
    immutable: true,
    setHeaders: (res) => res.set("Cross-Origin-Resource-Policy", "cross-origin"),
}));

// A refusal (no token, wrong role) is decided before the file is read. Replying right away closes the gateway's
// connection while it is still sending, so the caller gets a broken pipe instead of the 401 / 403: read the rest first.
const readBodyFirst = (req, res, next) => {
    const reply = res.json.bind(res);
    res.json = (body) => {
        if (req.complete) return reply(body);
        req.once("end", () => reply(body)).resume();
        return res;
    };
    next();
};

// Upload one image (JPEG/PNG/WebP, 5 MB); returns { url } to put in image_url or a brand's logo_url.
router.post("/upload", readBodyFirst, superAdminOnly, uploadImage, productImageController.uploadImage);

/* ---- GET ---- */
// Get all images for a product
router.get("/product/:productId", productImageController.getImagesByProductId);

// Get all images for a variant
router.get("/variant/:variantId", productImageController.getImagesByVariantId);

// Get a single image by ID
router.get("/:id", productImageController.getImageById);

/* ---- POST ---- */
// Add a new image to a product
router.post("/", superAdminOnly, validate("addProductImageSchema"), productImageController.addImage);

/* ---- PATCH ---- */
// Set an image as primary
router.patch("/:id/set-primary", superAdminOnly, productImageController.setPrimaryImage);

/* ---- PUT ---- */
// Update image metadata
router.put("/:id", superAdminOnly, validate("updateProductImageSchema"), productImageController.updateImage);

/* ---- DELETE ---- */
// Delete an image
router.delete("/:id", superAdminOnly, validate("deleteProductImageSchema"), productImageController.deleteImage);

export default router;
