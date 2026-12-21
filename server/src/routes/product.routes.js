import { Router } from 'express';
import * as c from '../controllers/product.controller.js';
import { authorize, optionalAuth, protect } from '../middleware/auth.js';
import { uploadProductImages, verifyImageContent } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import * as v from '../validators/product.validators.js';

const router = Router();
const admin = [protect, authorize('admin')];

router.get('/', validate({ query: v.listProductsQuery }), c.list);
router.get('/:idOrSlug', optionalAuth, validate({ params: v.idOrSlugParams }), c.getOne);

router.post('/', ...admin, validate({ body: v.createProductSchema }), c.create);
router.patch('/:id/images/order', ...admin, validate({ params: idParams, body: v.reorderImagesSchema }), c.reorderImages);
router.post('/:id/images', ...admin, validate({ params: idParams }), uploadProductImages, verifyImageContent, validate({ body: v.uploadMetaSchema }), c.uploadImages);
router.delete('/:id/images/:imageId', ...admin, validate({ params: v.imageParams }), c.removeImage);
router.patch('/:id/stock', ...admin, validate({ params: idParams, body: v.stockSchema }), c.setStock);
router.patch('/:id/restore', ...admin, validate({ params: idParams }), c.restore);
router.patch('/:id/toggles', ...admin, validate({ params: idParams, body: v.togglesSchema }), c.setToggles);
router.patch('/:id', ...admin, validate({ params: idParams, body: v.updateProductSchema }), c.update);
router.delete('/:id', ...admin, validate({ params: idParams }), c.remove);

export default router;
