import path from 'node:path';
import multer from 'multer';
import { ALLOWED_IMAGE_EXT, ALLOWED_IMAGE_MIME, MAX_PRODUCT_IMAGES, MAX_UPLOAD_BYTES } from '../config/business.js';
import AppError from '../utils/AppError.js';

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME.includes(file.mimetype) || !ALLOWED_IMAGE_EXT.includes(ext)) {
    return cb(new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Only JPEG, PNG and WEBP images are allowed'));
  }
  return cb(null, true);
};

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_PRODUCT_IMAGES },
  fileFilter,
});

/** Product images: field "images", 1–8 files. */
export const uploadProductImages = uploader.array('images', MAX_PRODUCT_IMAGES);
/** Category image: field "image", exactly one file. */
export const uploadCategoryImage = uploader.single('image');

/** Detect the real image type from magic bytes. Returns a MIME string or null. */
export function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Runs after multer: rejects any file whose content is not really JPEG/PNG/WEBP
 * (client MIME type and extension are not trusted) — before anything is sent to Cloudinary.
 */
export function verifyImageContent(req, res, next) {
  const files = [...(req.files || []), ...(req.file ? [req.file] : [])];
  const bad = files.find((f) => !ALLOWED_IMAGE_MIME.includes(sniffImageType(f.buffer)));
  if (bad) return next(new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Only JPEG, PNG and WEBP images are allowed'));
  return next();
}
