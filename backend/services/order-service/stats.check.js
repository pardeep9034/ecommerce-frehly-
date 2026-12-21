// Run: docker compose exec -T order-service node stats.check.js
// Admin order stats: ?by=warehouse returns, next to the all-store numbers, each warehouse's numbers from the same
// GROUPING SETS queries. Checks them against the one-warehouse call (a different SQL path), plain SQL for the status
// counts, and the old per-order LATERAL query for avg delivery. Read-only, real router in a throwaway server. Dev only.
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import initializeModels from "./src/models/index.js";
import orderRoutes from "./src/modules/order/order.routes.js";

assert.notEqual(process.env.NODE_ENV, "production", "dev only");

const db = await initializeModels();
const sql = async (query, replacements) => (await db.sequelize.query(query, { replacements }))[0];

const app = express();
app.use("/orders", orderRoutes);
app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });

const token = (claims) => jwt.sign({ user_id: 1, ...claims }, process.env.JWT_SECRET, { expiresIn: "5m" });
const superAdmin = token({ role: "SUPER_ADMIN" });
const stats = async (params, auth = superAdmin) => {
  const started = performance.now();
  const res = await fetch(`http://127.0.0.1:${server.address().port}/orders/admin/stats?${new URLSearchParams({ days: 7, ...params })}`, {
    headers: { authorization: `Bearer ${auth}` },
  });
  const body = await res.json();
  return { status: res.status, data: body.data, message: body.message, ms: Math.round(performance.now() - started) };
};
const since = "((now() AT TIME ZONE 'Asia/Kolkata')::date - 6)::timestamp AT TIME ZONE 'Asia/Kolkata'";
// The query avg delivery used before this change (looks up every order's history).
const oldAvgDelivery = async (warehouseId) =>
  (await sql(`
    SELECT ROUND(AVG(EXTRACT(EPOCH FROM (d.at - p.at)) / 60))::int AS minutes FROM orders o
    JOIN LATERAL (SELECT MIN(created_at) AS at FROM order_status_history WHERE order_id = o.id AND new_status = 'PICKED_UP') p ON true
    JOIN LATERAL (SELECT MIN(created_at) AS at FROM order_status_history WHERE order_id = o.id AND new_status = 'DELIVERED') d ON true
    WHERE p.at IS NOT NULL AND d.at IS NOT NULL AND d.at >= ${since} ${warehouseId ? "AND o.warehouse_id = :warehouseId" : ""}`,
  { warehouseId }))[0].minutes;
const sqlStatusCounts = async (warehouseId) =>
  Object.fromEntries((await sql(`SELECT status, COUNT(*)::int AS n FROM orders ${warehouseId ? "WHERE warehouse_id = :warehouseId" : ""} GROUP BY status`,
    { warehouseId })).map((r) => [r.status, r.n]));
const nonZero = (byStatus) => Object.fromEntries(Object.entries(byStatus).filter(([, n]) => n > 0));
// The numbers only (the breakdown and echoed params dropped), to compare blocks with each other.
const numbers = ({ days, tz, warehouses, ...rest }) => rest; // eslint-disable-line no-unused-vars

try {
  const plain = await stats({});
  const grouped = await stats({ by: "warehouse" });
  assert.equal(plain.status, 200, plain.message);
  assert.equal(grouped.status, 200, grouped.message);
  assert.equal(plain.data.warehouses, undefined, "no breakdown unless asked");
  assert.deepEqual(numbers(grouped.data), numbers(plain.data), "by=warehouse: the all-store block equals the plain call");
  assert.deepEqual(nonZero(plain.data.byStatus), await sqlStatusCounts(null), "all-store status counts match SQL");
  assert.equal(plain.data.avgDeliveryMinutes, await oldAvgDelivery(null), "all-store avg delivery matches the old query");
  assert.equal(plain.data.perDay.length, 7, "one row per day");

  const ids = (await sql("SELECT DISTINCT warehouse_id FROM orders WHERE warehouse_id IS NOT NULL ORDER BY 1")).map((r) => Number(r.warehouse_id));
  assert.deepEqual(grouped.data.warehouses.map((w) => w.warehouse_id).filter((id) => id !== null), ids, "one block per warehouse");
  const summed = {};
  for (const block of grouped.data.warehouses) {
    for (const [status, n] of Object.entries(block.byStatus)) summed[status] = (summed[status] ?? 0) + n;
    assert.equal(block.perDay.length, 7, `warehouse ${block.warehouse_id}: one row per day`);
    if (block.warehouse_id === null) continue; // orders without a store can't be asked for one by one
    const single = await stats({ warehouse_id: block.warehouse_id });
    assert.deepEqual(block, numbers(single.data), `warehouse ${block.warehouse_id}: equals the one-warehouse call`);
    assert.deepEqual(nonZero(block.byStatus), await sqlStatusCounts(block.warehouse_id), `warehouse ${block.warehouse_id}: status counts match SQL`);
    assert.equal(block.avgDeliveryMinutes, await oldAvgDelivery(block.warehouse_id), `warehouse ${block.warehouse_id}: avg delivery matches the old query`);
  }
  assert.deepEqual(summed, plain.data.byStatus, "the warehouses' status counts add up to the all-store ones");

  assert.equal((await stats({ by: "store" })).status, 400, "by only takes 'warehouse'");
  if (ids[0]) {
    const manager = await stats({ by: "warehouse" }, token({ role: "ADMIN", warehouse_id: ids[0] }));
    assert.equal(manager.status, 200, manager.message);
    assert.equal(manager.data.warehouse_id, ids[0], "store manager: own store");
    assert.equal(manager.data.warehouses, undefined, "store manager: no breakdown of other stores");
  }
  console.log(`stats.check.js: ok (${ids.length} warehouses; all-store ${plain.ms} ms, with breakdown ${grouped.ms} ms, both uncached)`);
} finally {
  server.close();
  await db.sequelize.close();
}
