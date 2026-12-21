// Run: docker compose exec -T auth-service node defaultAddress.check.js
// Deleting the default address makes the newest one left the default; deleting another leaves the default alone;
// someone else's address is "not found". Throwaway user 6000000031, removed before and after.
import assert from "node:assert/strict";
import initializeModels from "./src/models/index.js";
import UserAddressService from "./src/modules/userAddress/userAddress.service.js";

const PHONE = "6000000031";
const db = await initializeModels();
const cleanup = async () => {
  await db.sequelize.query("delete from user_addresses where user_id in (select id from auth_users where phone = :p)", { replacements: { p: PHONE } });
  await db.sequelize.query("delete from auth_users where phone = :p", { replacements: { p: PHONE } });
};
const add = (userId, full_name, is_default = false) => UserAddressService.createAddress(userId, {
  address_type: "HOME", full_name, phone: PHONE, address_line_1: "1 Check Street",
  city: "Mohali", state: "Punjab", country: "India", postal_code: "160055", is_default,
});
const defaults = async (userId) =>
  (await UserAddressService.getUserAddresses(userId)).filter((a) => a.is_default).map((a) => a.full_name);

try {
  await cleanup();
  const user = await db.AuthUser.create({ phone: PHONE });
  const old = await add(user.id, "old");
  const home = await add(user.id, "home", true);
  const newest = await add(user.id, "newest");

  await assert.rejects(UserAddressService.deleteAddress(user.id + 1000000, home.id), { statusCode: 404 }, "a stranger can't delete it");
  await UserAddressService.deleteAddress(user.id, old.id);
  assert.deepEqual(await defaults(user.id), ["home"], "deleting another address keeps the default");
  await UserAddressService.deleteAddress(user.id, home.id);
  assert.deepEqual(await defaults(user.id), ["newest"], "deleting the default hands it to the newest left");
  await UserAddressService.deleteAddress(user.id, newest.id);
  assert.deepEqual(await UserAddressService.getUserAddresses(user.id), [], "the last one deletes cleanly");
  console.log("defaultAddress.check.js: ok");
} finally {
  await cleanup();
  await db.sequelize.close();
}
