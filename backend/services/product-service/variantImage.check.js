// Variant picture check. Stack must be running. Run: docker compose exec -T product-service node variantImage.check.js
// Through the real gateway, variants/by-ids (cart lines, order items) answers the pack's primary picture, else the
// product's, else null. Deletes what it made. Dev only.
import assert from "node:assert/strict";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const imageOf = async (variantId) => {
  const res = await fetch("http://api-gateway:4000/product-variant/variants/by-ids", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ variantIds: [variantId] }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  return body.data[0].image;
};

const db = await initializeModels();
const tag = `imgchk${Date.now()}`;
const [brand, type, unit, category] = await Promise.all([db.Brand.findOne(), db.ProductType.findOne(), db.MeasurementUnit.findOne(), db.Category.findOne()]);
let product;

try {
  product = await db.Product.create({
    name: `${tag} apple`, slug: tag, short_description: "check", status: "ACTIVE",
    category_id: category.id, brand_id: brand.id, product_type_id: type.id,
  });
  const variant = await db.ProductVariant.create({
    product_id: product.id, sku: tag.toUpperCase(), quantity: 1, measurement_unit_id: unit.id, price: 10, mrp: 10, status: "ACTIVE",
  });
  assert.equal(await imageOf(variant.id), null, "no pictures at all");

  await db.ProductImage.create({ product_id: product.id, image_url: "https://x/product.png" });
  assert.equal(await imageOf(variant.id), "https://x/product.png", "falls back to the product's picture");

  await db.ProductImage.bulkCreate([
    { product_id: product.id, variant_id: variant.id, image_url: "https://x/second.png", sort_order: 2 },
    { product_id: product.id, variant_id: variant.id, image_url: "https://x/first.png", sort_order: 1 },
  ]);
  assert.equal(await imageOf(variant.id), "https://x/first.png", "the pack's own, first by sort_order");

  await db.ProductImage.create({ product_id: product.id, variant_id: variant.id, image_url: "https://x/primary.png", sort_order: 9, is_primary: true });
  assert.equal(await imageOf(variant.id), "https://x/primary.png", "the primary one wins");

  console.log("variant image check passed");
} finally {
  if (product) {
    await db.ProductImage.destroy({ where: { product_id: product.id }, force: true });
    await db.ProductVariant.destroy({ where: { product_id: product.id }, force: true });
    await product.destroy({ force: true });
  }
  await db.sequelize.close();
}
