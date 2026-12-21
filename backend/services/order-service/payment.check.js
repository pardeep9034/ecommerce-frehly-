// Run: docker compose exec -T order-service node payment.check.js
// Online payment without a webhook: the customer's verify asks the gateway and places a paid order (once, even when
// verify, webhook and sweep race), leaves an unpaid one waiting, Retry on a waiting order reopens the same checkout,
// and the expiry sweep times the window from the waiting payment and places a paid order instead of expiring it.
// The gateway's "was it paid?" is stubbed per Razorpay order id; one real call proves the test keys work.
// Makes orders named CHK-PAY-n and removes them before and after. Dev only.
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

const realGetPaid = paymentGateway.getPaidPayment.bind(paymentGateway);
const paidSessions = new Map(); // Razorpay order id -> payment
let lookups = 0;
paymentGateway.getPaidPayment = async (sessionId) => {
  lookups++;
  await new Promise((resolve) => setTimeout(resolve, 50)); // a real round trip, so concurrent callers overlap
  return paidSessions.get(sessionId) ?? null;
};
const published = [];
publisher.publish = async (event, payload) => { published.push({ key: event.routingKey, orderId: payload.orderId ?? payload.id }); };

const app = express();
app.use(express.json());
app.use("/orders", orderRoutes);
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message })); // eslint-disable-line no-unused-vars
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

const CUSTOMER = 994201;
const token = (claims) => `Bearer ${jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: "5m" })}`;
const customer = token({ user_id: CUSTOMER, role: "CUSTOMER" });
const stranger = token({ user_id: CUSTOMER + 1, role: "CUSTOMER" });

const call = async (path, auth) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/orders${path}`, {
    method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: "{}",
  });
  const body = await res.json();
  return { status: res.status, data: body.data, message: body.message };
};

let n = 0;
// A waiting online order: its payment row holds the Razorpay order id, as createOrder leaves it.
const makeOrder = async ({ paymentAgeMinutes = 0, orderAgeMinutes = paymentAgeMinutes } = {}) => {
  const session = `order_chk_${Date.now()}_${++n}`;
  const order = await db.Order.create({
    order_number: `CHK-PAY-${n}`, user_id: CUSTOMER, status: "PENDING_PAYMENT", subtotal: 320, total_amount: 320,
    payment_status: "PENDING", warehouse_id: 1,
  });
  const payment = await db.Payment.create({
    order_id: order.id, payment_method: "UPI", amount: 320, status: "PENDING",
    gateway_response: JSON.stringify({ reservation_ids: [], provider_session_id: session, expires_at: new Date().toISOString() }),
  });
  await sql("UPDATE orders SET created_at = now() - make_interval(mins => :m) WHERE id = :id", { m: orderAgeMinutes, id: order.id });
  await sql("UPDATE payments SET created_at = now() - make_interval(mins => :m) WHERE id = :id", { m: paymentAgeMinutes, id: payment.id });
  return { id: order.id, session };
};
const state = async (id) => (await sql(
  "SELECT o.status, o.payment_status, p.status AS pay, p.payment_method AS method, p.transaction_id AS txn FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.id = :id ORDER BY p.id DESC LIMIT 1",
  { id }
))[0];
const placedRows = async (id) => (await sql("SELECT COUNT(*)::int AS n FROM order_status_history WHERE order_id = :id AND new_status = 'PLACED'", { id }))[0].n;
const cleanup = () => sql("DELETE FROM orders WHERE order_number LIKE 'CHK-PAY-%'");
await cleanup();

try {
  // Not paid yet: verify leaves it waiting. Someone else's order is not theirs to check.
  const a = await makeOrder();
  const notYet = await call(`/${a.id}/payment/verify`, customer);
  assert.equal(notYet.status, 200, notYet.message);
  assert.equal((await state(a.id)).status, "PENDING_PAYMENT", "unpaid stays waiting");
  assert.notEqual((await call(`/${a.id}/payment/verify`, stranger)).status, 200, "another customer's order");

  // Retry on a waiting order reopens the same checkout (it used to be a 400).
  const retry = await call(`/${a.id}/payment/retry`, customer);
  assert.equal(retry.status, 200, retry.message);
  assert.equal(retry.data.payment_session.provider_session_id, a.session, "same Razorpay order");

  // Paid by card: verify places it, records how and by which payment.
  paidSessions.set(a.session, { paymentId: "pay_chk_a", method: "card", amount: 320 });
  const paid = await call(`/${a.id}/payment/verify`, customer);
  assert.equal(paid.status, 200, paid.message);
  assert.deepEqual(await state(a.id), { status: "PLACED", payment_status: "SUCCESS", pay: "SUCCESS", method: "CARD", txn: "pay_chk_a" });
  assert.equal((await call(`/${a.id}/payment/verify`, customer)).status, 200, "verify again is harmless");
  const paidRetry = await call(`/${a.id}/payment/retry`, customer);
  assert.equal(paidRetry.status, 400, "a placed order has nothing to retry");

  // Verify, webhook-style success and the sweep at once: placed once, charged once, nobody gets an error.
  const b = await makeOrder();
  paidSessions.set(b.session, { paymentId: "pay_chk_b", method: "upi", amount: 320 });
  published.length = 0;
  const raced = await Promise.all([
    call(`/${b.id}/payment/verify`, customer),
    call(`/${b.id}/payment/verify`, customer),
    orderService.handlePaymentSuccess(b.id, { transaction_id: "pay_chk_b", remarks: "webhook" }, orderService.buildSystemAuthorization()),
  ]);
  assert.deepEqual(raced.slice(0, 2).map((r) => r.status), [200, 200]);
  assert.equal(await placedRows(b.id), 1, "one PLACED history row");
  assert.equal(published.filter((e) => e.key === "payment.charged" && e.orderId === b.id).length, 1, "one payment.charged");

  // The sweep: window timed from the waiting payment, paid ones placed instead of expired.
  const stale = await makeOrder({ paymentAgeMinutes: 60 });
  const stalePaid = await makeOrder({ paymentAgeMinutes: 60 });
  paidSessions.set(stalePaid.session, { paymentId: "pay_chk_late", method: "upi", amount: 320 });
  const retried = await makeOrder({ orderAgeMinutes: 60, paymentAgeMinutes: 1 }); // old order, fresh retry
  const swept = await orderService.expirePendingPayments(orderService.buildSystemAuthorization());
  assert.ok(swept.order_ids.includes(stale.id), "unpaid past the window expires");
  assert.equal((await state(stale.id)).status, "PAYMENT_EXPIRED");
  assert.equal((await state(stale.id)).pay, "EXPIRED");
  assert.equal((await state(stalePaid.id)).status, "PLACED", "paid but never came back: placed");
  assert.ok(!swept.order_ids.includes(stalePaid.id));
  assert.equal((await state(retried.id)).status, "PENDING_PAYMENT", "a fresh retry keeps its window");
  assert.ok(lookups > 0);

  // The test keys reach Razorpay: a fresh Razorpay order exists and is unpaid.
  if (process.env.PAYMENT_GATEWAY === "razorpay") {
    const session = await paymentGateway.createPaymentSession({ orderId: 0, orderNumber: "CHK-PAY-real", amount: 1 });
    assert.match(session.providerSessionId, /^order_/);
    assert.equal(await realGetPaid(session.providerSessionId, 1), null, "new Razorpay order is unpaid");
  }

  console.log("payment.check.js: ok");
} catch (error) {
  console.error("payment.check.js: FAILED", error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  server.close();
  await db.sequelize.close();
}
