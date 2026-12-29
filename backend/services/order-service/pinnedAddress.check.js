// Run: docker compose exec -T order-service node pinnedAddress.check.js
// An order to an address with no map pin is refused (422) before any store is picked: a pincode alone gives the
// lowest-id store, not the nearest one the customer browsed (Task 236). fetch is stubbed; nothing is written.
import assert from "node:assert/strict";
import OrderService from "./src/modules/order/order.service.js";

const address = { id: 7, postal_code: "135001", latitude: null, longitude: null };
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const json = (data) => ({ ok: true, json: async () => ({ success: true, data }) });
  if (String(url).includes("/cart/")) return json({ items: [{ variant_id: 1, quantity: 1 }] });
  if (String(url).includes("/user-addresses/")) return json(address);
  if (String(url).includes("/serviceability")) return json({ serviceable: false });
  throw new Error(`unexpected fetch ${url}`);
};
const order = () => OrderService.createOrder({ user_id: 5, role: "CUSTOMER" }, { cart_id: 1, address_id: 7 }, "Bearer x");

try {
  await assert.rejects(order(), { statusCode: 422, message: /Pin this address/ }, "no pin: refused");
  assert.ok(!asked.some((url) => url.includes("/serviceability")), "no pin: no store lookup");

  Object.assign(address, { latitude: "30.70464900", longitude: "76.66898650" });
  await assert.rejects(order(), { statusCode: 422, message: /don't deliver/ }, "pinned: goes on to the store lookup");
  assert.ok(asked.some((url) => url.includes("lat=30.704649")), "pinned: the lookup uses the pin");

  console.log("pinnedAddress.check: all assertions passed");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
