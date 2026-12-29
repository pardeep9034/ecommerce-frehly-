// Run: docker compose exec -T order-service node cancelRefund.check.js
// Refunds before delivery: a cancelled online order gets everything back (delivery fee too), once even under two
// cancels at once; items the store didn't have are refunded at finalize, and the rest when the customer declines;
// cash on delivery sends nothing (the rider collects less); a gateway refusal still cancels, leaves a FAILED refund,
// and an admin's retry sends it; finalize's note and response say what really happened (refunded / not charged /
// refund not sent). Real router in a throwaway server; the gateway's refund, stock calls and the event
// publisher are stubbed. Makes orders named CHK-CR-n and removes them before and after. Dev only.
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import initializeModels from "./src/models/index.js";
import orderRoutes from "./src/modules/order/order.routes.js";
import orderService from "./src/modules/order/order.service.js";
import { paymentGateway } from "./src/payment/index.js";
import { publisher } from "./src/messaging/index.js";

assert.notEqual(process.env.NODE_ENV, "production", "dev only");

const db = await initializeModels();
const sql = async (query, replacements) => (await db.sequelize.query(query, { replacements }))[0];

let gatewayUp = true;
const gatewayCalls = [];
paymentGateway.refund = async ({ transactionId, amount }) => {
  await new Promise((resolve) => setTimeout(resolve, 30)); // a real round trip, so two cancels overlap
  if (!gatewayUp) throw new Error("gateway down (stub)");
  gatewayCalls.push({ transactionId, amount });
  return { refundId: `rfnd_chk_${gatewayCalls.length}`, status: "processed" };
};
paymentGateway.getRefunds = async () => []; // Retry asks first (refundSync.check.js); nothing was refunded in the dashboard
orderService.restoreInventory = async () => {}; // test orders must not put stock on real shelves
publisher.publish = async () => {};

const app = express();
app.use(express.json());
app.use("/orders", orderRoutes);
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message })); // eslint-disable-line no-unused-vars
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

const CUSTOMER = 994301;
const STORE = 1;
const token = (claims) => `Bearer ${jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: "5m" })}`;
const customer = token({ user_id: CUSTOMER, role: "CUSTOMER" });
const manager = token({ user_id: 994302, role: "ADMIN", warehouse_id: STORE });

