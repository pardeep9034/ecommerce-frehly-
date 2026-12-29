// Run: docker compose exec -T auth-service node addressPin.check.js
// A new address needs a map pin (it picks the nearest store); an edit may keep or move the pin, never remove it
// or send half of it (Task 236). Runs the route's validation middleware directly; nothing is written.
import assert from "node:assert/strict";
import validateAddress from "./src/modules/userAddress/userAddress.validation.js";

const run = (schema, body) => {
  let result = { status: "next" };
  const res = { status: (code) => ({ json: (payload) => { result = { status: code, fields: payload.errors.map((e) => e.field) }; } }) };
  validateAddress(schema)({ body }, res, () => {});
  return result;
};
const address = {
  address_type: "HOME", full_name: "Pin Check", phone: "6000000032", address_line_1: "1 Check Street",
  city: "Mohali", state: "Punjab", country: "India", postal_code: "135001",
};
const pin = { latitude: 30.704649, longitude: 76.6689865 };

const noPin = run("createAddress", address);
assert.equal(noPin.status, 400, "create without a pin is refused");
assert.deepEqual(noPin.fields.sort(), ["latitude", "longitude"]);
assert.equal(run("createAddress", { ...address, ...pin }).status, "next", "create with a pin passes");
assert.equal(run("createAddress", { ...address, latitude: null, longitude: null }).status, 400, "a null pin is no pin");

assert.equal(run("updateAddress", { full_name: "New name" }).status, "next", "edit without touching the pin passes");
assert.equal(run("updateAddress", { latitude: "30.70464900", longitude: "76.66898650" }).status, "next", "pinning an old address passes (DB strings too)");
assert.equal(run("updateAddress", { latitude: null, longitude: null }).status, 400, "an edit can't remove the pin");
assert.equal(run("updateAddress", { latitude: 30.7 }).status, 400, "half a pin is refused");

console.log("addressPin.check: all assertions passed");
