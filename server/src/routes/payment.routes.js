import { Router } from 'express';
import * as c from '../controllers/payment.controller.js';
import { optionalAuth, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import * as v from '../validators/misc.validators.js';

const router = Router();

router.post('/initiate', protect, validate({ body: v.orderIdBody }), c.initiate);
router.post('/verify', optionalAuth, validate({ body: v.verifySchema }), c.verify);
router.post('/failure', protect, validate({ body: v.orderIdBody }), c.failure);
router.get('/gateway-status', validate({ query: v.gatewayStatusQuery }), c.gatewayStatus);
router.post('/status/:orderId', protect, validate({ params: v.orderIdParams }), c.status);

export default router;
