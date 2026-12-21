import { env } from "../config/env.js";
import logger from "./Logger.js";

// The admin's saved settings, from config-service: order rules (Settings → Order rules; only paymentWindow is used
// here so far) and the business name + GSTIN for the order summary. If config-service can't be reached, the last
// known value (or the default) stays in force.
const DEFAULTS = {
  orderRules: { paymentWindow: 15 },
  general: { businessName: "Freshly", gstin: "" }
};
const CACHE_MS = 60 * 1000; // a saved change reaches new orders within a minute

let cached = {}; // group -> { at, value }

const getGroup = async (group) => {
  const hit = cached[group];
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  let value = hit?.value ?? DEFAULTS[group];
  try {
    const response = await fetch(`${env.CONFIG_SERVICE_URL}/config/internal/${group}`, {
      headers: { "x-internal-key": env.INTERNAL_API_KEY ?? "" },
      signal: AbortSignal.timeout(2000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`status ${response.status}`);
    value = { ...DEFAULTS[group], ...body.data };
  } catch (error) {
    logger.warn(`Settings "${group}" unavailable, using the last known: ${error.message}`);
  }

  cached[group] = { at: Date.now(), value };
  return value;
};

export const getOrderRules = () => getGroup("orderRules");

// Only the two fields the order summary prints (the group also holds support contacts and app switches).
export const getSeller = async () => {
  const { businessName, gstin } = await getGroup("general");
  return { business_name: businessName, gstin: gstin || null };
};

// For tests: forget the cached copies.
export const resetOrderRules = () => { cached = {}; };
