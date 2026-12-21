import { Router } from 'express';
import * as c from '../controllers/admin.controller.js';
import * as orders from '../controllers/order.controller.js';
import * as settings from '../controllers/settings.controller.js';
import * as reviews from '../controllers/review.controller.js';
import { authorize, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import * as v from '../validators/misc.validators.js';
import { settingsPatchSchema } from '../validators/settings.validators.js';
import { adminListProductsQuery } from '../validators/product.validators.js';

const router = Router();
router.use(protect, authorize('admin'));

router.get('/stats', validate({ query: v.statsQuery }), c.stats);
router.get('/products', validate({ query: adminListProductsQuery }), c.products);
router.get('/categories', c.categories);
router.get('/orders', validate({ query: v.adminOrdersQuery }), c.orders);
router.patch('/orders/:id/status', validate({ params: idParams, body: v.adminStatusSchema }), orders.adminUpdateStatus);
router.patch('/orders/:id/mark-paid', validate({ params: idParams }), orders.adminMarkPaid);
router.patch('/orders/:id/mark-refunded', validate({ params: idParams, body: v.refundSchema }), orders.adminMarkRefunded);
router.get('/customers', validate({ query: v.customersQuery }), c.customers);
router.get('/customers/:id', validate({ params: idParams }), c.customer);
router.get('/reviews', validate({ query: v.adminReviewsQuery }), reviews.adminList);
router.patch('/reviews/:id/visibility', validate({ params: idParams, body: v.visibilitySchema }), reviews.adminVisibility);
router.delete('/reviews/:id', validate({ params: idParams }), reviews.remove);
router.get('/settings', settings.getAdmin);
router.put('/settings', validate({ body: settingsPatchSchema }), settings.update);

export default router;
