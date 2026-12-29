import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import { readBodyFirst } from "./src/middleware/upload.js";
import ResponseUtil from "./src/utils/response.js";
import deliveryRoutes from "./src/modules/delivery/delivery.routes.js";
import deliveryPartnerRoutes from "./src/modules/deliveryPartner/deliveryPartner.routes.js";
import partnerApplicationRoutes from "./src/modules/partnerApplication/partnerApplication.routes.js";
import partnerMeRoutes from "./src/modules/partnerMe/partnerMe.routes.js";
import deliveryZoneRoutes from "./src/modules/deliveryZone/deliveryZone.routes.js";
import deliveryPartnerZoneRoutes from "./src/modules/deliveryPartnerZone/deliveryPartnerZone.routes.js";
import handleOrderRoutes from "./src/modules/handleOrder/handleOrder.routes.js";
import deliverySlotRoutes from "./src/modules/deliverySlot/deliverySlot.routes.js";
import logger from "./src/utils/Logger.js";

dotenv.config();

const app = express();

/* ================= SECURITY MIDDLEWARE ================= */
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(","),
  credentials: true
}));
app.use(cookieParser());

/* ================= RATE LIMIT ================= */
const limiter = rateLimit({
  windowMs: 60 * 1000, 
  max: 500,
  message: "Too many requests from this IP, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "development" 
});
app.use(readBodyFirst); // above the limiter: a 429 is a refusal too
app.use(limiter);

/* ================= BODY PARSER ================= */
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

/* ================= REQUEST LOGGING ================= */
// The signed file URL carries its token in the path; never write it to a log.
const loggable = (url) => url.replace(/(\/files\/)[^/?]+/, "$1[token]");

app.use((req, res, next) => {
  logger.info(`${req.method} ${loggable(req.path)}`);
  next();
});

/* ================= HEALTH CHECK ================= */
app.get("/", (req, res) => {
  res.json({
    message: "Veggie E-commerce Delivery Service",
    version: "1.0.0",
    status: "running"
  });
});

/* ================= ROUTES ================= */
app.use("/deliveries", deliveryRoutes);
// Before /delivery-partners, so "applications" is never read as that router's /:id.
app.use("/delivery-partners/applications", partnerApplicationRoutes);
app.use("/delivery-partners/me", partnerMeRoutes);
app.use("/delivery-partners", deliveryPartnerRoutes);
app.use("/delivery-zones", deliveryZoneRoutes);
app.use("/delivery-partner-zones", deliveryPartnerZoneRoutes);
app.use("/handle-orders", handleOrderRoutes);
app.use("/delivery-slots", deliverySlotRoutes);

/* ================= 404 HANDLER ================= */
app.use((req, res) => {
  ResponseUtil.notFound(res, `Route ${req.originalUrl} not found`);
});

/* ================= GLOBAL ERROR HANDLER ================= */
app.use((error, req, res, next) => {
  logger.error(`${error.statusCode || 500} | ${error.message} | ${req.method} ${loggable(req.originalUrl)}`);

  if (error.name === "SequelizeValidationError") {
    const errors = error.errors.map((err) => ({
      field: err.path,
      message: err.message
    }));

    return ResponseUtil.validationError(res, errors);
  }

  if (error.name === "SequelizeUniqueConstraintError") {
    return ResponseUtil.error(res, "Resource already exists", 409);
  }

  if (error.isOperational || error.statusCode) {
    return ResponseUtil.error(res, error.message, error.statusCode || 500, error.errors ?? null);
  }

  ResponseUtil.error(
    res,
    process.env.NODE_ENV === "development" ? error.message : "Internal server error"
  );
});

export default app;
