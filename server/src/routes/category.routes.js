import { Router } from 'express';
import * as c from '../controllers/category.controller.js';
import { authorize, optionalAuth, protect } from '../middleware/auth.js';
import { uploadCategoryImage, verifyImageContent } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import { createCategorySchema, updateCategorySchema } from '../validators/misc.validators.js';
import { idOrSlugParams } from '../validators/product.validators.js';

const router = Router();
const admin = [protect, authorize('admin')];

router.get('/', c.list);
router.get('/:idOrSlug', optionalAuth, validate({ params: idOrSlugParams }), c.getOne);
router.post('/', ...admin, validate({ body: createCategorySchema }), c.create);
router.patch('/:id', ...admin, validate({ params: idParams, body: updateCategorySchema }), c.update);
router.put('/:id/image', ...admin, validate({ params: idParams }), uploadCategoryImage, verifyImageContent, c.setImage);
router.delete('/:id', ...admin, validate({ params: idParams }), c.remove);

export default router;
