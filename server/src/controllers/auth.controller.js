import * as authService from '../services/auth.service.js';
import { clearAuthCookie, setAuthCookie } from '../services/token.service.js';
import { sendSuccess } from '../utils/response.js';
import { serializeAddress, serializeUser } from '../utils/serializers.js';

export async function register(req, res) {
  const user = await authService.register(req.body);
  setAuthCookie(res, user);
  sendSuccess(res, { status: 201, message: 'Account created', data: { user: serializeUser(user) } });
}

export async function login(req, res) {
  const user = await authService.login(req.body);
  setAuthCookie(res, user);
  sendSuccess(res, { message: 'Logged in', data: { user: serializeUser(user) } });
}

export function logout(req, res) {
  clearAuthCookie(res);
  sendSuccess(res, { message: 'Logged out', data: null });
}

export function me(req, res) {
  sendSuccess(res, { data: { user: serializeUser(req.user) } });
}

export async function updateMe(req, res) {
  const user = await authService.updateProfile(req.user, req.body);
  sendSuccess(res, { message: 'Profile updated', data: { user: serializeUser(user) } });
}

export async function changePassword(req, res) {
  const user = await authService.changePassword(req.user._id, req.body);
  setAuthCookie(res, user);
  sendSuccess(res, { message: 'Password updated', data: null });
}

export async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body.email);
  sendSuccess(res, { message: 'If an account exists for that email, a reset link has been sent.', data: null });
}

export async function resetPassword(req, res) {
  const user = await authService.resetPassword(req.validatedParams.token, req.body.password);
  setAuthCookie(res, user);
  sendSuccess(res, { message: 'Password reset successful', data: { user: serializeUser(user) } });
}

export async function verifyEmail(req, res) {
  await authService.verifyEmail(req.params.token);
  sendSuccess(res, { message: 'Email verified', data: { verified: true } });
}

export async function resendVerification(req, res) {
  const sent = await authService.resendVerification(req.user._id);
  sendSuccess(res, { message: sent ? 'Verification email sent' : 'Your email is already verified', data: null });
}

const addresses = (list) => ({ addresses: list.map(serializeAddress) });

export function listAddresses(req, res) {
  sendSuccess(res, { data: addresses(req.user.addresses) });
}

export async function addAddress(req, res) {
  const list = await authService.addAddress(req.user, req.body);
  sendSuccess(res, { status: 201, message: 'Address added', data: addresses(list) });
}

export async function updateAddress(req, res) {
  const list = await authService.updateAddress(req.user, req.validatedParams.addressId, req.body);
  sendSuccess(res, { message: 'Address updated', data: addresses(list) });
}

export async function deleteAddress(req, res) {
  const list = await authService.deleteAddress(req.user, req.validatedParams.addressId);
  sendSuccess(res, { message: 'Address removed', data: addresses(list) });
}
