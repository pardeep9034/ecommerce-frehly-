// Run: docker compose exec -T cart-service node cartStock.check.js
// The cart view must flag lines the customer's store can't fill: picking another address at checkout switches
// the store, and the order then failed with "Inventory not found" (Task 234). Real app, database and services
// through the gateway. Needs store 1 to carry variant 1 (some to sell) and variant 3 (under 999), store 2 to carry
// variant 2 (some to sell) and store 1 not to carry variant 2. Fake customer 990003, removed before and after.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import app from "./app.js";
import initializeModels from "./src/models/index.js";

const USER = 990003;
const { Cart, CartItem } = await initializeModels();
const cleanup = async () => {
  const carts = await Cart.findAll({ where: { user_id: USER } });
  await CartItem.destroy({ where: { cart_id: carts.map((cart) => cart.id) } });
  await Cart.destroy({ where: { user_id: USER } });
};
await cleanup();

const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
const token = jwt.sign({ user_id: USER, role: "CUSTOMER" }, process.env.JWT_SECRET, { expiresIn: "5m" });
const view = async (store) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (store) headers["x-warehouse-id"] = store;
  const res = await fetch(`http://127.0.0.1:${server.address().port}/cart`, { headers });
  assert.equal(res.status, 200, `GET /cart (store ${store ?? "none"}) must be 200`);
  const { data } = await res.json();
  return Object.fromEntries(data.items.map((item) => [Number(item.variant_id), item.available]));
};

try {
  const cart = await Cart.create({ user_id: USER });
  await CartItem.bulkCreate([
    { cart_id: cart.id, variant_id: 1, quantity: 1 }, // store 1 has it
    { cart_id: cart.id, variant_id: 2, quantity: 1 }, // only store 2 has it
    { cart_id: cart.id, variant_id: 3, quantity: 999 }, // store 1 has it, not that many
  ]);

  assert.deepEqual(await view("1"), { 1: true, 2: false, 3: false }, "store 1: variant 2 not carried, variant 3 short");
  assert.equal((await view("2"))[2], true, "store 2 carries variant 2");
  assert.deepEqual(await view(null), { 1: true, 2: true, 3: true }, "no store yet: only the catalog decides");

  console.log("cartStock.check: all assertions passed");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await cleanup();
  server.close();
  process.exit(process.exitCode ?? 0);
}
