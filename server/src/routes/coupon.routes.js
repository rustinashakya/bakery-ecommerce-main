import { Router } from 'express';
import * as c from '../controllers/coupon.controller.js';
import { authorize, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import * as v from '../validators/misc.validators.js';

const router = Router();
const admin = [protect, authorize('admin')];

router.post('/validate', protect, validate({ body: v.validateCouponSchema }), c.validate);
router.get('/', ...admin, validate({ query: v.listCouponsQuery }), c.list);
router.post('/', ...admin, validate({ body: v.createCouponSchema }), c.create);
router.patch('/:id', ...admin, validate({ params: idParams, body: v.updateCouponSchema }), c.update);
router.delete('/:id', ...admin, validate({ params: idParams }), c.remove);

export default router;
