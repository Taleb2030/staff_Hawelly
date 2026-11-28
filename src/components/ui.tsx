// مكوّنات واجهة مشتركة. تستخدم خصائص منطقية (ms/me/ps/pe/start/end) لتعمل في RTL و LTR.
import { useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AppError } from '../lib/api';
import { fmtNumber, toNewUm, whatsappLink } from '../lib/format';
import type { Currency, ReportStatus, TradeStatus, UserStatus, VerifStatus } from '../lib/types';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ───────────── الأزرار والحقول ─────────────

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md';
  loading?: boolean;
};

export function Button({ variant = 'secondary', size = 'md', loading, disabled, className, children, ...rest }: ButtonProps) {
  const styles = {
    primary: 'bg-brand-700 text-white hover:bg-brand-800 focus-visible:outline-brand-700',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:outline-emerald-600',
    danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600',
    secondary: 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-slate-400',
    ghost: 'text-slate-700 hover:bg-slate-100 focus-visible:outline-slate-400',
  }[variant];
  return (
    <button
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-4 py-2 text-sm',
        styles,
        className,
      )}
      {...rest}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{label}</label>
      {children(id)}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

const inputBase = 'block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600 focus:outline-none disabled:bg-slate-100';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(inputBase, className)} {...rest} />;
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(inputBase, 'min-h-24', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(inputBase, 'pe-8', className)} {...rest}>{children}</select>;
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 accent-brand-700" />
      <span>{children}</span>
    </label>
  );
}

// ───────────── الهيكل ─────────────

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl bg-white shadow-sm ring-1 ring-slate-200', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {title && <h2 className="text-base font-semibold text-slate-900">{title}</h2>}
          {actions}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function PageHeader({ title, back, actions }: { title: ReactNode; back?: string; actions?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {back && (
          <Link to={back} className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100">
            <span aria-hidden className="inline-block rtl:rotate-180">←</span> {t('common.back')}
          </Link>
        )}
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          role="tab"
          aria-selected={tab.key === value}
          onClick={() => onChange(tab.key)}
          className={cx(
            'flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            tab.key === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          {tab.label}
          {!!tab.count && <CountBadge n={tab.count} />}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, wide }: { open: boolean; title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-md')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="close">✕</button>
        </header>
        <div className="space-y-4 p-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

// ───────────── الحالات ─────────────

export function Spinner({ className = 'size-5' }: { className?: string }) {
  return <span className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', className)} aria-hidden />;
}

export function Loading() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-slate-500">
      <Spinner /> {t('common.loading')}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-slate-500">{children}</p>;
}

export function useErrorText() {
  const { t } = useTranslation();
  return (e: unknown) => {
    const code = e instanceof AppError ? e.code : typeof e === 'string' ? e : 'UNKNOWN';
    // رمز غير مترجم: الرسالة العامة + الرمز، حتى يمكن معرفة السبب
    return t(`errors.${code}`, { defaultValue: `${t('errors.UNKNOWN')} (${code})` });
  };
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const text = useErrorText();
  if (!error) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200" role="alert">
      <span>{text(error)}</span>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode }) {
  const styles = {
    info: 'bg-sky-50 text-sky-900 ring-sky-200',
    warning: 'bg-amber-50 text-amber-900 ring-amber-200',
    danger: 'bg-red-50 text-red-900 ring-red-200',
    success: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  }[tone];
  return <div className={cx('rounded-lg px-3 py-2 text-sm ring-1', styles)}>{children}</div>;
}

// ───────────── الشارات ─────────────

type Tone = 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'teal';
const toneStyles: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-100 text-emerald-800',
  amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
  blue: 'bg-sky-100 text-sky-800',
  teal: 'bg-brand-100 text-brand-800',
};

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', toneStyles[tone])}>{children}</span>;
}

export function CountBadge({ n }: { n: number }) {
  return <span className="ltr-nums inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white">{n > 99 ? '99+' : n}</span>;
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  const { t } = useTranslation();
  const tone: Record<UserStatus, Tone> = { unverified: 'slate', pending: 'amber', verified: 'blue', rejected: 'slate', banned: 'red' };
  return <Badge tone={tone[status]}>{t(`userStatus.${status}`)}</Badge>;
}

export function VerifStatusBadge({ status }: { status: VerifStatus }) {
  const { t } = useTranslation();
  const tone: Record<VerifStatus, Tone> = { pending: 'amber', approved: 'green', rejected: 'red' };
  return <Badge tone={tone[status]}>{t(`verifStatus.${status}`)}</Badge>;
}

export function TradeStatusBadge({ status }: { status: TradeStatus }) {
  const { t } = useTranslation();
  const tone: Record<TradeStatus, Tone> = { active: 'teal', completed: 'green', rejected: 'red', cancelled: 'slate', expired: 'amber' };
  return <Badge tone={tone[status]}>{t(`tradeStatus.${status}`)}</Badge>;
}

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  const { t } = useTranslation();
  const tone: Record<ReportStatus, Tone> = { open: 'amber', resolved_banned: 'red', resolved_no_action: 'slate' };
  return <Badge tone={tone[status]}>{t(`reportStatus.${status}`)}</Badge>;
}

/** علامة التوثيق ✔ */
export function VerifiedMark({ status }: { status: UserStatus }) {
  if (status !== 'verified') return null;
  return <span className="inline-flex size-4 items-center justify-center rounded-full bg-verified text-[10px] font-bold text-white" title="✔">✔</span>;
}

export function Stars({ avg, count }: { avg: number; count: number }) {
  return (
    <span className="ltr-nums inline-flex items-center gap-1 text-sm text-slate-600">
      <span className="text-amber-500">★</span>
      {fmtNumber(avg, 1)} <span className="text-slate-400">({count})</span>
    </span>
  );
}

// ───────────── المبالغ والتواصل ─────────────

/** مبلغ بعملته. للأوقية: سطر صغير بالأوقية الجديدة (÷10) تحته (A1) */
export function Amount({ value, currency, className }: { value: number | string; currency: Currency; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cx('inline-flex flex-col', className)}>
      <span className="font-semibold">
        <span className="ltr-nums">{fmtNumber(value)}</span> {t(`currency.${currency}`)}
      </span>
      {currency === 'UM' && (
        <span className="text-xs text-slate-500">
          = <span className="ltr-nums">{fmtNumber(toNewUm(value))}</span> {t('currency.newUm')}
        </span>
      )}
    </span>
  );
}

export function WhatsappButton({ phone }: { phone: string }) {
  const { t } = useTranslation();
  return (
    <a
      href={whatsappLink(phone)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
    >
      {t('common.openWhatsapp')}
    </a>
  );
}

export function Phone({ value }: { value: string | null | undefined }) {
  return <span className="ltr-nums font-mono text-sm">{value ?? '—'}</span>;
}

/** صف معلومة: عنوان + قيمة */
export function InfoRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-100 py-2 last:border-0">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{children}</dd>
    </div>
  );
}

export { cx };
