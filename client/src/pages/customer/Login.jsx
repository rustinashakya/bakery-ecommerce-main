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
import { emailField } from '../../utils/schemas';
import { safeRedirect } from '../../utils/format';

const schema = z.object({ email: emailField, password: z.string().min(1, 'Enter your password') });

export default function Login() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = safeRedirect(params.get('redirect'), '');
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = async (values) => {
    try {
      const user = await login(values);
      toast.success(`Welcome back, ${user.name.split(' ')[0]}!`);
      navigate(redirect || (user.role === 'admin' ? '/admin' : '/'), { replace: true });
    } catch (err) {
      setError('root', { message: err.message });
    }
  };

  const qs = redirect ? `?redirect=${encodeURIComponent(redirect)}` : '';
  return (
    <AuthShell
      title="Welcome back"
      subtitle={redirect === '/checkout' ? 'Sign in to finish your order — your bag comes with you.' : 'Sign in to order, track and reorder your favourite bakes.'}
      footer={
        <p>
          New here?{' '}
          <Link to={`/register${qs}`} className="font-semibold text-terracotta-deep hover:underline">
            Create an account
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <Field label="Email" error={errors.email?.message}>
          <input className="input" type="email" autoComplete="email" {...register('email')} />
        </Field>
        <Field
          label="Password"
          error={errors.password?.message}
          labelAside={
            <Link to="/forgot-password" className="text-xs font-semibold text-terracotta-deep hover:underline">
              Forgot password?
            </Link>
          }
        >
          <PasswordInput autoComplete="current-password" {...register('password')} />
        </Field>
        {errors.root && (
          <p role="alert" className="rounded-xl bg-danger-light px-3 py-2.5 text-sm font-medium text-danger">
            {errors.root.message}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
