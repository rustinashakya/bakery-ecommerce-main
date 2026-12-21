import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, MailWarning } from 'lucide-react';
import Badge from '../../../components/ui/Badge';
import Field from '../../../components/ui/Field';
import Button from '../../../components/ui/Button';
import PasswordInput from '../../../components/ui/PasswordInput';
import { authApi } from '../../../api/services';
import { fieldErrors } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import useResendVerification from '../../../hooks/useResendVerification';
import { nameField, passwordField, phoneField } from '../../../utils/schemas';
import { formatDate } from '../../../utils/format';

const profileSchema = z.object({ name: nameField, phone: phoneField });
const passwordSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: passwordField, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password different from your current one' });

function applyServerErrors(err, setError) {
  const fe = fieldErrors(err);
  Object.entries(fe).forEach(([k, m]) => setError(k, { message: m }));
  if (!Object.keys(fe).length) setError('root', { message: err.message });
}

export default function Profile() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const { resend, sending } = useResendVerification();

  const profile = useForm({ resolver: zodResolver(profileSchema), defaultValues: { name: user.name, phone: user.phone || '' } });
  const pwd = useForm({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });

  const saveProfile = async (values) => {
    try {
      const res = await authApi.updateMe(values);
      setUser(res.data.user);
      profile.reset({ name: res.data.user.name, phone: res.data.user.phone || '' });
      toast.success('Profile updated');
    } catch (err) {
      applyServerErrors(err, profile.setError);
    }
  };

  const savePassword = async ({ currentPassword, newPassword }) => {
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      pwd.reset();
      toast.success('Password updated');
    } catch (err) {
      if (err.code === 'INVALID_CREDENTIALS') return pwd.setError('currentPassword', { message: 'Your current password is incorrect' });
      applyServerErrors(err, pwd.setError);
    }
  };

  return (
    <div className="space-y-6">
      <section className="card p-6" aria-labelledby="profile-heading">
        <h2 id="profile-heading" className="text-2xl font-semibold">
          Profile
        </h2>
        <p className="mt-1 text-sm text-muted">Member since {formatDate(user.createdAt)}</p>
        <form onSubmit={profile.handleSubmit(saveProfile)} className="mt-6 grid max-w-xl gap-5 sm:grid-cols-2" noValidate>
          <Field label="Full name" error={profile.formState.errors.name?.message} className="sm:col-span-2">
            <input className="input" autoComplete="name" {...profile.register('name')} />
          </Field>
          <div className="sm:col-span-2">
            <Field
              label="Email"
              hint="Email can’t be changed."
              labelAside={
                user.isEmailVerified ? (
                  <Badge tone="sage" size="xs" icon={CheckCircle2}>Confirmed</Badge>
                ) : (
                  <Badge tone="honey" size="xs" icon={MailWarning}>Not confirmed</Badge>
                )
              }
            >
              <input className="input" value={user.email} disabled readOnly />
            </Field>
            {!user.isEmailVerified && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-soft">
                <p>Use the link we emailed you to confirm this address.</p>
                <Button size="sm" variant="secondary" onClick={resend} loading={sending}>
                  Resend email
                </Button>
              </div>
            )}
          </div>
          <Field label="Mobile number" error={profile.formState.errors.phone?.message} className="sm:col-span-2">
            <input className="input" type="tel" autoComplete="tel" {...profile.register('phone')} />
          </Field>
          {profile.formState.errors.root && <p className="text-sm text-danger sm:col-span-2">{profile.formState.errors.root.message}</p>}
          <div>
            <Button type="submit" loading={profile.formState.isSubmitting} disabled={!profile.formState.isDirty}>
              Save profile
            </Button>
          </div>
        </form>
      </section>

      <section className="card p-6" aria-labelledby="password-heading">
        <h2 id="password-heading" className="text-2xl font-semibold">
          Change password
        </h2>
        <form onSubmit={pwd.handleSubmit(savePassword)} className="mt-6 grid max-w-xl gap-5" noValidate>
          <Field label="Current password" error={pwd.formState.errors.currentPassword?.message}>
            <PasswordInput autoComplete="current-password" {...pwd.register('currentPassword')} />
          </Field>
          <Field label="New password" error={pwd.formState.errors.newPassword?.message} hint="8+ characters with upper & lower case letters and a number">
            <PasswordInput autoComplete="new-password" {...pwd.register('newPassword')} />
          </Field>
          <Field label="Confirm new password" error={pwd.formState.errors.confirm?.message}>
            <PasswordInput autoComplete="new-password" {...pwd.register('confirm')} />
          </Field>
          {pwd.formState.errors.root && <p className="text-sm text-danger">{pwd.formState.errors.root.message}</p>}
          <div>
            <Button type="submit" loading={pwd.formState.isSubmitting}>
              Update password
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
