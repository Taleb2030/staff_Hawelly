// الدخول (03 §2): اسم الدخول + كلمة المرور. لا يوجد "إنشاء حساب".
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Button, Field, Input, Notice } from '../components/ui';

export function LoginPage() {
  const { t } = useTranslation();
  const { state, signIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'invalid' | 'noPermission' | null>(null);

  const noPermission = error === 'noPermission' || (state.status === 'signedOut' && state.reason === 'noPermission' && !error);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await signIn(username, password);
    setBusy(false);
    if (result !== 'ok') setError(result);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <img src="/favicon.svg" alt="" className="size-14" />
          <div>
            <div className="text-2xl font-bold text-slate-900">{t('app.name')}</div>
            <div className="text-sm text-slate-500">{t('app.committee')}</div>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-lg font-semibold">{t('login.title')}</h1>
          <Field label={t('login.username')}>
            {(id) => (
              <Input id={id} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
                autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" required />
            )}
          </Field>
          <Field label={t('login.password')}>
            {(id) => <Input id={id} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" dir="ltr" required />}
          </Field>
          {noPermission && <Notice tone="danger">{t('login.noPermission')}</Notice>}
          {error === 'invalid' && <Notice tone="danger">{t('login.invalidCredentials')}</Notice>}
          <Button type="submit" variant="primary" loading={busy} className="w-full">{t('login.submit')}</Button>
        </form>

        <div className="mt-4 flex justify-center">
          <LanguageSwitcher />
        </div>
      </div>
    </div>
  );
}
