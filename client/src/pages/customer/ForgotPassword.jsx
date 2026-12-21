import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import AuthShell from '../../components/layout/AuthShell';
import Field from '../../components/ui/Field';
import Button from '../../components/ui/Button';
import { authApi } from '../../api/services';
import { emailField } from '../../utils/schemas';
import { useSettings } from '../../context/SettingsContext';

const schema = z.object({ email: emailField });

export default function ForgotPassword() {
  const { limits } = useSettings();
  const [sentMessage, setSentMessage] = useState('');
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = async ({ email }) => {
    try {
      const res = await authApi.forgotPassword(email);
      setSentMessage(res.message || 'If an account exists for that email, a reset link has been sent.');
    } catch (err) {
      setError('root', { message: err.message });
    }
  };

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle={`Enter your email and we’ll send you a link to set a new one.${limits?.passwordResetTtlMinutes ? ` It’s valid for ${limits.passwordResetTtlMinutes} minutes.` : ''}`}
      footer={
        <Link to="/login" className="font-semibold text-terracotta-deep hover:underline">
          ← Back to sign in
        </Link>
      }
    >
      {sentMessage ? (
        <div role="status" className="flex gap-3 rounded-2xl border border-sage/30 bg-sage-light/60 p-5 text-sm">
          <MailCheck className="size-6 shrink-0 text-sage" aria-hidden />
          <p>{sentMessage} Check your inbox (and spam folder).</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <Field label="Email" error={errors.email?.message}>
            <input className="input" type="email" autoComplete="email" {...register('email')} />
          </Field>
          {errors.root && (
            <p role="alert" className="rounded-xl bg-danger-light px-3 py-2.5 text-sm font-medium text-danger">
              {errors.root.message}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
