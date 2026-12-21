import { useState } from 'react';
import { MailCheck, X } from 'lucide-react';
import Spinner from '../ui/Spinner';
import { useAuth } from '../../context/AuthContext';
import useResendVerification from '../../hooks/useResendVerification';

// Dismissal lasts until the page is reloaded (kept here so it survives layout changes), per account.
let dismissedFor = null;

/** Slim reminder for signed-in customers who haven't confirmed their email yet. */
export default function VerifyEmailBar() {
  const { user } = useAuth();
  const { resend, sending } = useResendVerification();
  const [dismissedId, setDismissedId] = useState(dismissedFor);

  if (!user || user.role === 'admin' || user.isEmailVerified !== false || dismissedId === user._id) return null;

  const dismiss = () => {
    dismissedFor = user._id;
    setDismissedId(user._id);
  };

  return (
    <div className="no-print border-b border-honey/30 bg-honey-light text-[#7a4f0f]" role="region" aria-label="Email confirmation">
      <div className="container-page flex items-center gap-3 py-2 text-xs sm:text-sm">
        <MailCheck className="size-4 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          Please confirm your email. We sent a link to <strong className="font-semibold">{user.email}</strong>.
        </p>
        <button
          type="button"
          onClick={resend}
          disabled={sending}
          aria-busy={sending || undefined}
          className="inline-flex shrink-0 items-center gap-1.5 font-semibold underline underline-offset-2 hover:text-ink disabled:opacity-60"
        >
          {sending && <Spinner className="size-3.5" />}
          Resend email
        </button>
        <button type="button" onClick={dismiss} className="shrink-0 rounded-md p-1 hover:text-ink" aria-label="Dismiss email reminder">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
