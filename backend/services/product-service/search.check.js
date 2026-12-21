// Shop search check. Stack must be running. Run: docker compose exec -T product-service node search.check.js
// Through the real gateway: the storefront list finds a product by its own, its category's or its brand's name,
// filters by category_id, survives a quote in the search, and comes back gzipped. Deletes what it made. Dev only.
import assert from "node:assert/strict";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const GATEWAY = "http://api-gateway:4000";
const list = async (params) => {
  const res = await fetch(`${GATEWAY}/product?${new URLSearchParams({ storefront: "true", limit: "200", ...params })}`, {
    headers: { "accept-encoding": "gzip" },
  });
  const body = await res.json();
  return { status: res.status, encoding: res.headers.get("content-encoding"), names: (body.data?.products || []).map((p) => p.name) };
};

const db = await initializeModels();
const tag = `srchk${Date.now()}`;
const type = await db.ProductType.findOne();
let category, brand, product;

try {
  category = await db.Category.create({ name: `${tag} Fruitz`, slug: `${tag}-cat`, image_url: "x.png" });
  brand = await db.Brand.create({ name: `${tag} Brandz`, slug: `${tag}-brand`, logo_url: "x.png" });
  product = await db.Product.create({
    name: `${tag} apple`, slug: `${tag}-apple`, short_description: "check", status: "ACTIVE",
    category_id: category.id, brand_id: brand.id, product_type_id: type.id,
  });
  const name = product.name;

  assert.ok((await list({ search: `${tag} apple` })).names.includes(name), "found by its own name");
  assert.ok((await list({ search: `${tag} fruitz` })).names.includes(name), "found by its category's name");
  assert.ok((await list({ search: `${tag} brandz` })).names.includes(name), "found by its brand's name");
  assert.deepEqual((await list({ category_id: String(category.id) })).names, [name], "category_id: only that category");
  assert.equal((await list({ search: "o'brien" })).status, 200, "a quote in the search is just text");

  const all = await list({});
  assert.equal(all.status, 200);
  assert.equal(all.encoding, "gzip", "the gateway gzips API responses");

  console.log("search.check.js: ok");
} catch (error) {
  console.error("search.check.js: FAILED", error.message);
  process.exitCode = 1;
} finally {
  await product?.destroy({ force: true });
  await brand?.destroy({ force: true });
  await category?.destroy({ force: true });
  await db.sequelize.close();
}
