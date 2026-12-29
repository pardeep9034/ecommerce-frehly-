// Image upload check. Stack must be running. Run: docker compose exec -T product-service node upload.check.js
// Goes through the real gateway: upload rules (type by magic bytes, 5 MB, super admin only), the stored file comes
// back as WebP <= 1200 px with a year's immutable cache, and deleting a product image removes its file. Dev only.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { env } from "./src/config/env.js";
import initializeModels from "./src/models/index.js";
import { removeHostedImage } from "./src/utils/imageStorage.js";

assert.notEqual(env.NODE_ENV, "production", "dev only");

const GATEWAY = "http://api-gateway:4000"; // the same gateway the browser reaches as 127.0.0.1:4000
const token = (role) => jwt.sign({ user_id: 1, role }, env.JWT_SECRET, { expiresIn: "5m" });
const superAdmin = token("SUPER_ADMIN");

const upload = async (bytes, type, auth = superAdmin) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), "x");
  const res = await fetch(`${GATEWAY}/product-image/upload`, {
    method: "POST",
    body: form,
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
// The public URL is IMAGE_PUBLIC_URL (the host's address); from inside Docker the gateway is api-gateway:4000.
const viaGateway = (url) => fetch(`${GATEWAY}${new URL(url).pathname}`);

const png = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#4caf50" } }).png().toBuffer();
const db = await initializeModels();
let imageId;
let url;

try {
  assert.equal((await upload(png, "image/png", null)).status, 401, "no token");
  // A big file refused before it is read: every try must get the 401, and the gateway must survive it.
  const unread = Buffer.alloc(3_000_000);
  for (let i = 0; i < 10; i++) assert.equal((await upload(unread, "image/png", null)).status, 401, "big refused upload");
  assert.equal((await upload(png, "image/png", token("ADMIN"))).status, 403, "store manager can't upload");
  assert.equal((await upload(png, "image/png", token("OPS_STAFF"))).status, 403, "ops staff can't upload");
  // Matched on the message: sharp would refuse this too (415), but later, after the bytes reached the decoder.
  const text = await upload(Buffer.from("not an image at all"), "image/png");
  assert.deepEqual([text.status, text.body.message], [415, "File content does not match its type"], "magic bytes: text sent as PNG");
  assert.equal((await upload(png, "image/gif")).status, 415, "GIF is not allowed");
  const big = Buffer.concat([png.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024)]); // PNG header, over 5 MB
  assert.equal((await upload(big, "image/png")).status, 413, "over 5 MB");
  assert.equal((await upload(png.subarray(0, 64), "image/png")).status, 415, "PNG header with a broken body");

  const ok = await upload(png, "image/png");
  assert.equal(ok.status, 201, ok.body.message);
  url = ok.body.data.url;
  assert.match(url, /^http.+\/product-image\/files\/[a-f0-9]{32}\.webp$/, "public URL");

  const res = await viaGateway(url);
  assert.equal(res.status, 200, "served through the gateway");
  assert.equal(res.headers.get("content-type"), "image/webp");
  assert.equal(res.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
  const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 1200, 800], "WebP, longer side 1200");

  assert.equal((await fetch(`${GATEWAY}/product-image/files/..%2f..%2fpackage.json`)).status, 404, "no path traversal");
  assert.equal((await fetch(`${GATEWAY}/product-image/files/${"0".repeat(32)}.webp`)).status, 404, "unknown file");

  // Attach it to a product, delete the image row: the file goes too.
  const product = await db.Product.findOne({ attributes: ["id"] });
  assert(product, "needs one product in the catalog");
  const added = await fetch(`${GATEWAY}/product-image`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ product_id: product.id, image_url: url, alt_text: "upload.check" }),
  }).then((r) => r.json());
  imageId = added.data?.id;
  assert(imageId, added.message);
  const removed = await fetch(`${GATEWAY}/product-image/${imageId}`, {
    method: "DELETE",
    headers: { "content-type": "application/json", authorization: `Bearer ${superAdmin}` },
    body: JSON.stringify({ id: imageId }),
  });
  assert.equal(removed.status, 200, "image row deleted");
  imageId = null;
  assert.equal((await viaGateway(url)).status, 404, "its file is gone");

  console.log("upload.check.js: ok");
} finally {
  if (imageId) await db.ProductImage.destroy({ where: { id: imageId } });
  if (url) await removeHostedImage(url); // no-op once the delete above removed it
  await db.sequelize.close();
}
