import { Router } from 'express';
import mongoose from 'mongoose';
import * as settingsController from '../controllers/settings.controller.js';
import { attachSettings } from '../middleware/settings.js';
import { sendSuccess } from '../utils/response.js';
import adminRoutes from './admin.routes.js';
import authRoutes from './auth.routes.js';
import cartRoutes from './cart.routes.js';
import categoryRoutes from './category.routes.js';
import couponRoutes from './coupon.routes.js';
import orderRoutes from './order.routes.js';
import khaltiRoutes from './khalti.routes.js';
import paymentRoutes from './payment.routes.js';
import productRoutes from './product.routes.js';
import reviewRoutes from './review.routes.js';
import stripeRoutes from './stripe.routes.js';
import wishlistRoutes from './wishlist.routes.js';

const router = Router();

router.get('/health', (req, res) =>
  sendSuccess(res, {
    data: {
      status: 'ok',
      uptime: Number(process.uptime().toFixed(2)),
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    },
  }),
);

// Every route below reads the (cached) StoreSettings once per request → req.settings.
router.use(attachSettings);
router.get('/settings', settingsController.getPublic);

router.use('/auth', authRoutes);
router.use('/products', productRoutes);
router.use('/categories', categoryRoutes);
router.use('/cart', cartRoutes);
router.use('/wishlist', wishlistRoutes);
router.use('/coupons', couponRoutes);
router.use('/orders', orderRoutes);
router.use('/reviews', reviewRoutes);
router.use('/payments/esewa', paymentRoutes);
router.use('/payments/khalti', khaltiRoutes);
router.use('/payments/stripe', stripeRoutes);
router.use('/admin', adminRoutes);

export default router;
