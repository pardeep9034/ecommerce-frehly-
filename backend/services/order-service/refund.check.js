// Run: docker compose exec -T order-service node refund.check.js
// Goodwill refunds: who may send one, on which orders (delivered, paid online, no return), the cap (what is still
// unrefunded, also under two clicks at once), a gateway refusal records nothing, and the customer never sees the note.
// Real router in a throwaway server; the gateway's refund and the event publisher are stubbed (nothing reaches
// Razorpay or RabbitMQ). Makes orders named
// CHK-RF-n and removes them before and after. Dev only.
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import initializeModels from "./src/models/index.js";
import orderRoutes from "./src/modules/order/order.routes.js";
import { paymentGateway } from "./src/payment/index.js";
import { publisher } from "./src/messaging/index.js";

assert.notEqual(process.env.NODE_ENV, "production", "dev only");

const db = await initializeModels();
const sql = async (query, replacements) => (await db.sequelize.query(query, { replacements }))[0];

let gatewayUp = true;
paymentGateway.refund = async ({ amount }) => {
  if (!gatewayUp) throw new Error("gateway down (stub)");
  return { refundId: `chk_refund_${amount}`, status: "processed" };
};
publisher.publish = async () => {}; // no payment.refunded for test orders (and no broker connection holding the process)

const app = express();
app.use(express.json());
app.use("/orders", orderRoutes);
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message })); // eslint-disable-line no-unused-vars
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

const CUSTOMER = 994101;
const STORE = 1;
const token = (claims) => `Bearer ${jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: "5m" })}`;
const superAdmin = token({ user_id: 994102, role: "SUPER_ADMIN" });
const manager = token({ user_id: 994103, role: "ADMIN", warehouse_id: STORE });
const otherManager = token({ user_id: 994104, role: "ADMIN", warehouse_id: STORE + 1 });
const support = token({ user_id: 994105, role: "SUPPORT" });
const customer = token({ user_id: CUSTOMER, role: "CUSTOMER" });

const call = async (method, path, auth, json) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/orders${path}`, {
    method,
    headers: { authorization: auth, ...(json ? { "content-type": "application/json" } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  const body = await res.json();
  return { status: res.status, data: body.data, message: body.message };
};
const refund = (orderId, json, auth = manager) => call("POST", `/${orderId}/goodwill-refunds`, auth, json);

let n = 0;
const makeOrder = async ({ status = "DELIVERED", method = "UPI", collected = null } = {}) => {
  const order = await db.Order.create({
    order_number: `CHK-RF-${++n}`, user_id: CUSTOMER, status, subtotal: 100, total_amount: 100,
    payment_status: "SUCCESS", warehouse_id: STORE, collected_method: collected,
  });
  await db.Payment.create({
    order_id: order.id, payment_method: method, transaction_id: method === "COD" ? null : `pay_chk_${order.id}`,
    amount: 100, status: "SUCCESS",
  });
  return order.id;
};
const refunded = async (id) => Number((await sql("SELECT refunded_amount FROM orders WHERE id = :id", { id }))[0].refunded_amount);
const cleanup = () => sql("DELETE FROM orders WHERE order_number LIKE 'CHK-RF-%'");
await cleanup();

try {
  const id = await makeOrder();
  const damaged = { amount: 30, reason: "DAMAGED" };

  // Who and which orders.
  assert.equal((await refund(id, damaged, support)).status, 403, "support can't");
  assert.equal((await refund(id, damaged, customer)).status, 403, "customer can't");
  assert.equal((await refund(id, damaged, otherManager)).status, 403, "another store's manager can't");
  assert.equal((await refund(await makeOrder({ status: "OUT_FOR_DELIVERY" }), damaged)).status, 409, "not delivered yet");
  const cod = await refund(await makeOrder({ method: "COD" }), damaged);
  assert.equal(cod.status, 409, "cash on delivery");
  assert.match(cod.message, /Paid in cash/);
  assert.equal((await refund(await makeOrder({ collected: "CASH" }), damaged)).status, 409, "collected in cash");
  const withReturn = await makeOrder();
  const [item] = await sql(`INSERT INTO order_items (order_id, product_id, variant_id, product_name, variant_name, quantity, mrp,
    selling_price, line_total, created_at) VALUES (:id, 1, 1, 'Chk', '1 kg', 1, 100, 100, 100, now()) RETURNING id`, { id: withReturn });
  await sql(`INSERT INTO order_returns (order_id, order_item_id, quantity, source, reason, status)
    VALUES (:id, :item, 1, 'CUSTOMER', 'DAMAGED', 'REQUESTED')`, { id: withReturn, item: item.id });
  assert.equal((await refund(withReturn, damaged)).status, 409, "has a return");

  // The body.
  assert.equal((await refund(id, { amount: 10, reason: "OTHER" })).status, 400, "Other needs a note");
  assert.equal((await refund(id, { amount: 0, reason: "DAMAGED" })).status, 400, "amount > 0");
  assert.equal((await refund(id, { amount: 101, reason: "DAMAGED" })).status, 409, "over the order total");

  // Two refunds within the cap, then the cap.
  const first = await refund(id, damaged);
  assert.equal(first.status, 201, first.message);
  assert.equal(await refunded(id), 30, "refunded_amount after the first");
  const second = await refund(id, { amount: 50, reason: "OTHER", note: "Late, cold delivery" }, superAdmin);
  assert.equal(second.status, 201, second.message);
  assert.equal(await refunded(id), 80, "refunded_amount after the second");
  assert.deepEqual(second.data.refunds.map((r) => [Number(r.amount), r.reason, r.note, r.reason_label, r.gateway_refund_id]), [
    [30, "DAMAGED", null, "Damaged / spoiled item", "chk_refund_30"],
    [50, "OTHER", "Late, cold delivery", "Other", "chk_refund_50"],
  ], "staff see every refund in full");
  assert.ok(second.data.statusHistory.some((h) => h.remarks === "Goodwill refund ₹30.00 — Damaged / spoiled item"), "timeline row");
  const over = await refund(id, { amount: 25, reason: "DAMAGED" });
  assert.equal(over.status, 409, "past what is left");
  assert.match(over.message, /₹20\.00/);

  // The customer's view: amount, label, status, date only.
  const mine = await call("GET", `/${id}`, customer);
  assert.equal(mine.status, 200, mine.message);
  const customerKeys = ["amount", "created_at", "reason_label", "status"];
  assert.deepEqual(mine.data.refunds.map((r) => Object.keys(r).sort()), [customerKeys, customerKeys]);
  assert.equal(typeof mine.data.seller?.business_name, "string", "a delivered order carries the order summary's header");

  // Two clicks at once can't go past the cap.
  const race = await makeOrder();
  const both = await Promise.all([refund(race, { amount: 60, reason: "DAMAGED" }), refund(race, { amount: 60, reason: "DAMAGED" })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], "one goes through");
  assert.equal(await refunded(race), 60);

  // The gateway refuses: nothing recorded.
  const down = await makeOrder();
  gatewayUp = false;
  assert.equal((await refund(down, damaged)).status, 502, "gateway refusal is an error");
  gatewayUp = true;
  assert.equal(await refunded(down), 0, "nothing refunded");
  assert.equal((await sql("SELECT COUNT(*)::int AS n FROM order_refunds WHERE order_id = :id", { id: down }))[0].n, 0, "no refund row");

  console.log("refund.check.js: ok");
} finally {
  await cleanup();
  server.close();
  await db.sequelize.close();
}
