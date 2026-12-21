import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import Header from './Header';
import AnnouncementBar from './AnnouncementBar';
import VerifyEmailBar from './VerifyEmailBar';
import Footer from './Footer';
import CartDrawer from '../cart/CartDrawer';
import ScrollToTop from './ScrollToTop';
import { PageSpinner } from '../ui/Spinner';

export default function CustomerLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <AnnouncementBar />
      <VerifyEmailBar />
      <Header />
      <main id="main" className="flex-1">
        <Suspense fallback={<PageSpinner />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      <CartDrawer />
    </div>
  );
}
