// Auth check. Service must be running. Run: docker compose exec -T delivery-service node auth.check.js
// Finds every route that has authenticateToken and asserts the second door (staff only) is closed to other roles.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { env } from "./src/config/env.js";
import { authenticateToken } from "./src/middleware/auth.js";
import { ROLES, STAFF_ROLES } from "./src/constants/roles.js";
import deliveryRoutes from "./src/modules/delivery/delivery.routes.js";
import deliveryPartnerRoutes from "./src/modules/deliveryPartner/deliveryPartner.routes.js";
import deliveryZoneRoutes from "./src/modules/deliveryZone/deliveryZone.routes.js";
import deliveryPartnerZoneRoutes from "./src/modules/deliveryPartnerZone/deliveryPartnerZone.routes.js";
import handleOrderRoutes from "./src/modules/handleOrder/handleOrder.routes.js";

assert.notEqual(env.NODE_ENV, "production", "dev only: staff probes hit real controllers with a fake id");

// Same prefixes as app.js
const mounts = [
  ["/deliveries", deliveryRoutes],
  ["/delivery-partners", deliveryPartnerRoutes],
  ["/delivery-zones", deliveryZoneRoutes],
  ["/delivery-partner-zones", deliveryPartnerZoneRoutes],
  ["/handle-orders", handleOrderRoutes],
];

const protectedRoutes = mounts.flatMap(([prefix, router]) =>
  router.stack
    .filter((l) => l.route?.stack.some((s) => s.handle === authenticateToken))
    .flatMap((l) =>
      Object.keys(l.route.methods).map((method) => ({
        method: method.toUpperCase(),
        url: `http://localhost:${env.PORT}${prefix}${l.route.path.replace(/:\w+/g, "999999")}`,
      }))
    )
);
assert(protectedRoutes.length > 0, "found no protected routes");

// Routes narrower than STAFF_ROLES. Direct partner creation bypasses review, so only SUPER_ADMIN may use it (P0.5).
// A zone's fee and coverage apply to every store in it, so store accounts can't write zones.
const SUPER_ADMIN_ONLY = new Set([
  "POST /delivery-partners/",
  "POST /delivery-zones/",
  "PUT /delivery-zones/999999",
  "DELETE /delivery-zones/999999",
  "POST /handle-orders/assignments/999999/reassign",
]);

// Customer routes: closed to staff and riders. The customer passes this door; their order is checked further in.
const CUSTOMER_ONLY = new Set(["GET /handle-orders/orders/999999/rider"]);

const sign = (payload) => jwt.sign(payload, env.JWT_SECRET, { expiresIn: "5m" });
const status = async ({ method, url }, token) =>
  (await fetch(url, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: method === "GET" ? undefined : "{}",
  })).status;

for (const route of protectedRoutes) {
  const at = `${route.method} ${route.url}`;
  assert.equal(await status(route), 401, `${at}: no token`);
  assert.equal(await status(route, "not-a-jwt"), 401, `${at}: bad token`);
  assert.equal(await status(route, sign({ user_id: 1 })), 401, `${at}: token without role`);
  if (CUSTOMER_ONLY.has(`${route.method} ${new URL(route.url).pathname}`)) {
    assert(![401, 403].includes(await status(route, sign({ user_id: 1, role: ROLES.CUSTOMER }))), `${at}: CUSTOMER must pass auth`);
    for (const role of [ROLES.DELIVERY_PARTNER, ...STAFF_ROLES]) {
      assert.equal(await status(route, sign({ user_id: 1, role, warehouse_id: 1 })), 403, `${at}: ${role} must be blocked`);
    }
    continue;
  }
  for (const role of [ROLES.CUSTOMER, ROLES.DELIVERY_PARTNER]) {
    assert.equal(await status(route, sign({ user_id: 1, role })), 403, `${at}: ${role} must be blocked`);
  }
  for (const role of STAFF_ROLES) {
    // Store accounts with no store are refused (403) by design, so give each staff token one.
    const s = await status(route, sign({ user_id: 1, role, warehouse_id: 1 }));
    if (SUPER_ADMIN_ONLY.has(`${route.method} ${new URL(route.url).pathname}`) && role !== ROLES.SUPER_ADMIN) {
      assert.equal(s, 403, `${at}: ${role} must be blocked (SUPER_ADMIN only)`);
    } else {
      assert(![401, 403].includes(s), `${at}: ${role} must pass auth, got ${s}`);
    }
  }
}

console.log(`auth check passed: ${protectedRoutes.length} protected routes x 7 probes`);
process.exit(0);
