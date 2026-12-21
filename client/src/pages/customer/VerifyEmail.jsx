import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import AuthShell from '../../components/layout/AuthShell';
import Button from '../../components/ui/Button';
import { authApi } from '../../api/services';
import { useAuth } from '../../context/AuthContext';
import useResendVerification from '../../hooks/useResendVerification';

const alertCls = 'rounded-xl bg-danger-light px-4 py-3 text-sm text-danger';

/**
 * /verify-email/:token — public, works signed in or out.
 * The link is only used when the visitor presses the button: email scanners open links on their own.
 */
export default function VerifyEmail() {
  const { token } = useParams();
  return <VerifyEmailCard key={token} token={token} />;
}

function VerifyEmailCard({ token }) {
  const { user, status, refresh } = useAuth();
  const { resend, sending } = useResendVerification();
  const [state, setState] = useState(() => (/^[a-f\d]{64}$/i.test(token || '') ? 'ready' : 'incomplete')); // ready | incomplete | invalid | done
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const confirm = async () => {
    setVerifying(true);
    setError('');
    try {
      await authApi.verifyEmail(token);
      setState('done');
      if (user || status === 'loading') refresh().catch(() => {});
    } catch (err) {
      if (err.code === 'VERIFY_TOKEN_INVALID' || err.code === 'VALIDATION_ERROR') setState('invalid');
      else setError(err.message);
    } finally {
      setVerifying(false);
    }
  };

  if (state === 'done') {
    return (
      <AuthShell title="Email confirmed" subtitle="Thank you — your account is all set.">
        <p role="status" className="flex items-start gap-2 rounded-xl bg-sage-light px-4 py-3 text-sm text-sage">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> Your email address has been confirmed.
        </p>
        <Button to={user ? '/' : '/login'} size="lg" className="mt-6 w-full">
          {user ? 'Continue to the bakery' : 'Sign in'}
        </Button>
      </AuthShell>
    );
  }

  if (state === 'invalid' || state === 'incomplete') {
    const alreadyConfirmed = user?.isEmailVerified === true;
    return (
      <AuthShell title="Confirm your email" subtitle={alreadyConfirmed ? 'Nothing more to do here.' : 'Let’s get you a fresh link.'}>
        {alreadyConfirmed ? (
          <p role="status" className="rounded-xl bg-sage-light px-4 py-3 text-sm text-sage">
            The email on your account, {user.email}, is already confirmed.
          </p>
        ) : (
          <p role="alert" className={alertCls}>
            {state === 'incomplete'
              ? 'This confirmation link looks incomplete. Please use the full link from your email or request a new one.'
              : 'This confirmation link is invalid, has expired or was already used.'}
          </p>
        )}
        <div className="mt-6">
          {alreadyConfirmed ? (
            <Button to="/" size="lg" className="w-full">
              Continue to the bakery
            </Button>
          ) : user ? (
            <Button onClick={resend} loading={sending} size="lg" className="w-full">
              Send a new link to my email
            </Button>
          ) : (
            status !== 'loading' && (
              <p className="text-sm text-muted">
                <Link to={`/login?redirect=${encodeURIComponent('/account/profile')}`} className="font-semibold text-terracotta-deep hover:underline">
                  Sign in
                </Link>{' '}
                to check your account or request a new link.
              </p>
            )
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm your email" subtitle="One tap and your account is all set.">
      {error && (
        <p role="alert" className={`mb-5 ${alertCls}`}>
          {error}
        </p>
      )}
      <Button onClick={confirm} loading={verifying} size="lg" className="w-full">
        Confirm my email
      </Button>
    </AuthShell>
  );
}
