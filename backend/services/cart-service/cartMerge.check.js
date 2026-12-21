// Run: docker compose exec -T cart-service node cartMerge.check.js
// The real cart app on a throwaway port, the real database, product-service and inventory-service through the
// gateway. Uses fake customers 990001-990002 and removes their carts before and after. Needs store 1 to carry
// variant 1 with 10+ to sell and variant 3; variant 2 on sale but in no store; variant 999999 must not exist.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import app from "./app.js";
import initializeModels from "./src/models/index.js";
import cartService from "./src/modules/addToCart/addToCart.service.js";

const A = 990001, B = 990002, STORE = "1";
const { Cart, CartItem } = await initializeModels();
// cart_items has no foreign key, so its lines go first
const cleanup = async () => {
  const carts = await Cart.findAll({ where: { user_id: [A, B] } });
  await CartItem.destroy({ where: { cart_id: carts.map((cart) => cart.id) } });
  await Cart.destroy({ where: { user_id: [A, B] } });
};
await cleanup();

const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}/cart`;
const token = (user_id, role = "CUSTOMER") => jwt.sign({ user_id, role }, process.env.JWT_SECRET, { expiresIn: "5m" });
const call = async (method, path, user, body, role) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token(user, role)}`, "x-warehouse-id": STORE },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const line = (cart, variantId) => cart.items.find((item) => Number(item.variant_id) === variantId);

try {
  // a customer with no cart yet has an empty one, not a 404 (the login screen showed that 404 as an error)
  let res = await call("GET", "/", A);
  assert.equal(res.status, 200, "no cart yet must be 200");
  assert.deepEqual(res.body.data.items, []);

  // guest bag into a brand-new account: duplicates add up; not on sale / not at this store are skipped
  res = await call("POST", "/merge", A, { items: [
    { variant_id: 1, quantity: 2 }, { variant_id: 1, quantity: 1 }, { variant_id: 2, quantity: 1 }, { variant_id: 999999, quantity: 1 },
  ] });
  assert.equal(res.status, 200, `merge into a new cart: ${res.body.message}`);
  assert.equal(line(res.body.data, 1)?.quantity, 3, "2 + 1 of variant 1");
  assert.deepEqual(res.body.data.skipped.sort(), [2, 999999], "variant 2 not at store 1, 999999 not on sale");
  assert.equal(res.body.data.items.length, 1);

  // into an existing line: capped at 10, never lowered
  res = await call("POST", "/merge", A, { items: [{ variant_id: 1, quantity: 9 }, { variant_id: 3, quantity: 2 }] });
  assert.equal(line(res.body.data, 1)?.quantity, 10, "3 + 9 caps at 10");
  assert.equal(line(res.body.data, 3)?.quantity, 2);
  assert.equal(line(res.body.data, 1).available, true, "an ACTIVE pack is available");
  const cartId = res.body.data.id;
  const lineId = line(res.body.data, 1).id;

  // bad bodies
  assert.equal((await call("POST", "/merge", A, { items: [{ variant_id: 1, quantity: 11 }] })).status, 400, "quantity over 10");
  assert.equal((await call("POST", "/merge", A, {})).status, 400, "no items");

  // + stops at 10 even with stock to spare (store 1 has 30 of variant 1)
  res = await call("PATCH", `/item/${lineId}/increase-quantity`, A);
  assert.equal(res.status, 400, "+ past 10 must be refused");

  // someone else's cart and lines
  assert.equal((await call("GET", `/${cartId}`, B)).status, 404, "B can't read A's cart");
  assert.equal((await call("GET", `/${cartId}`, A)).status, 200, "A reads their own (order-service does this)");
  assert.equal((await call("DELETE", `/item/${lineId}`, B)).status, 404, "B can't delete A's line");
  assert.equal(line((await call("GET", "/", A)).body.data, 1)?.quantity, 10, "A's line is still there");

  // only cart roles get in (the old check let every role through)
  assert.equal((await call("GET", "/", A, undefined, "DELIVERY_PARTNER")).status, 401, "a rider token is refused");

  // remove one line, then Clear Bag
  assert.equal((await call("DELETE", `/item/${lineId}`, A)).status, 200);
  assert.equal(line((await call("GET", "/", A)).body.data, 1), undefined);
  assert.equal((await call("DELETE", "/", A)).status, 200);
  assert.deepEqual((await call("GET", "/", A)).body.data.items, []);

  // order.created clears the cart (used to throw: .toJSON() on a plain object)
  await call("POST", "/merge", A, { items: [{ variant_id: 3, quantity: 1 }] });
  await cartService.clearCart(A);
  assert.deepEqual((await call("GET", "/", A)).body.data.items, [], "clearCart after an order");
  await cartService.clearCart(B); // no cart at all: no error

  console.log("cartMerge.check: all assertions passed");
} catch (error) {
  console.error("cartMerge.check FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  server.close();
  process.exit(process.exitCode ?? 0);
}
