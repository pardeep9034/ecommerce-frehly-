import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { env } from "../config/env.js";
import logger from "./Logger.js";
import AppError from "./AppError.js";

// Product images and brand logos on a directory (a Docker volume). Public: no encryption; app.js serves IMAGE_DIR
// under /product-image/files with a one-year immutable cache (every name is new, a file never changes).
// ponytail: local disk. Swap the writeFile/rm below (and the static route) for S3 + a CDN if the service ever runs on more than one host.
export const IMAGE_DIR = path.resolve(env.IMAGE_DIR);
const NAME = /^[a-f0-9]{32}\.webp$/;
const MAX_SIDE = 1200;

// Re-encodes the upload (EXIF rotation applied, metadata dropped) as WebP, at most 1200 px on the longer side,
// never upscaled. Returns the public URL. limitInputPixels stops a small file that decodes to a huge bitmap.
export const saveImage = async (buffer) => {
  const webp = await sharp(buffer, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()
    .catch(() => {
      throw new AppError("The image could not be read", 415); // right header, broken or oversized body
    });
  const name = `${crypto.randomBytes(16).toString("hex")}.webp`;
  await fs.mkdir(IMAGE_DIR, { recursive: true });
  await fs.writeFile(path.join(IMAGE_DIR, name), webp);
  return `${env.IMAGE_PUBLIC_URL}/${name}`;
};

// Deletes the file behind a URL we handed out. Any other URL (pasted from elsewhere) is left alone. Best effort:
// the database change has already happened, so a failure is only logged.
export const removeHostedImage = async (url) => {
  const prefix = `${env.IMAGE_PUBLIC_URL}/`;
  const name = typeof url === "string" && url.startsWith(prefix) ? url.slice(prefix.length) : null;
  if (!name || !NAME.test(name)) return;
  try {
    await fs.rm(path.join(IMAGE_DIR, name), { force: true });
  } catch (error) {
    logger.warn(`Could not remove image ${name}: ${error.message}`);
  }
};
