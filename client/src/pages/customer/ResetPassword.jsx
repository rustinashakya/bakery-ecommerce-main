import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import AuthShell from '../../components/layout/AuthShell';
import Field from '../../components/ui/Field';
import Button from '../../components/ui/Button';
import PasswordInput from '../../components/ui/PasswordInput';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { passwordField } from '../../utils/schemas';

const schema = z
  .object({ password: passwordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

export default function ResetPassword() {
  const { token } = useParams();
  const { resetPassword } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const tokenLooksValid = /^[a-f\d]{64}$/i.test(token || '');
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });

  const onSubmit = async ({ password }) => {
    try {
      await resetPassword(token, password);
      toast.success('Password updated — you’re signed in.');
      navigate('/', { replace: true });
    } catch (err) {
      setError('root', { message: err.code === 'RESET_TOKEN_INVALID' ? 'This reset link is invalid or has expired. Please request a new one.' : err.message });
    }
  };

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose something memorable — and strong."
      footer={
        <Link to="/forgot-password" className="font-semibold text-terracotta-deep hover:underline">
          Request a new link
        </Link>
      }
    >
      {!tokenLooksValid ? (
        <p role="alert" className="rounded-xl bg-danger-light px-4 py-3 text-sm text-danger">
          This reset link looks incomplete. Please use the full link from your email or request a new one.
        </p>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <Field label="New password" error={errors.password?.message} hint="8+ characters with upper & lower case letters and a number">
            <PasswordInput autoComplete="new-password" {...register('password')} />
          </Field>
          <Field label="Confirm new password" error={errors.confirm?.message}>
            <PasswordInput autoComplete="new-password" {...register('confirm')} />
          </Field>
          {errors.root && (
            <p role="alert" className="rounded-xl bg-danger-light px-3 py-2.5 text-sm font-medium text-danger">
              {errors.root.message}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Update password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
