import { Router } from 'express';
import * as c from '../controllers/payment.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import * as v from '../validators/misc.validators.js';

// Stripe Checkout — /api/payments/stripe
const router = Router();

router.post('/initiate', protect, validate({ body: v.orderIdBody }), c.stripeInitiate);
// No auth: the server-side session lookup with our secret key is the proof of payment.
router.post('/verify', validate({ body: v.stripeVerifySchema }), c.stripeVerify);

export default router;
