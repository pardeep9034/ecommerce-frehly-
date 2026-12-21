import express from "express";
import DeliveryZoneController from "./deliveryZone.controller.js";
import { authenticateToken, requireRole } from "../../middleware/auth.js";
import { ROLES } from "../../constants/roles.js";
import validate from "../../middleware/validate.js";

const router = express.Router();
// A zone's fee, minimum order and coverage apply to every store in it, so store managers (ADMIN) and staff
// only read them (store console Settings > Delivery fee).
const superAdminOnly = requireRole([ROLES.SUPER_ADMIN]);

router.post("/", authenticateToken, superAdminOnly, validate("createDeliveryZoneSchema"), DeliveryZoneController.createDeliveryZone);
router.get("/", validate("listDeliveryZonesQuerySchema", "query"), DeliveryZoneController.getAllDeliveryZones);
// Public like the list above; feeds the zone page's city filter. Must stay above /:id.
router.get("/cities", DeliveryZoneController.getCities);
// Public: the storefront asks this before login. Must stay above /:id.
router.get("/serviceability", validate("serviceabilityQuerySchema", "query"), DeliveryZoneController.checkServiceability);
router.get("/:id", DeliveryZoneController.getDeliveryZoneById);
router.put("/:id", authenticateToken, superAdminOnly, validate("updateDeliveryZoneSchema"), DeliveryZoneController.updateDeliveryZone);
router.delete("/:id", authenticateToken, superAdminOnly, DeliveryZoneController.deleteDeliveryZone);

export default router;
