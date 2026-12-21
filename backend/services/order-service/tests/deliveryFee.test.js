import { test } from "node:test";
import assert from "node:assert/strict";
import orderService from "../src/modules/order/order.service.js";

// The fee comes from the zone, never the request: zone fee below free_delivery_above, 0 at or above it,
// always the fee when free_delivery_above is null, and no order below the minimum.
// serviceability sends numbers; DECIMAL strings are covered too in case a caller passes a raw row.

const zone = { delivery_fee: 49, minimum_order_amount: 299, free_delivery_above: 499 };
const items = (...totals) => totals.map((line_total) => ({ line_total }));

test("below free_delivery_above pays the zone fee", () => {
  const totals = orderService.calculateTotals(items(300, 50), zone);
  assert.deepEqual(totals, { subtotal: 350, delivery_fee: 49, discount_amount: 0, total_amount: 399 });
});

test("at free_delivery_above delivery is free", () => {
  assert.equal(orderService.calculateTotals(items(499), zone).delivery_fee, 0);
  assert.equal(orderService.calculateTotals(items(498.99), zone).delivery_fee, 49);
});

test("null free_delivery_above always charges the fee", () => {
  const totals = orderService.calculateTotals(items(5000), { ...zone, free_delivery_above: null });
  assert.equal(totals.delivery_fee, 49);
  assert.equal(totals.total_amount, 5049);
});

test("below the minimum the order is refused", () => {
  assert.throws(() => orderService.calculateTotals(items(250), zone), (err) => err.statusCode === 422 && /Add ₹49\.00 more/.test(err.message));
  assert.equal(orderService.calculateTotals(items(299), zone).delivery_fee, 49);
});

test("DECIMAL strings from a raw row work the same", () => {
  const raw = { delivery_fee: "49.00", minimum_order_amount: "299.00", free_delivery_above: "499.00" };
  assert.equal(orderService.calculateTotals(items(350), raw).total_amount, 399);
  assert.equal(orderService.calculateTotals(items(500), raw).total_amount, 500);
});
