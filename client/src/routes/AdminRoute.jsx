import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PageSpinner } from '../components/ui/Spinner';

/** role === 'admin' only (from GET /auth/me). The server still enforces 403 on every admin endpoint. */
export default function AdminRoute({ children }) {
  const { user, status } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const denied = status === 'ready' && user && user.role !== 'admin';

  useEffect(() => {
    if (denied) toast.error('That area is for bakery staff only.');
  }, [denied, toast]);

  if (status === 'loading') return <PageSpinner label="Checking your session" />;
  if (!user) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (denied) return <Navigate to="/" replace />;
  return children ?? <Outlet />;
}
