import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { CartProvider } from './context/CartContext';
import { WishlistProvider } from './context/WishlistContext';
import CustomerLayout from './components/layout/CustomerLayout';
import ProtectedRoute from './routes/ProtectedRoute';
import AdminRoute from './routes/AdminRoute';
import GuestRoute from './routes/GuestRoute';
import { PageSpinner } from './components/ui/Spinner';

// Route-level code splitting (keeps the storefront entry chunk small; admin + recharts load on demand).
const Home = lazy(() => import('./pages/customer/Home'));
const Shop = lazy(() => import('./pages/customer/Shop'));
const ProductDetail = lazy(() => import('./pages/customer/ProductDetail'));
const Cart = lazy(() => import('./pages/customer/Cart'));
const Checkout = lazy(() => import('./pages/customer/Checkout'));
const OrderConfirmation = lazy(() => import('./pages/customer/OrderConfirmation'));
const EsewaPay = lazy(() => import('./pages/customer/EsewaPay'));
const EsewaSuccess = lazy(() => import('./pages/customer/EsewaSuccess'));
const EsewaFailure = lazy(() => import('./pages/customer/EsewaFailure'));
const KhaltiPay = lazy(() => import('./pages/customer/KhaltiPay'));
const KhaltiReturn = lazy(() => import('./pages/customer/KhaltiReturn'));
const StripePay = lazy(() => import('./pages/customer/StripePay'));
const StripeReturn = lazy(() => import('./pages/customer/StripeReturn'));
const Login = lazy(() => import('./pages/customer/Login'));
const Register = lazy(() => import('./pages/customer/Register'));
const ForgotPassword = lazy(() => import('./pages/customer/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/customer/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/customer/VerifyEmail'));
const NotFound = lazy(() => import('./pages/customer/NotFound'));
const AccountLayout = lazy(() => import('./pages/customer/account/AccountLayout'));
const Orders = lazy(() => import('./pages/customer/account/Orders'));
const OrderDetail = lazy(() => import('./pages/customer/account/OrderDetail'));
const Invoice = lazy(() => import('./pages/customer/account/Invoice'));
const Wishlist = lazy(() => import('./pages/customer/account/Wishlist'));
const Addresses = lazy(() => import('./pages/customer/account/Addresses'));
const Profile = lazy(() => import('./pages/customer/account/Profile'));

const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const Dashboard = lazy(() => import('./pages/admin/Dashboard'));
const AdminProducts = lazy(() => import('./pages/admin/Products'));
const AdminOrders = lazy(() => import('./pages/admin/Orders'));
const AdminCategories = lazy(() => import('./pages/admin/Categories'));
const AdminCoupons = lazy(() => import('./pages/admin/Coupons'));
const AdminCustomers = lazy(() => import('./pages/admin/Customers'));
const AdminReviews = lazy(() => import('./pages/admin/Reviews'));
const AdminSettings = lazy(() => import('./pages/admin/StoreSettings'));
const KitchenSlip = lazy(() => import('./pages/admin/KitchenSlip'));

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SettingsProvider>
        <AuthProvider>
          <CartProvider>
            <WishlistProvider>
              <Suspense fallback={<PageSpinner />}>
                <Routes>
                  {/* Split-screen auth pages (no site chrome) — guest only */}
                  <Route element={<GuestRoute />}>
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password/:token" element={<ResetPassword />} />
                  </Route>

                  {/* Email confirmation link — works signed in or out */}
                  <Route path="/verify-email/:token" element={<VerifyEmail />} />

                  {/* Printable invoice — no site chrome */}
                  <Route
                    path="/account/orders/:orderId/invoice"
                    element={
                      <ProtectedRoute>
                        <Invoice />
                      </ProtectedRoute>
                    }
                  />

                  <Route element={<CustomerLayout />}>
                    <Route index element={<Home />} />
                    <Route path="/shop" element={<Shop />} />
                    <Route path="/products/:slug" element={<ProductDetail />} />
                    <Route path="/cart" element={<Cart />} />
                    <Route path="/payment/esewa/success" element={<EsewaSuccess />} />
                    <Route path="/payment/esewa/failure" element={<EsewaFailure />} />
                    <Route path="/payment/khalti/return" element={<KhaltiReturn />} />
                    <Route path="/payment/stripe/return" element={<StripeReturn />} />

                    <Route element={<ProtectedRoute />}>
                      <Route path="/checkout" element={<Checkout />} />
                      <Route path="/order-confirmation/:orderId" element={<OrderConfirmation />} />
                      <Route path="/payment/esewa/pay/:orderId" element={<EsewaPay />} />
                      <Route path="/payment/khalti/pay/:orderId" element={<KhaltiPay />} />
                      <Route path="/payment/stripe/pay/:orderId" element={<StripePay />} />
                      <Route path="/account" element={<AccountLayout />}>
                        <Route index element={<Navigate to="/account/orders" replace />} />
                        <Route path="orders" element={<Orders />} />
                        <Route path="orders/:orderId" element={<OrderDetail />} />
                        <Route path="wishlist" element={<Wishlist />} />
                        <Route path="addresses" element={<Addresses />} />
                        <Route path="profile" element={<Profile />} />
                      </Route>
                    </Route>

                    <Route path="*" element={<NotFound />} />
                  </Route>

                  {/* Printable kitchen slip — admin only, no admin chrome (SPEC §17.8) */}
                  <Route
                    path="/admin/orders/:orderId/slip"
                    element={
                      <AdminRoute>
                        <KitchenSlip />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin"
                    element={
                      <AdminRoute>
                        <AdminLayout />
                      </AdminRoute>
                    }
                  >
                    <Route index element={<Dashboard />} />
                    <Route path="products" element={<AdminProducts />} />
                    <Route path="orders" element={<AdminOrders />} />
                    <Route path="categories" element={<AdminCategories />} />
                    <Route path="coupons" element={<AdminCoupons />} />
                    <Route path="customers" element={<AdminCustomers />} />
                    <Route path="reviews" element={<AdminReviews />} />
                    <Route path="settings" element={<AdminSettings />} />
                  </Route>
                </Routes>
              </Suspense>
            </WishlistProvider>
          </CartProvider>
        </AuthProvider>
        </SettingsProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
