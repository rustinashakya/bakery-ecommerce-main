import mongoose from 'mongoose';
import multer from 'multer';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';

export function notFound(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

function normalise(err) {
  if (err instanceof AppError) return err;

  if (err?.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'Malformed JSON body');
  if (err?.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'FILE_TOO_LARGE', 'Each image must be 5 MB or smaller');
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return new AppError(400, 'TOO_MANY_FILES', 'Too many files or unexpected file field');
    }
    return new AppError(400, 'VALIDATION_ERROR', err.message);
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, 'INVALID_ID', 'Invalid id', [{ field: err.path, message: 'Invalid id' }]);
  }
  if (err?.code === 11000) {
    const key = Object.keys(err.keyValue || err.keyPattern || {})[0] || 'unknown';
    return new AppError(409, 'DUPLICATE_KEY', 'A record with that value already exists', [{ field: key }]);
  }
  if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
    return new AppError(401, 'TOKEN_INVALID', 'Your session is invalid or has expired. Please log in again.');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const appErr = normalise(err);
  const status = appErr?.statusCode || 500;
  const body = {
    success: false,
    error: appErr
      ? { code: appErr.code, message: appErr.message, ...(appErr.details ? { details: appErr.details } : {}) }
      : { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
  };
  if (!env.isProduction && !appErr && err?.stack) body.error.stack = err.stack;
  if (status >= 500 && !env.isTest) {
    // eslint-disable-next-line no-console
    console.error('[error]', err?.message || err);
  }
  if (res.headersSent) return next(err);
  return res.status(status).json(body);
}
