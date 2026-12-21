import express from "express";
import cors from "cors";
import compression from "compression";
import dotenv from "dotenv";

import registerProxies from "./src/proxy/proxy.register.js";
import requestLogger from "./src/middleware/logger.js";
import errorHandler from "./src/middleware/errorHandler.js";
import logger from "./src/utils/Logger.js";

dotenv.config();

const app = express();

app.use(cors({
    origin: process.env.ALLOWED_ORIGINS?.split(',') || "*",
    credentials: true
}));

app.use(requestLogger);
// gzip for every proxied response the browser accepts it for (JSON shrinks ~5-10x); under 1 KB is sent as is.
app.use(compression());
registerProxies(app);


/* Gateway health check */
app.get("/", (req, res) => {
  res.json({
    message: "Freshly API Gateway",
    status: "running"
  });
});

app.use(errorHandler);

app.listen(4000, () => {
  logger.info("API Gateway running on port 4000");
});