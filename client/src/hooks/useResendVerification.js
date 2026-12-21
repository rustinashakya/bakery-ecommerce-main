import { useCallback, useState } from 'react';
import { authApi } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

/** "Resend email" action for the signed-in user's confirmation link, with success / rate-limit messages. */
export default function useResendVerification() {
  const { refresh } = useAuth();
  const toast = useToast();
  const [sending, setSending] = useState(false);

  const resend = useCallback(async () => {
    setSending(true);
    try {
      await authApi.resendVerification();
      // Already confirmed (e.g. in another tab) also answers 200 without sending, so read the user again.
      const fresh = await refresh().catch(() => null);
      if (fresh?.isEmailVerified) toast.success('Your email is already confirmed.');
      else toast.success('We’ve sent you a new confirmation link. Older links no longer work.');
    } catch (err) {
      if (err.status === 429) toast.warning(err.message);
      else toast.error(err);
    } finally {
      setSending(false);
    }
  }, [refresh, toast]);

  return { resend, sending };
}
