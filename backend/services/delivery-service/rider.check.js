// Live check of the customer's rider card: the order's own customer gets the rider's name and phone while an
// assignment is ACTIVE, nobody else gets it, and it's gone once the job ends. Service and order-service must be running.
// Run: docker compose exec -T delivery-service node rider.check.js
// Uses a fake partner 994003 and customer 994902, orders named CHK-RD-n; removes them all before and after.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const RIDER_USER = 994003;
const CUSTOMER = 994902;
const tokenFor = (userId, role) => jwt.sign({ user_id: userId, phone: `99900${userId}`, role }, env.JWT_SECRET, { expiresIn: "5m" });
const tokens = { customer: tokenFor(CUSTOMER, "CUSTOMER"), stranger: tokenFor(CUSTOMER + 1, "CUSTOMER") };
const riderOf = async (orderId, who = "customer") => {
  const res = await fetch(`http://localhost:${env.PORT}/handle-orders/orders/${orderId}/rider`, { headers: { authorization: `Bearer ${tokens[who]}` } });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const db = await initializeModels();
const sql = async (query, replacements = {}) => (await db.sequelize.query(query, { replacements }))[0];

const cleanup = async () => {
  await sql("DELETE FROM delivery_assignments WHERE delivery_partner_id IN (SELECT id FROM delivery_partners WHERE user_id = :user)", { user: RIDER_USER });
  await sql("DELETE FROM delivery_partners WHERE user_id = :user", { user: RIDER_USER });
  await sql("DELETE FROM order_addresses WHERE order_id IN (SELECT id FROM orders WHERE order_number LIKE 'CHK-RD-%')");
  await sql("DELETE FROM orders WHERE order_number LIKE 'CHK-RD-%'");
};
await cleanup();

try {
  const rider = await db.DeliveryPartner.create({
    user_id: RIDER_USER, name: "Check Rider RD", phone: "9990994003", vehicle_type: "Motorbike", vehicle_number: "CHKRD1",
    max_active_orders: 4, current_active_orders: 1, status: "ACTIVE", zone_id: 1, joined_at: new Date(), is_online: true, online_since: new Date(),
  });
  const makeOrder = async (n) => {
    const [{ id }] = await sql(
      `INSERT INTO orders (order_number, user_id, warehouse_id, status, subtotal, total_amount, payment_status, created_at, updated_at)
       VALUES (:num, :user, 1, 'OUT_FOR_DELIVERY', 30, 30, 'SUCCESS', now(), now()) RETURNING id`,
      { num: `CHK-RD-${n}`, user: CUSTOMER });
    await sql(`INSERT INTO order_addresses (order_id, full_name, phone, address_line_1, city, state, postal_code, created_at)
       VALUES (:id, 'Check Customer', '9990000002', '2 Home Street', 'City', 'State', '110001', now())`, { id });
    return Number(id);
  };
  const [withRider, noRider] = [await makeOrder(1), await makeOrder(2)];
  const job = await db.DeliveryAssignment.create({
    order_id: withRider, warehouse_id: 1, delivery_partner_id: rider.id, assigned_at: new Date(), status: "ACTIVE", kind: "DELIVERY",
  });

  let got = await riderOf(withRider);
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.deepEqual(got.body.data, { name: "Check Rider RD", phone: "9990994003" }, "own order: the rider's real name and phone");
  assert.equal((await riderOf(withRider, "stranger")).status, 404, "someone else's order");
  assert.equal((await riderOf(noRider)).body.data, null, "no rider yet");

  await job.update({ status: "COMPLETED", completed_at: new Date() });
  got = await riderOf(withRider);
  assert.equal(got.status, 200);
  assert.equal(got.body.data, null, "the job is over, so the card goes");

  console.log("rider check passed");
} finally {
  await cleanup();
  await db.sequelize.close();
}
