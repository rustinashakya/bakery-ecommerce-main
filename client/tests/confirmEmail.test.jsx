import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConfirmEmailPanel from '../src/components/checkout/ConfirmEmailPanel';

const refresh = vi.fn();
const resend = vi.fn();
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { email: 'sita@example.com' }, refresh }) }));
vi.mock('../src/hooks/useResendVerification', () => ({ default: () => ({ resend, sending: false }) }));

describe('confirm email panel at checkout', () => {
  beforeEach(() => vi.resetAllMocks());

  test('names the address and says so when it is still unconfirmed', async () => {
    refresh.mockResolvedValue({ isEmailVerified: false });
    render(<ConfirmEmailPanel />);
    expect(screen.getByText('sita@example.com')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /confirmed it/i }));
    expect(await screen.findByText(/not confirmed yet/i)).toBeTruthy();
  });

  test('resends the email and checks again when the tab regains focus', async () => {
    refresh.mockResolvedValue({ isEmailVerified: true });
    render(<ConfirmEmailPanel />);
    fireEvent.click(screen.getByRole('button', { name: /resend email/i }));
    expect(resend).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
