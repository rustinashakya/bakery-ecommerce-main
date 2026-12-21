import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { COOKIE_NAME, verifyToken } from '../services/token.service.js';

async function resolveUser(token) {
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch {
    throw new AppError(401, 'TOKEN_INVALID', 'Your session is invalid or has expired. Please log in again.');
  }
  const user = await User.findById(decoded.id).select('+tokenVersion');
  if (!user) throw new AppError(401, 'TOKEN_INVALID', 'Your session is invalid or has expired. Please log in again.');
  if (user.isTokenStale(decoded.tv)) {
    throw new AppError(401, 'TOKEN_INVALID', 'Password was changed recently. Please log in again.');
  }
  return user;
}

/** Requires a valid auth cookie; role is always loaded from the DB. */
export async function protect(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Please log in to continue');
    req.user = await resolveUser(token);
    next();
  } catch (err) {
    next(err);
  }
}

/** Populates req.user if a valid cookie exists; never fails. */
export async function optionalAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) {
    try {
      req.user = await resolveUser(token);
    } catch {
      req.user = undefined;
    }
  }
  next();
}

export const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
  }
  return next();
};

/** Customers must confirm their email before ordering. Use after protect. */
export function requireVerifiedEmail(req, res, next) {
  if (req.user.role === 'customer' && !req.user.isEmailVerified) {
    return next(new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please confirm your email before placing an order'));
  }
  return next();
}

export const isAdmin = (req) => req.user?.role === 'admin';
