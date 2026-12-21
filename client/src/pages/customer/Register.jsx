import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import AuthShell from '../../components/layout/AuthShell';
import Field from '../../components/ui/Field';
import Button from '../../components/ui/Button';
import PasswordInput from '../../components/ui/PasswordInput';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { fieldErrors } from '../../api/client';
import { emailField, nameField, passwordField, phoneField } from '../../utils/schemas';
import { safeRedirect } from '../../utils/format';

const schema = z
  .object({ name: nameField, email: emailField, phone: phoneField, password: passwordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

export default function Register() {
  const { register: signUp } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = safeRedirect(params.get('redirect'), '/');
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', phone: '', password: '', confirm: '' } });

  const onSubmit = async ({ name, email, phone, password }) => {
    try {
      const body = { name, email, password };
      if (phone) body.phone = phone;
      const user = await signUp(body);
      toast.success(`Welcome to the bakery, ${user.name.split(' ')[0]}! Check your inbox for a link to confirm your email.`, { duration: 7000 });
      navigate(redirect, { replace: true });
    } catch (err) {
      if (err.code === 'EMAIL_TAKEN') return setError('email', { message: 'An account with this email already exists.' });
      const fe = fieldErrors(err);
      Object.entries(fe).forEach(([k, m]) => setError(k, { message: m }));
      if (!Object.keys(fe).length) setError('root', { message: err.message });
    }
  };

  const qs = redirect !== '/' ? `?redirect=${encodeURIComponent(redirect)}` : '';
  return (
    <AuthShell
      title="Create your account"
      subtitle="Save addresses, track orders and reorder your favourites in one tap."
      footer={
        <p>
          Already have an account?{' '}
          <Link to={`/login${qs}`} className="font-semibold text-terracotta-deep hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <Field label="Full name" error={errors.name?.message} required>
          <input className="input" autoComplete="name" {...register('name')} />
        </Field>
        <Field label="Email" error={errors.email?.message} required>
          <input className="input" type="email" autoComplete="email" {...register('email')} />
        </Field>
        <Field label="Mobile number (optional)" error={errors.phone?.message} hint="For delivery updates, e.g. 9841234567">
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" {...register('phone')} />
        </Field>
        <Field label="Password" error={errors.password?.message} hint="8+ characters with upper & lower case letters and a number" required>
          <PasswordInput autoComplete="new-password" {...register('password')} />
        </Field>
        <Field label="Confirm password" error={errors.confirm?.message} required>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </Field>
        {errors.root && (
          <p role="alert" className="rounded-xl bg-danger-light px-3 py-2.5 text-sm font-medium text-danger">
            {errors.root.message}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
