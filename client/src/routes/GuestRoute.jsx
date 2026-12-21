import { Navigate, Outlet, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PageSpinner } from '../components/ui/Spinner';
import { safeRedirect } from '../utils/format';

/** Login / register / password pages: signed-in users are sent on to ?redirect= (or home). */
export default function GuestRoute({ children }) {
  const { user, status } = useAuth();
  const [params] = useSearchParams();
  if (status === 'loading') return <PageSpinner />;
  if (user) {
    const fallback = user.role === 'admin' ? '/admin' : '/';
    return <Navigate to={safeRedirect(params.get('redirect'), fallback)} replace />;
  }
  return children ?? <Outlet />;
}
