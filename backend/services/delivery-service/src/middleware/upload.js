import multer from "multer";
import AppError from "../utils/AppError.js";
import { ALLOWED_MIMES, MAX_FILE_BYTES, detectMime } from "../modules/partnerApplication/partnerApplicationRules.js";

// One file in the "file" field, held in memory (5 MB cap) so it can be checked before it touches the disk.
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  fileFilter: (req, file, cb) =>
    ALLOWED_MIMES.includes(file.mimetype) ? cb(null, true) : cb(new AppError("Only JPEG, PNG or PDF files are allowed", 415)),
}).single("file");

// A file upload can be refused before anyone reads it (rate limit, no token, wrong role). Replying right away closes
// the gateway's connection while it is still sending, so the caller gets a broken pipe instead of the answer: read
// the rest first. Mounted on the app, so every upload route and every refusal is covered.
export const readBodyFirst = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  const reply = res.json.bind(res);
  res.json = (body) => {
    if (req.complete) return reply(body);
    req.once("end", () => reply(body)).resume();
    return res;
  };
  next();
};

const uploadDocument = (req, res, next) =>
  parser(req, res, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") return next(new AppError("File must be 5 MB or smaller", 413));
      return next(error instanceof AppError ? error : new AppError("Invalid upload", 400));
    }
    if (!req.file) return next(new AppError("A file is required", 400));
    // The declared type is the client's word; the file's first bytes are the proof (an .exe renamed .jpg ends here).
    if (detectMime(req.file.buffer) !== req.file.mimetype) {
      return next(new AppError("File content does not match its type", 415));
    }
    next();
  });

export default uploadDocument;
