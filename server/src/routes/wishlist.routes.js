import { Router } from 'express';
import * as c from '../controllers/wishlist.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { productIdParams } from '../validators/misc.validators.js';

const router = Router();
router.use(protect);
router.get('/', c.list);
router.post('/:productId', validate({ params: productIdParams }), c.add);
router.delete('/:productId', validate({ params: productIdParams }), c.remove);

export default router;