const call = async (method, path, auth, json) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/orders${path}`, {
    method,
    headers: { authorization: auth, "content-type": "application/json" },
    body: json ? JSON.stringify(json) : undefined,
  });
  const body = await res.json();
  return { status: res.status, data: body.data, message: body.message };
};
const cancel = (id, auth = customer) => call("PATCH", `/${id}/cancel`, auth, { reason: "Changed my mind" });

// ₹100 + ₹100 of items, ₹49 delivery = ₹249
let n = 0;
const makeOrder = async ({ method = "UPI", items = ["READY", "READY"] } = {}) => {
  const order = await db.Order.create({
    order_number: `CHK-CR-${++n}`, user_id: CUSTOMER, status: "PLACED", subtotal: 200, delivery_fee: 49,
    total_amount: 249, payment_status: "SUCCESS", warehouse_id: STORE,
  });
  await db.Payment.create({
    order_id: order.id, payment_method: method, transaction_id: method === "COD" ? null : `pay_chk_cr_${order.id}`,
    amount: 249, status: "SUCCESS",
  });
  for (const [index, status] of items.entries()) {
    await db.OrderItem.create({
      order_id: order.id, product_id: 1, variant_id: index + 1, product_name: `item ${index}`, variant_name: "pack",
      quantity: 1, mrp: 100, selling_price: 100, line_total: 100, status,
    });
  }
  return order.id;
};
const orderRow = async (id) => (await sql("SELECT status, refunded_amount::float AS refunded, payment_status FROM orders WHERE id = :id", { id }))[0];
const refundRows = async (id) => sql("SELECT id, amount::float AS amount, reason, status FROM order_refunds WHERE order_id = :id ORDER BY id", { id });
const lastNote = async (id) => (await sql("SELECT remarks FROM order_status_history WHERE order_id = :id ORDER BY id DESC LIMIT 1", { id }))[0]?.remarks;
const cleanup = () => sql("DELETE FROM orders WHERE order_number LIKE 'CHK-CR-%'");
await cleanup();

try {
  // Online, cancelled by the customer: everything back, delivery fee too, recorded once.
  const a = await makeOrder();
  gatewayCalls.length = 0;
  const raced = await Promise.all([cancel(a), cancel(a)]);
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 400], "one cancel wins, the other is refused");
  assert.deepEqual(gatewayCalls, [{ transactionId: `pay_chk_cr_${a}`, amount: 249 }], "refunded once, in full");
  assert.deepEqual(await orderRow(a), { status: "CANCELLED", refunded: 249, payment_status: "REFUNDED" });
  assert.deepEqual((await refundRows(a)).map(({ amount, reason, status }) => ({ amount, reason, status })),
    [{ amount: 249, reason: "CANCELLED", status: "SENT" }]);
  const seen = (await call("GET", `/${a}`, customer)).data.refunds;
  assert.deepEqual(Object.keys(seen[0]).sort(), ["amount", "created_at", "reason_label", "status"], "customer sees amount, label, status, date");
  assert.equal(seen[0].reason_label, "Order cancelled");

  // Cash on delivery: nothing sent, nothing logged.
  const cod = await makeOrder({ method: "COD" });
  gatewayCalls.length = 0;
  assert.equal((await cancel(cod)).status, 200);
  assert.equal(gatewayCalls.length, 0, "COD: no gateway refund");
  assert.equal((await refundRows(cod)).length, 0);

  // Gateway refuses: still cancelled, refund FAILED; only an admin retries, once.
  const down = await makeOrder();
  gatewayUp = false;
  assert.equal((await cancel(down)).status, 200, "cancel goes through without the gateway");
  gatewayUp = true;
  assert.deepEqual(await orderRow(down), { status: "CANCELLED", refunded: 0, payment_status: "SUCCESS" });
  const [failed] = await refundRows(down);
  assert.equal(failed.status, "FAILED");
  assert.equal((await call("POST", `/${down}/refunds/${failed.id}/retry`, customer)).status, 403, "customer can't retry");
  const retried = await call("POST", `/${down}/refunds/${failed.id}/retry`, manager);
  assert.equal(retried.status, 200, retried.message);
  assert.equal((await refundRows(down))[0].status, "SENT");
  assert.equal((await orderRow(down)).refunded, 249);
  assert.equal((await call("POST", `/${down}/refunds/${failed.id}/retry`, manager)).status, 409, "already sent");

  // One item missing: refunded at finalize; the customer declines the rest: the remainder (with delivery) back.
  const partial = await makeOrder({ items: ["READY", "NOT_AVAILABLE"] });
  gatewayCalls.length = 0;
  const finalized = await call("POST", `/${partial}/items/finalize`, manager);
  assert.equal(finalized.status, 200, finalized.message);
  assert.deepEqual(await orderRow(partial), { status: "AWAITING_CUSTOMER_CONFIRMATION", refunded: 100, payment_status: "SUCCESS" });
  assert.deepEqual(finalized.data.refund, { status: "SENT", amount: 100 });
  assert.equal(await lastNote(partial), "1 item(s) unavailable, ₹100.00 refunded");
  const declined = await call("POST", `/${partial}/confirm-partial`, customer, { decision: "CANCEL_ORDER" });
  assert.equal(declined.status, 200, declined.message);
  assert.deepEqual(gatewayCalls.map((c) => c.amount), [100, 149], "missing item, then the rest");
  assert.deepEqual(await orderRow(partial), { status: "CANCELLED", refunded: 249, payment_status: "REFUNDED" });
  assert.deepEqual((await refundRows(partial)).map((r) => r.reason), ["ITEMS_UNAVAILABLE", "CANCELLED"]);

  // Nothing available: cancelled at finalize, delivery fee refunded too.
  const none = await makeOrder({ items: ["NOT_AVAILABLE", "NOT_AVAILABLE"] });
  gatewayCalls.length = 0;
  assert.equal((await call("POST", `/${none}/items/finalize`, manager)).status, 200);
  assert.deepEqual(gatewayCalls.map((c) => c.amount), [249]);
  assert.equal((await orderRow(none)).status, "CANCELLED");

  // COD with a missing item: nothing sent, the rider collects ₹100 less.
  const codPartial = await makeOrder({ method: "COD", items: ["READY", "NOT_AVAILABLE"] });
  gatewayCalls.length = 0;
  const codFinalized = await call("POST", `/${codPartial}/items/finalize`, manager);
  assert.equal(codFinalized.status, 200);
  assert.equal(gatewayCalls.length, 0);
  assert.equal((await orderRow(codPartial)).refunded, 100, "COD: amount due drops");
  assert.equal((await refundRows(codPartial)).length, 0);
  assert.deepEqual(codFinalized.data.refund, { status: "NOT_NEEDED", amount: 100 });
  assert.equal(await lastNote(codPartial), "1 item(s) unavailable, ₹100.00 not charged", "COD: the note doesn't claim a refund");

  // Gateway refuses at finalize: the note and the response say so; nothing counted as refunded.
  const downPartial = await makeOrder({ items: ["READY", "NOT_AVAILABLE"] });
  gatewayUp = false;
  const downFinalized = await call("POST", `/${downPartial}/items/finalize`, manager);
  gatewayUp = true;
  assert.equal(downFinalized.status, 200, downFinalized.message);
  assert.deepEqual(downFinalized.data.refund, { status: "FAILED", amount: 100 });
  assert.equal(await lastNote(downPartial), "1 item(s) unavailable, ₹100.00 refund not sent", "the note doesn't claim a refund");
  assert.equal((await orderRow(downPartial)).refunded, 0);
  assert.equal((await refundRows(downPartial))[0].status, "FAILED");

  console.log("cancelRefund.check.js: ok");
} catch (error) {
  console.error("cancelRefund.check.js: FAILED", error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  server.close();
  await db.sequelize.close();
}
