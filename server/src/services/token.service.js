import jwt from 'jsonwebtoken';
import env from '../config/env.js';

export const COOKIE_NAME = 'token';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** JWT payload: { id, tv } — tv = user.tokenVersion (invalidates tokens on password change). */
export const signToken = (user) =>
  jwt.sign({ id: String(user._id), tv: user.tokenVersion ?? 0 }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRE });

export const verifyToken = (token) => jwt.verify(token, env.JWT_SECRET);

export const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProduction,
  sameSite: env.isProduction ? 'none' : 'strict',
  path: '/',
});

/** @param user document that includes tokenVersion (select '+tokenVersion'). */
export function setAuthCookie(res, user) {
  res.cookie(COOKIE_NAME, signToken(user), { ...cookieOptions(), maxAge: SEVEN_DAYS_MS });
}

export function clearAuthCookie(res) {
  res.cookie(COOKIE_NAME, '', { ...cookieOptions(), maxAge: 0, expires: new Date(0) });
}
