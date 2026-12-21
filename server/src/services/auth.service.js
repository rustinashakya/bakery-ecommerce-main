import { EMAIL_VERIFY_RESEND_GAP_MS, EMAIL_VERIFY_TTL_MS, MAX_ADDRESSES } from '../config/business.js';
import User, { createEmailVerifyToken, hashResetToken } from '../models/User.js';
import AppError from '../utils/AppError.js';
import { getSettings } from './settings.service.js';
import { notify } from './email.service.js';

export async function register({ name, email, password, phone }) {
  if (await User.exists({ email })) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  const link = createEmailVerifyToken();
  let user;
  try {
    user = await User.create({ name, email, password, ...(phone ? { phone } : {}), role: 'customer', ...link.fields });
  } catch (err) {
    if (err?.code === 11000) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    throw err;
  }
  notify.emailVerification(user, link.raw);
  return user;
}

/** Single use: the token is matched and removed in one atomic update. */
export async function verifyEmail(rawToken) {
  // A malformed (e.g. truncated) link gets the same error as an unknown one.
  const user = /^[a-f\d]{64}$/i.test(rawToken) && await User.findOneAndUpdate(
    { emailVerifyToken: hashResetToken(rawToken), emailVerifyExpires: { $gt: new Date() } },
    { $set: { isEmailVerified: true }, $unset: { emailVerifyToken: 1, emailVerifyExpires: 1 } },
  );
  if (!user) throw new AppError(400, 'VERIFY_TOKEN_INVALID', 'Verification link is invalid or has expired');
}

/** Replaces the user's link and emails the new one. Returns false (no email) if already verified. */
export async function resendVerification(userId) {
  const link = createEmailVerifyToken();
  // A link's age is known from its expiry; the check is part of the update so parallel requests send one email.
  const newestAllowed = new Date(Date.now() + EMAIL_VERIFY_TTL_MS - EMAIL_VERIFY_RESEND_GAP_MS);
  const user = await User.findOneAndUpdate(
    {
      _id: userId,
      isEmailVerified: { $ne: true },
      $or: [{ emailVerifyExpires: null }, { emailVerifyExpires: { $lte: newestAllowed } }],
    },
    { $set: link.fields },
    { returnDocument: 'after' },
  );
  if (user) {
    notify.emailVerification(user, link.raw);
    return true;
  }
  if (await User.exists({ _id: userId, isEmailVerified: true })) return false;
  throw new AppError(429, 'RATE_LIMITED', 'Please wait a minute before requesting another email.');
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  return User.findById(user._id).select('+tokenVersion');
}

export async function updateProfile(user, { name, phone }) {
  if (name !== undefined) user.name = name;
  if (phone !== undefined) user.phone = phone === '' ? undefined : phone;
  await user.save();
  return user;
}

export async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+password +tokenVersion');
  if (!user || !(await user.comparePassword(currentPassword))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
  }
  user.password = newPassword;
  await user.save();
  return user;
}

export async function forgotPassword(email) {
  const user = await User.findOne({ email });
  if (!user) return;
  const raw = user.createPasswordResetToken();
  await user.save({ validateModifiedOnly: true });
  notify.passwordReset(user, raw);
}

export async function resetPassword(rawToken, password) {
  const user = await User.findOne({
    passwordResetToken: hashResetToken(rawToken),
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetToken +passwordResetExpires +tokenVersion +emailVerifyToken +emailVerifyExpires');
  if (!user) throw new AppError(400, 'RESET_TOKEN_INVALID', 'Reset link is invalid or has expired');
  user.password = password;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  // The reset link was sent to this address, so using it proves the inbox is theirs.
  user.isEmailVerified = true;
  user.emailVerifyToken = undefined;
  user.emailVerifyExpires = undefined;
  await user.save();
  return User.findById(user._id).select('+tokenVersion');
}

// ---------- Addresses (SPEC US-A6) ----------
/** City must be currently serviceable (SPEC §17.4); returns the canonical spelling from settings. */
async function serviceableCity(city) {
  const settings = await getSettings();
  const match = (settings.serviceableCities || []).find((c) => c.toLowerCase() === String(city).trim().toLowerCase());
  if (!match) {
    const list = settings.serviceableCities || [];
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', [
      { field: 'city', message: list.length ? `We currently deliver only to ${list.join(', ')}` : 'Delivery is currently unavailable' },
    ]);
  }
  return match;
}

const ensureOneDefault = (user) => {
  if (user.addresses.length && !user.addresses.some((a) => a.isDefault)) user.addresses[0].isDefault = true;
};

export async function addAddress(user, data) {
  if (user.addresses.length >= MAX_ADDRESSES) {
    throw new AppError(400, 'ADDRESS_LIMIT', `You can save at most ${MAX_ADDRESSES} addresses`);
  }
  const city = await serviceableCity(data.city);
  const makeDefault = data.isDefault || user.addresses.length === 0;
  if (makeDefault) user.addresses.forEach((a) => { a.isDefault = false; });
  user.addresses.push({ ...data, city, isDefault: makeDefault });
  await user.save();
  return user.addresses;
}

export async function updateAddress(user, addressId, data) {
  const addr = user.addresses.id(addressId);
  if (!addr) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
  const { isDefault, ...rest } = data;
  if (rest.city !== undefined) rest.city = await serviceableCity(rest.city);
  Object.entries(rest).forEach(([k, v]) => { if (v !== undefined) addr[k] = v; });
  if (isDefault === true) {
    user.addresses.forEach((a) => { a.isDefault = String(a._id) === String(addr._id); });
  } else if (isDefault === false && addr.isDefault) {
    const other = user.addresses.find((a) => String(a._id) !== String(addr._id));
    if (other) {
      addr.isDefault = false;
      other.isDefault = true;
    }
  }
  ensureOneDefault(user);
  await user.save();
  return user.addresses;
}

export async function deleteAddress(user, addressId) {
  const addr = user.addresses.id(addressId);
  if (!addr) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
  addr.deleteOne();
  ensureOneDefault(user);
  await user.save();
  return user.addresses;
}
