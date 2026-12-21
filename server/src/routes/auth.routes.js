import { Router } from 'express';
import * as c from '../controllers/auth.controller.js';
import { protect } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiters.js';
import { validate } from '../middleware/validate.js';
import * as v from '../validators/auth.validators.js';

const router = Router();

router.post('/register', authLimiter, validate({ body: v.registerSchema }), c.register);
router.post('/login', authLimiter, validate({ body: v.loginSchema }), c.login);
router.post('/logout', c.logout);
router.post('/forgot-password', authLimiter, validate({ body: v.forgotPasswordSchema }), c.forgotPassword);
router.post('/reset-password/:token', authLimiter, validate({ params: v.resetParams, body: v.resetPasswordSchema }), c.resetPassword);
router.post('/verify-email/:token', authLimiter, c.verifyEmail);
router.post('/resend-verification', protect, authLimiter, c.resendVerification);

router.get('/me', protect, c.me);
router.patch('/me', protect, validate({ body: v.updateMeSchema }), c.updateMe);
router.patch('/me/password', protect, validate({ body: v.changePasswordSchema }), c.changePassword);

router.get('/addresses', protect, c.listAddresses);
router.post('/addresses', protect, validate({ body: v.createAddressSchema }), c.addAddress);
router.patch('/addresses/:addressId', protect, validate({ params: v.addressParams, body: v.updateAddressSchema }), c.updateAddress);
router.delete('/addresses/:addressId', protect, validate({ params: v.addressParams }), c.deleteAddress);

export default router;
