import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const auth = { user: null, status: 'ready' };
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
vi.mock('../src/context/ToastContext', () => ({ useToast: () => toast }));

const { default: ProtectedRoute } = await import('../src/routes/ProtectedRoute');
const { default: AdminRoute } = await import('../src/routes/AdminRoute');

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/account" element={<div>account page</div>} />
        </Route>
        <Route element={<AdminRoute />}>
          <Route path="/admin" element={<div>admin page</div>} />
        </Route>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  cleanup();
  auth.user = null;
  auth.status = 'ready';
  toast.error.mockClear();
});

describe('ProtectedRoute', () => {
  test('guest → /login?redirect=<path>', () => {
    renderAt('/account?tab=1');
    expect(screen.getByTestId('where').textContent).toBe(`/login?redirect=${encodeURIComponent('/account?tab=1')}`);
  });
  test('while session loads, shows a spinner (no redirect)', () => {
    auth.status = 'loading';
    renderAt('/account');
    expect(screen.queryByTestId('where')).toBeNull();
    expect(screen.queryByText('account page')).toBeNull();
  });
  test('logged in customer sees the page', () => {
    auth.user = { role: 'customer' };
    renderAt('/account');
    expect(screen.getByText('account page')).toBeTruthy();
  });
});

describe('AdminRoute', () => {
  test('guest → login', () => {
    renderAt('/admin');
    expect(screen.getByTestId('where').textContent).toMatch(/^\/login\?redirect=/);
  });
  test('customer → home + toast', () => {
    auth.user = { role: 'customer' };
    renderAt('/admin');
    expect(screen.getByTestId('where').textContent).toBe('/');
    expect(toast.error).toHaveBeenCalled();
  });
  test('admin sees admin page', () => {
    auth.user = { role: 'admin' };
    renderAt('/admin');
    expect(screen.getByText('admin page')).toBeTruthy();
  });
});
