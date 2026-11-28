// شاشة إجبارية عندما تكون كلمة المرور مؤقتة (A18)
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Button, ErrorBox, Field, Input, Notice } from '../components/ui';
import { useAction } from '../hooks/useAsync';
import { rpc, toAppError } from '../lib/api';
import { supabase } from '../lib/supabase';

export function ChangePasswordPage() {
  const { t } = useTranslation();
  const { refreshStaff, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, run } = useAction();

  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || password !== confirm) return;
    await run(async () => {
      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) throw toAppError(authError);
      await rpc('clear_must_change_password');
      await refreshStaff();
      return true;
    });
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="auth-backdrop" aria-hidden />
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-3xl bg-surface/85 p-6 shadow-float ring-1 ring-border/60 backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">{t('changePassword.title')}</h1>
          <LanguageSwitcher />
        </div>
        <Notice tone="warning">{t('changePassword.hint')}</Notice>
        <Field label={t('changePassword.new')} error={tooShort ? t('changePassword.tooShort') : undefined}>
          {(id) => <Input id={id} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" dir="ltr" required />}
        </Field>
        <Field label={t('changePassword.confirm')} error={mismatch ? t('changePassword.mismatch') : undefined}>
          {(id) => <Input id={id} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" dir="ltr" required />}
        </Field>
        <ErrorBox error={error} />
        <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={password.length < 8 || password !== confirm}>
          {t('changePassword.submit')}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={signOut}>{t('nav.signOut')}</Button>
      </form>
    </div>
  );
}
