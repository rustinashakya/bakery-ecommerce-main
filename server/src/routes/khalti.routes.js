import { Router } from 'express';
import * as c from '../controllers/payment.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import * as v from '../validators/misc.validators.js';

// Khalti KPG-2 (v1.3) — /api/payments/khalti
const router = Router();

router.post('/initiate', protect, validate({ body: v.orderIdBody }), c.khaltiInitiate);
// No auth: the server-side lookup with our secret key is the proof of payment.
router.post('/verify', validate({ body: v.khaltiVerifySchema }), c.khaltiVerify);

export default router;
