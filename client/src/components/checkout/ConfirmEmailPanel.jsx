import { useEffect, useState } from 'react';
import { MailCheck } from 'lucide-react';
import Button from '../ui/Button';
import { useAuth } from '../../context/AuthContext';
import useResendVerification from '../../hooks/useResendVerification';

/** Shown at checkout until the customer confirms their email; the server refuses the order without it. */
export default function ConfirmEmailPanel() {
  const { user, refresh } = useAuth();
  const { resend, sending } = useResendVerification();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  // The link usually opens in another tab: check again when the customer comes back to this one.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [refresh]);

  const check = async () => {
    setChecking(true);
    setMessage('');
    try {
      const fresh = await refresh();
      if (!fresh?.isEmailVerified) setMessage('Not confirmed yet. Please open the link in your email first.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="rounded-xl border border-honey/40 bg-honey-light px-4 py-3.5 text-sm text-[#7a4f0f]" role="region" aria-label="Confirm your email">
      <p className="flex items-center gap-2 font-semibold">
        <MailCheck className="size-4 shrink-0" aria-hidden /> Confirm your email to place your order
      </p>
      <p className="mt-1 [overflow-wrap:anywhere]">
        We sent a link to <strong className="font-semibold">{user.email}</strong>. Open it, then come back here.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={check} loading={checking}>
          I’ve confirmed it
        </Button>
        <Button size="sm" variant="secondary" onClick={resend} loading={sending}>
          Resend email
        </Button>
      </div>
      {message && (
        <p role="status" className="mt-2 font-medium">
          {message}
        </p>
      )}
    </div>
  );
}
