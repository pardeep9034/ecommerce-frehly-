import multer from "multer";
import AppError from "../utils/AppError.js";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"];

const startsWith = (buffer, bytes, at = 0) => buffer.length >= at + bytes.length && bytes.every((byte, i) => buffer[at + i] === byte);

export const detectMime = (buffer) => {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) && startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp"; // RIFF....WEBP
  return null;
};

// One image in the "file" field, held in memory (5 MB cap) so it can be checked before it is processed.
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (req, file, cb) =>
    ALLOWED_MIMES.includes(file.mimetype) ? cb(null, true) : cb(new AppError("Only JPEG, PNG or WebP images are allowed", 415)),
}).single("file");

const uploadImage = (req, res, next) =>
  parser(req, res, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") return next(new AppError("Image must be 5 MB or smaller", 413));
      return next(error instanceof AppError ? error : new AppError("Invalid upload", 400));
    }
    if (!req.file) return next(new AppError("An image file is required", 400));
    // The declared type is the client's word; the file's first bytes are the proof (an .exe renamed .png ends here).
    if (detectMime(req.file.buffer) !== req.file.mimetype) {
      return next(new AppError("File content does not match its type", 415));
    }
    next();
  });

export default uploadImage;
