import { Router } from 'express';
import * as c from '../controllers/review.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import * as v from '../validators/misc.validators.js';

const router = Router();

router.get('/product/:productId', validate({ params: v.productIdParams, query: v.reviewListQuery }), c.listForProduct);
router.get('/eligibility/:productId', protect, validate({ params: v.productIdParams }), c.eligibility);
router.post('/', protect, validate({ body: v.createReviewSchema }), c.create);
router.patch('/:id', protect, validate({ params: idParams, body: v.updateReviewSchema }), c.update);
router.delete('/:id', protect, validate({ params: idParams }), c.remove);

export default router;
