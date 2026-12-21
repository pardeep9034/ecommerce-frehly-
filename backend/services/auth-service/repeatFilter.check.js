// Run: docker compose exec -T auth-service node repeatFilter.check.js   (order-service and api-gateway must be running)
// Customers "Repeat" filter: GET /auth/admin/users?repeat=1 lists exactly the customers with 2+ placed orders (all stores
// for a super admin, their own store for a store manager), and still combines with the other filters. Read-only: compares
// the real router, in a throwaway server, against SQL on the shared database. Dev only.
import assert from "node:assert/strict";
import express from "express";
import initializeModels from "./src/models/index.js";
import TokenService from "./src/modules/token/token.service.js";
import adminUserRoutes from "./src/modules/adminUser/adminUser.routes.js";
import { repeatCustomerIds } from "./src/modules/adminUser/adminUser.service.js";
import { env } from "./src/config/env.js";

assert.notEqual(process.env.NODE_ENV, "production", "dev only");

const db = await initializeModels();
const sql = async (query, replacements) => (await db.sequelize.query(query, { replacements }))[0];

const app = express();
app.use("/auth/admin/users", adminUserRoutes);
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

const list = async (token, params) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/auth/admin/users?${new URLSearchParams({ limit: 100, ...params })}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  return body.data.users.map((u) => u.id).sort((a, b) => a - b);
};
// Same rule as order-service: never-paid orders don't count.
const expected = async (warehouseId) =>
  (await sql(`
    SELECT u.id FROM auth_users u WHERE u.role = 'CUSTOMER' AND u.deleted_at IS NULL AND u.id IN (
      SELECT user_id FROM orders WHERE status NOT IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED')
      ${warehouseId ? "AND warehouse_id = :warehouseId" : ""} GROUP BY user_id HAVING COUNT(*) > 1)
    ORDER BY u.id`, { warehouseId })).map((r) => Number(r.id));

try {
  const tokenFor = (u) => TokenService.generateAccessToken({ user_id: u.id, phone: u.phone, role: u.role, warehouse_id: u.warehouse_id });
  const [superAdmin] = await sql("SELECT id, phone, role, warehouse_id FROM auth_users WHERE role = 'SUPER_ADMIN' AND is_active AND deleted_at IS NULL LIMIT 1");
  const [manager] = await sql("SELECT id, phone, role, warehouse_id FROM auth_users WHERE role = 'ADMIN' AND warehouse_id IS NOT NULL AND is_active AND deleted_at IS NULL LIMIT 1");
  assert(superAdmin && manager, "needs an active super admin and store manager");

  const all = await list(tokenFor(superAdmin), {});
  const repeat = await list(tokenFor(superAdmin), { repeat: 1 });
  assert.deepEqual(repeat, await expected(null), "super admin: every store");
  assert(repeat.length < all.length, "the filter narrows the list (some customers have 0-1 orders)");
  assert.deepEqual(await list(tokenFor(manager), { repeat: 1 }), await expected(manager.warehouse_id), "store manager: own store only");

  // Paging: pages of one id still add up to the full list, and the walk stops.
  const superAuth = `Bearer ${tokenFor(superAdmin)}`;
  const everyRepeat = (await sql(`SELECT user_id FROM orders WHERE status NOT IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED')
    GROUP BY user_id HAVING COUNT(*) > 1 ORDER BY user_id`)).map((r) => Number(r.user_id));
  assert.deepEqual(await repeatCustomerIds(superAuth, 1), everyRepeat, "pages of 1 add up to every repeat id");
  const page = async (qs) => {
    const res = await fetch(`${env.API_GATEWAY_URL}/orders/admin/repeat-customers?${qs}`, { headers: { authorization: superAuth } });
    return { status: res.status, data: (await res.json()).data };
  };
  if (everyRepeat.length) {
    assert.deepEqual((await page("limit=1")).data, { user_ids: [everyRepeat[0]], next_after: everyRepeat[0] }, "first page of 1");
    assert.deepEqual((await page(`after=${everyRepeat.at(-1)}&limit=1`)).data, { user_ids: [], next_after: null }, "past the last id: empty, done");
  }
  assert.equal((await page("limit=5001")).status, 400, "limit capped at 5000");
  assert.equal((await page("after=-1")).status, 400, "after must be an id");

  const once = all.find((id) => !repeat.includes(id));
  assert.deepEqual(await list(tokenFor(superAdmin), { repeat: 1, id: once }), [], "combines with id: a one-order customer is not repeat");
  if (repeat[0]) assert.deepEqual(await list(tokenFor(superAdmin), { repeat: 1, id: repeat[0] }), [repeat[0]], "combines with id");
  console.log(`repeatFilter.check.js: ok (${repeat.length} of ${all.length} customers are repeat)`);
} finally {
  server.close();
  await db.sequelize.close();
}
