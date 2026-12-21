// Products Import check. Stack must be running. Run: docker compose exec -T product-service node import.check.js
// Through the real gateway: a new product with 2 variants goes in INACTIVE, a product with an unknown category fails
// as a whole while the others apply, a second import updates by sku, and only the super admin may import.
// Deletes the products it created. Dev only.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const GATEWAY = "http://api-gateway:4000";
const token = (role) => jwt.sign({ user_id: 1, role }, env.JWT_SECRET, { expiresIn: "5m" });
const post = async (rows, auth = token("SUPER_ADMIN")) => {
  const res = await fetch(`${GATEWAY}/product/import`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth && { authorization: `Bearer ${auth}` }) },
    body: JSON.stringify({ rows }),
  });
  const body = await res.json();
  return { status: res.status, data: body.data, message: body.message };
};

const db = await initializeModels();
const tag = `import-check-${Date.now()}`;
const slugs = [`${tag}-a`, `${tag}-b`];

const [category, brand, type, unit] = await Promise.all([
  db.Category.findOne(), db.Brand.findOne(), db.ProductType.findOne(), db.MeasurementUnit.findOne(),
]);
assert(category && brand && type && unit, "needs a category, brand, product type and unit");

const row = (slug, sku, extra = {}) => ({
  slug, name: `${slug} name`, short_description: "check", category: category.name, brand: brand.name,
  product_type: type.name, sku, quantity: "1", unit: unit.code, price: "10", mrp: "12", variant_status: "ACTIVE", ...extra,
});

try {
  const rows = [
    row(slugs[0], `${tag}-a1`),
    row(slugs[0], `${tag}-a2`, { quantity: "2", price: "18", mrp: "20" }),
    row(slugs[1], `${tag}-b1`, { category: `${tag}-no-such-category` }),
    row(slugs[1], `${tag}-b2`),
  ];
  assert.equal((await post(rows, null)).status, 401, "no token");
  assert.equal((await post(rows, token("ADMIN"))).status, 403, "store manager can't import");
  assert.equal((await post(rows, token("OPS_STAFF"))).status, 403, "ops staff can't import");
  assert.equal((await post([{ ...rows[0], catgory: "x" }])).status, 400, "unknown column refused");
  assert.equal((await post(Array(2001).fill(rows[0]))).status, 400, "more than 2000 rows refused");

  const first = await post(rows);
  assert.equal(first.status, 200, first.message);
  const { errors, ...counts } = first.data;
  assert.deepEqual(counts, { productsCreated: 1, productsUpdated: 0, variantsCreated: 2, variantsUpdated: 0, failedRows: 2 });
  assert.deepEqual(errors.map((e) => [e.row, e.sku]), [[4, `${tag}-b1`], [5, `${tag}-b2`]], "both rows of the bad product reported");
  assert.match(errors[0].message, /Unknown category/);
  assert.match(errors[1].message, /Not applied: row 4/);

  const a = await db.Product.findOne({ where: { slug: slugs[0] }, include: [{ association: "variants" }] });
  assert.equal(a.status, "INACTIVE", "a new product is INACTIVE");
  assert.equal(a.variants.length, 2);
  assert.equal(await db.Product.count({ where: { slug: slugs[1] } }), 0, "the failed product is not there at all");

  // Update by sku: a1 gets a new price, a new sku a3 is added, a2 is not in the file and stays as it was.
  const second = await post([
    { slug: slugs[0], sku: `${tag}-a1`, price: "11", description: "updated" },
    row(slugs[0], `${tag}-a3`, { name: "" }),
  ]);
  assert.equal(second.status, 200, second.message);
  assert.deepEqual(second.data, { productsCreated: 0, productsUpdated: 1, variantsCreated: 1, variantsUpdated: 1, failedRows: 0, errors: [] });
  const after = await db.Product.findOne({ where: { slug: slugs[0] }, include: [{ association: "variants" }] });
  const bySku = Object.fromEntries(after.variants.map((v) => [v.sku, v]));
  assert.equal(bySku[`${tag}-a1`].price, 11, "price updated");
  assert.equal(bySku[`${tag}-a1`].mrp, 12, "blank cell left as is");
  assert.equal(bySku[`${tag}-a2`].price, 18, "row not in the file untouched");
  assert(bySku[`${tag}-a3`], "new sku added to the product");
  assert.equal(after.description, "updated");
  assert.equal(after.name, `${slugs[0]} name`, "name kept");
  assert.equal(after.status, "INACTIVE", "an update doesn't switch selling on");

  const bad = await post([{ slug: slugs[0], sku: `${tag}-a1`, price: "50" }]);
  assert.equal(bad.data.failedRows, 1, "price above the stored MRP refused");
  assert.match(bad.data.errors[0].message, /MRP/);

  console.log("import.check.js: ok");
} finally {
  await db.Product.destroy({ where: { slug: slugs } }); // variants go with it (ON DELETE CASCADE)
  await db.sequelize.close();
}
