import { Router } from 'express';
import * as c from '../controllers/order.controller.js';
import { protect, requireVerifiedEmail } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import * as v from '../validators/misc.validators.js';

const router = Router();
router.use(protect);

// Static paths before /:id (API_CONTRACT §15 ordering note)
router.get('/slots', validate({ query: v.slotsQuery }), c.slots);
router.get('/my', validate({ query: v.myOrdersQuery }), c.myOrders);
router.post('/', requireVerifiedEmail, validate({ body: v.createOrderSchema }), c.create);
router.get('/:id', validate({ params: idParams }), c.getOne);
router.patch('/:id/cancel', validate({ params: idParams, body: v.cancelOrderSchema }), c.cancel);
router.post('/:id/reorder', validate({ params: idParams }), c.reorder);
router.post('/:id/switch-to-cod', validate({ params: idParams }), c.switchToCod);

export default router;
