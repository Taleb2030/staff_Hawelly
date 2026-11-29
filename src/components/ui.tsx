// مكوّنات واجهة مشتركة. تستخدم خصائص منطقية (ms/me/ps/pe/start/end) لتعمل في RTL و LTR.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AppError } from '../lib/api';
import { useSheetIn, useStaggerIn } from '../lib/motion';
import { fmtNumber, toNewUm, whatsappLink } from '../lib/format';
import type { Currency, ReportStatus, TradeStatus, UserStatus, VerifStatus } from '../lib/types';
import { textDir } from '../lib/textDir';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ───────────── الأزرار والحقول ─────────────

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md';
  loading?: boolean;
};

export function Button({ variant = 'secondary', size = 'md', loading, disabled, className, children, ...rest }: ButtonProps) {
  const styles = {
    primary: 'bg-primary text-primary-foreground shadow-sm shadow-primary/30 hover:bg-primary-hover focus-visible:outline-primary',
    success: 'bg-success-solid text-white shadow-sm hover:brightness-110 focus-visible:outline-success-solid',
    danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700 focus-visible:outline-danger',
    secondary: 'bg-surface text-foreground ring-1 ring-inset ring-border hover:bg-surface-2 focus-visible:outline-muted',
    ghost: 'text-foreground-2 hover:bg-surface-2 focus-visible:outline-muted',
  }[variant];
  return (
    <button
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-[background-color,transform,filter] duration-150 active:scale-[0.97]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        // مساحة لمس 44px على الأقل للحجم العادي (قاعدة اللمس)
        size === 'sm' ? 'min-h-9 px-3 py-1.5 text-sm' : 'min-h-11 px-4 py-2.5 text-sm',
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
      <label htmlFor={id} className="block text-sm font-medium text-foreground-2">{label}</label>
      {children(id)}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

const inputBase = 'block min-h-11 w-full rounded-xl border-0 bg-surface px-3.5 py-2.5 text-base text-foreground ring-1 ring-inset ring-border transition-shadow placeholder:text-muted focus:ring-2 focus:ring-primary focus:outline-none disabled:bg-surface-2 sm:text-sm';

// اتجاه الكتابة حسب أول حرف يُكتب: العربية من اليمين، الفرنسية والإنجليزية والروسية من اليسار.
// الحقل الفارغ يتبع اتجاه الواجهة. dir صريح (مثل ltr لاسم المستخدم والأرقام) يبقى كما هو.
export function Input({ className, dir, value, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input dir={dir ?? textDir(typeof value === 'string' ? value : undefined)} value={value} className={cx(inputBase, className)} {...rest} />;
}

export function TextArea({ className, dir, value, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea dir={dir ?? textDir(typeof value === 'string' ? value : undefined)} value={value} className={cx(inputBase, 'min-h-24', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(inputBase, 'pe-8', className)} {...rest}>{children}</select>;
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 rounded border-border accent-primary" />
      <span>{children}</span>
    </label>
  );
}

// ───────────── الهيكل ─────────────

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-card bg-surface shadow-card ring-1 ring-border/70', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
          {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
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
          <Link to={back} className="rounded-lg px-2 py-1 text-sm text-foreground-2 hover:bg-surface-2">
            <span aria-hidden className="inline-block rtl:rotate-180">←</span> {t('common.back')}
          </Link>
        )}
        <h1 className="text-xl font-bold text-foreground">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-2xl bg-surface-2 p-1" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          role="tab"
          aria-selected={tab.key === value}
          onClick={() => onChange(tab.key)}
          className={cx(
            'flex min-h-10 flex-1 shrink-0 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-200',
            tab.key === value ? 'bg-surface text-foreground shadow-card' : 'text-foreground-2 hover:text-foreground',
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
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  useSheetIn(panel, backdrop, open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    // منع تمرير الصفحة خلف النافذة
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div ref={backdrop} className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]" onMouseDown={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        className={cx('relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface shadow-float sm:rounded-3xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-md')}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur">
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-border sm:hidden" aria-hidden />
          <header className="flex items-center justify-between gap-3 px-5 pt-3 pb-2">
            <h2 className="text-lg font-bold text-foreground">{title}</h2>
            <button onClick={onClose} className="flex size-9 items-center justify-center rounded-full bg-surface-2 text-foreground-2 hover:bg-border" aria-label={t('common.close')}>
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
        </div>
        <div className="space-y-4 px-5 pt-2 pb-5">{children}</div>
        {footer && <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-border/70 bg-surface px-5 py-3">{footer}</footer>}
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
    <div className="flex items-center justify-center gap-2 py-12 text-muted">
      <Spinner /> {t('common.loading')}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-muted">{children}</p>;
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
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger ring-1 ring-danger/30" role="alert">
      <span>{text(error)}</span>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode }) {
  const styles = {
    info: 'bg-info-soft text-verified ring-verified/30',
    warning: 'bg-warning-soft text-warning ring-warning/30',
    danger: 'bg-danger-soft text-danger ring-danger/30',
    success: 'bg-success-soft text-success ring-success/30',
  }[tone];
  return <div className={cx('rounded-lg px-3 py-2 text-sm ring-1', styles)}>{children}</div>;
}

// ───────────── الشارات ─────────────

type Tone = 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'teal';
const toneStyles: Record<Tone, string> = {
  slate: 'bg-surface-2 text-foreground-2',
  green: 'bg-success-soft text-success',
  amber: 'bg-warning-soft text-warning',
  red: 'bg-danger-soft text-danger',
  blue: 'bg-info-soft text-verified',
  teal: 'bg-primary-soft text-link',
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
    <span className="ltr-nums inline-flex items-center gap-1 text-sm text-foreground-2">
      <span className="text-amber-500">★</span>
      {fmtNumber(avg, 1)} <span className="text-muted">({count})</span>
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
        <span className="text-xs text-muted">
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
      className="inline-flex items-center gap-2 rounded-lg bg-success-solid px-3 py-1.5 text-sm font-medium text-white hover:bg-success-solid"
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
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}

export { cx };

/** قائمة تظهر عناصرها بالتتابع عند أول عرض (GSAP، وتتوقف عند "تقليل الحركة") */
export function AnimatedList({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLUListElement>(null);
  useStaggerIn(ref, true);
  return <ul ref={ref} className={className}>{children}</ul>;
}
