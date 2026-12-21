// Live check of changing the rider of an order still at the store (POST /handle-orders/assignments/:id/reassign):
// super admin only, the old job ends TRANSFERRED, the new rider gets an ACTIVE job with the same pickup and drop, the
// active-order counts move, it is logged, and nothing moves once the order is picked up.
// Service and order-service must be running, dev only. Run: docker compose exec -T delivery-service node reassign.check.js
// Uses fake partners 994201 and 994202 and an order named CHK-RA-1; removes them before and after.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const USERS = [994201, 994202];
const token = (role, extra = {}) => jwt.sign({ user_id: 994999, phone: "9990994999", role, ...extra }, env.JWT_SECRET, { expiresIn: "5m" });
const superAdmin = token("SUPER_ADMIN");
const manager = token("ADMIN", { warehouse_id: 1 });
const reassign = async (assignmentId, body, as = superAdmin) => {
  const res = await fetch(`http://localhost:${env.PORT}/handle-orders/assignments/${assignmentId}/reassign`, {
    method: "POST",
    headers: { authorization: `Bearer ${as}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const db = await initializeModels();
const sql = async (query, replacements = {}) => (await db.sequelize.query(query, { replacements }))[0];

const cleanup = async () => {
  const partners = "SELECT id FROM delivery_partners WHERE user_id IN (:users)";
  const r = { users: USERS };
  await sql(`DELETE FROM delivery_status_history WHERE delivery_partner_id IN (${partners})`, r);
  await sql(`DELETE FROM delivery_assignment_history WHERE assignment_id IN (SELECT id FROM delivery_assignments WHERE delivery_partner_id IN (${partners}))`, r);
  await sql(`DELETE FROM delivery_assignments WHERE delivery_partner_id IN (${partners})`, r);
  await sql("DELETE FROM delivery_partners WHERE user_id IN (:users)", r);
  await sql("DELETE FROM orders WHERE order_number LIKE 'CHK-RA-%'");
};
await cleanup();

try {
  const rider = (userId, active) => db.DeliveryPartner.create({
    user_id: userId, name: `Check Rider ${userId}`, phone: `99900${userId}`, vehicle_type: "Motorbike", vehicle_number: `CHKRA${userId}`,
    max_active_orders: 4, current_active_orders: active, status: "ACTIVE", zone_id: 1, joined_at: new Date(), is_online: true, online_since: new Date(),
  });
  const [a, b] = [await rider(USERS[0], 1), await rider(USERS[1], 0)];
  const [{ id: orderId }] = await sql(
    `INSERT INTO orders (order_number, user_id, warehouse_id, status, subtotal, total_amount, payment_status, created_at, updated_at)
     VALUES ('CHK-RA-1', 994900, 1, 'ASSIGNED', 30, 30, 'SUCCESS', now(), now()) RETURNING id`);
  const first = await db.DeliveryAssignment.create({
    order_id: orderId, warehouse_id: 1, zone_id: 1, delivery_partner_id: a.id, status: "ACTIVE", assigned_at: new Date(Date.now() - 60000),
    pickup_name: "Check store", pickup_address: "1 Store Road", pickup_contact_phone: "9990000001",
    customer_name: "Check Customer", customer_phone: "9990000002", delivery_address: "2 Home Street",
  });
  await db.DeliveryStatusHistory.create({ order_id: orderId, delivery_partner_id: a.id, status: "ASSIGNED" });

  const row = async (id) => (await sql("SELECT * FROM delivery_assignments WHERE id = :id", { id }))[0];
  const active = async (id) => Number((await sql("SELECT current_active_orders FROM delivery_partners WHERE id = :id", { id }))[0].current_active_orders);

  /* ---------- who may, and what is refused ---------- */
  assert.equal((await reassign(first.id, { new_delivery_partner_id: b.id, reason: "Rider's bike broke down" }, manager)).status, 403, "store manager can't");
  assert.equal((await reassign(first.id, { new_delivery_partner_id: b.id })).status, 400, "a reason is required");
  assert.equal((await reassign(first.id, { new_delivery_partner_id: a.id, reason: "Same rider" })).status, 409, "already with this rider");

  /* ---------- the move ---------- */
  const moved = await reassign(first.id, { new_delivery_partner_id: b.id, reason: "Rider's bike broke down" });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const next = await row(moved.body.data.id);
  assert.equal((await row(first.id)).status, "TRANSFERRED", "old job ends");
  assert.deepEqual(
    [next.status, next.delivery_partner_id, Number(next.order_id), Number(next.warehouse_id), next.pickup_name, next.delivery_address, next.assignment_source],
    ["ACTIVE", b.id, Number(orderId), 1, "Check store", "2 Home Street", "MANUAL"], "new job: same pickup and drop, new rider");
  assert.deepEqual([await active(a.id), await active(b.id)], [0, 1], "counts move");
  const [log] = await sql("SELECT * FROM delivery_assignment_history WHERE assignment_id = :id", { id: next.id });
  assert.deepEqual([log.action, log.old_delivery_partner_id, log.new_delivery_partner_id, log.reason, Number(log.changed_by)],
    ["REASSIGNED", a.id, b.id, "Rider's bike broke down", 994999]);
  const [step] = await sql("SELECT status FROM delivery_status_history WHERE order_id = :orderId AND delivery_partner_id = :b", { orderId, b: b.id });
  assert.equal(step?.status, "ASSIGNED", "the new rider's app starts at ASSIGNED");
  assert.equal((await sql("SELECT status FROM orders WHERE id = :orderId", { orderId }))[0].status, "ASSIGNED", "the order stays ASSIGNED");

  const byOrder = await fetch(`http://localhost:${env.PORT}/handle-orders/assignments/by-order/${orderId}`, { headers: { authorization: `Bearer ${superAdmin}` } });
  assert.equal((await byOrder.json()).data.partner.id, b.id, "the order page shows the new rider");

  /* ---------- stale and too late ---------- */
  assert.equal((await reassign(first.id, { new_delivery_partner_id: a.id, reason: "Back to the first" })).status, 409, "the old job can't be moved again");
  await sql("UPDATE orders SET status = 'PICKED_UP' WHERE id = :orderId", { orderId });
  const late = await reassign(next.id, { new_delivery_partner_id: a.id, reason: "Too late now" });
  assert.equal(late.status, 409, `after pickup it's a handover: ${JSON.stringify(late.body)}`);
  assert.equal((await row(next.id)).status, "ACTIVE", "nothing moved");

  console.log("reassign check passed");
} finally {
  await cleanup();
  await db.sequelize.close();
}
