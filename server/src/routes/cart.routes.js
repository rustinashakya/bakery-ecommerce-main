import { Router } from 'express';
import * as c from '../controllers/cart.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import * as v from '../validators/misc.validators.js';

const router = Router();

router.post('/quote', validate({ body: v.quoteSchema }), c.quote);

router.use(protect);
router.get('/', validate({ query: v.fulfillmentQuery }), c.getCart);
router.delete('/', c.clear);
router.post('/items', validate({ body: v.cartLineSchema }), c.addItem);
router.patch('/items/:itemId', validate({ params: v.itemParams, body: v.quantitySchema }), c.updateItem);
router.delete('/items/:itemId', validate({ params: v.itemParams }), c.removeItem);
router.post('/coupon', validate({ body: v.couponCodeSchema }), c.applyCoupon);
router.delete('/coupon', c.removeCoupon);
router.post('/merge', validate({ body: v.mergeSchema }), c.merge);

export default router;
