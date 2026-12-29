// Run: docker compose exec -T order-service node refundSync.check.js
// Refunds made in the Razorpay dashboard reach our records (Task 241): a FAILED row of the same amount becomes SENT,
// any other becomes a new GATEWAY row, totals and payment status follow, a second run adds nothing, Retry doesn't
// refund twice, and only human staff trigger the lookup. The gateway and the event publisher are stubbed (nothing
// reaches Razorpay or RabbitMQ). Makes orders named CHK-RS-n and removes them before and after. Dev only.
import assert from "node:assert/strict";
import initializeModels from "./src/models/index.js";
import OrderService from "./src/modules/order/order.service.js";
import { paymentGateway } from "./src/payment/index.js";
import { publisher } from "./src/messaging/index.js";

assert.notEqual(process.env.NODE_ENV, "production", "dev only");

const db = await initializeModels();
const sql = async (query, replacements) => (await db.sequelize.query(query, { replacements }))[0];

// What "Razorpay" has per payment id, and every call made to it.
const dashboard = new Map();
const lookups = [];
const refundCalls = [];
let gatewayDown = false;
paymentGateway.getRefunds = async (paymentId) => {
  lookups.push(paymentId);
  if (gatewayDown) throw new Error("gateway down (stub)");
  return dashboard.get(paymentId) || [];
};
paymentGateway.refund = async ({ transactionId, amount }) => {
  refundCalls.push({ transactionId, amount });
  return { refundId: `chk_rs_new_${amount}`, status: "processed" };
};
const events = [];
publisher.publish = async (event, payload) => { events.push({ key: event.routingKey, payload }); };

const ADMIN = { user_id: 994201, role: "SUPER_ADMIN" };
let n = 0;
const makeOrder = async ({ failedRow = null, total = 100 } = {}) => {
  const order = await db.Order.create({
    order_number: `CHK-RS-${++n}`, user_id: 994200, status: "CANCELLED", subtotal: total, total_amount: total,
    payment_status: "SUCCESS", warehouse_id: 1,
  });
  await db.Payment.create({ order_id: order.id, payment_method: "UPI", transaction_id: `pay_chk_rs_${order.id}`, amount: total, status: "SUCCESS" });
  const row = failedRow ? await db.OrderRefund.create({ order_id: order.id, amount: failedRow, reason: "CANCELLED", status: "FAILED" }) : null;
  return { id: order.id, pay: `pay_chk_rs_${order.id}`, refundRowId: row?.id };
};
const apply = (id) => db.sequelize.transaction(async (transaction) => {
  const order = await db.Order.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  return OrderService.applyGatewayRefunds(order, transaction);
});
const state = async (id) => {
  const [order] = await sql("SELECT refunded_amount, payment_status FROM orders WHERE id = :id", { id });
  const [payment] = await sql("SELECT status FROM payments WHERE order_id = :id", { id });
  const rows = await sql("SELECT reason, status, gateway_refund_id, amount FROM order_refunds WHERE order_id = :id ORDER BY id", { id });
  return { refunded: Number(order.refunded_amount), orderPayment: order.payment_status, payment: payment.status, rows };
};
const cleanup = () => sql("DELETE FROM orders WHERE order_number LIKE 'CHK-RS-%'");
await cleanup();

try {
  // 1. A failed refund that was redone in the dashboard (order 243's case).
  const a = await makeOrder({ failedRow: 100 });
  dashboard.set(a.pay, [{ refundId: "rfnd_chk_a", amount: 100 }]);
  assert.equal(await apply(a.id), 1, "one refund recorded");
  let s = await state(a.id);
  assert.deepEqual(s.rows.map((r) => [r.status, r.gateway_refund_id]), [["SENT", "rfnd_chk_a"]], "the failed row is now SENT, no new row");
  assert.equal(s.refunded, 100);
  assert.equal(s.orderPayment, "REFUNDED", "fully refunded order");
  assert.equal(s.payment, "REFUNDED", "fully refunded payment");
  assert.equal(events.filter((e) => e.payload.refundId === "rfnd_chk_a").length, 1, "payment.refunded sent once");
  const [history] = await sql("SELECT remarks FROM order_status_history WHERE order_id = :id", { id: a.id });
  assert.match(history.remarks, /found in Razorpay/, "history says where it came from");

  // 2. Running again adds nothing.
  assert.equal(await apply(a.id), 0, "second run: nothing new");
  assert.equal((await state(a.id)).rows.length, 1);

  // 3. A dashboard-only partial refund: a new GATEWAY row, payment stays SUCCESS.
  const b = await makeOrder();
  dashboard.set(b.pay, [{ refundId: "rfnd_chk_b", amount: 30 }]);
  assert.equal(await apply(b.id), 1);
  s = await state(b.id);
  assert.deepEqual(s.rows.map((r) => [r.reason, r.status, r.gateway_refund_id]), [["GATEWAY", "SENT", "rfnd_chk_b"]], "new GATEWAY row");
  assert.equal(s.refunded, 30);
  assert.equal(s.orderPayment, "SUCCESS", "partly refunded stays SUCCESS");
  // A refund we made ourselves (its id is already on a row) is not counted again.
  dashboard.set(b.pay, [{ refundId: "rfnd_chk_b", amount: 30 }, { refundId: "rfnd_chk_b2", amount: 20 }]);
  assert.equal(await apply(b.id), 1, "only the unknown one");
  assert.equal((await state(b.id)).refunded, 50);

  // 4. Retry on a refund already redone in the dashboard: recorded, not refunded twice.
  const c = await makeOrder({ failedRow: 100 });
  dashboard.set(c.pay, [{ refundId: "rfnd_chk_c", amount: 100 }]);
  await OrderService.retryRefund(c.id, c.refundRowId, ADMIN);
  assert.equal(refundCalls.length, 0, "Retry did not ask Razorpay for a second refund");
  assert.equal((await state(c.id)).rows[0].gateway_refund_id, "rfnd_chk_c");

  // 5. Retry when Razorpay has nothing: refunds as before.
  const d = await makeOrder({ failedRow: 100 });
  await OrderService.retryRefund(d.id, d.refundRowId, ADMIN);
  assert.deepEqual(refundCalls, [{ transactionId: d.pay, amount: 100 }], "Retry refunded once");
  assert.equal((await state(d.id)).rows[0].status, "SENT");

  // 6. Who triggers the lookup when opening an order, and a gateway that is down.
  const e = await makeOrder();
  lookups.length = 0;
  await OrderService.syncRefunds(e.id, { user_id: "system", role: "SYSTEM" });
  await OrderService.syncRefunds(e.id, { user_id: 994200, role: "CUSTOMER" });
  assert.equal(lookups.length, 0, "SYSTEM and customers never ask Razorpay");
  gatewayDown = true;
  await OrderService.syncRefunds(e.id, ADMIN); // must not throw
  assert.equal(lookups.length, 1, "staff asks Razorpay");
  gatewayDown = false;
  await OrderService.syncRefunds(e.id, ADMIN);
  assert.equal(lookups.length, 1, "not again within a minute");

  console.log("refundSync.check.js: ok");
} catch (error) {
  console.error("refundSync.check.js: FAILED —", error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  await db.sequelize.close();
  process.exit(process.exitCode ?? 0);
}
