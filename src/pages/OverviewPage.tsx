// لوحة المعلومات: ملخص مباشر لما يحتاج اللجنة الآن.
// كل البيانات تمر عبر RLS: العضو لا يرى ما يخص حسابه المرتبط، ولا يرى إلا سجله.
import { useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import gsap from 'gsap';
import { useStaff } from '../auth/AuthProvider';
import { ActivityIcon, ChevronIcon, FlagIcon, ShieldIcon, SwapIcon2, UsersIcon } from '../components/icons';
import { ErrorBox, cx } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { loadProfileNames, useStaffNames } from '../hooks/useNames';
import { useRealtimeReload } from '../hooks/useRealtimeReload';
import { must } from '../lib/api';
import { fmtAgo, fmtCompact, fmtDate, fmtNumber, localeFor } from '../lib/format';
import { useCountUp, useStaggerIn, useTilt } from '../lib/motion';
import { supabase } from '../lib/supabase';
import type { Currency, StaffLog, UserStatus } from '../lib/types';

const DAYS = 14;
const STATUSES: UserStatus[] = ['verified', 'pending', 'unverified', 'rejected', 'banned'];

type QueueItem = { kind: 'verification' | 'report'; id: string; title: string; to?: string; subtitle?: string; at: string };
type Day = { key: string; date: Date; count: number };

type Overview = {
  pending: number;
  reports: number;
  active: number;
  approvedWeek: number;
  statusCounts: Record<UserStatus, number>;
  days: Day[];
  completed: number;
  volumeRub: number;
  volumeUm: number;
  queue: QueueItem[];
  activity: StaffLog[];
  names: Record<string, { full_name: string }>;
};

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

async function count(q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const res = await q;
  if (res.error) throw res.error;
  return res.count ?? 0;
}

type CompletedTrade = { id: string; closed_at: string; amount: number; counter_amount: number; offer: { have_currency: Currency } | null };

/** كل الصفقات المكتملة منذ تاريخ، على صفحات من 1000 (حد PostgREST)، بترتيب ثابت حتى لا يضيع أو يتكرر صف */
async function loadCompletedTrades(sinceIso: string): Promise<CompletedTrade[]> {
  const PAGE = 1000;
  const all: CompletedTrade[] = [];
  for (let from = 0; from < 50_000; from += PAGE) {
    const page = must(await supabase.from('trades')
      .select('id, closed_at, amount, counter_amount, offer:offers!trades_offer_id_fkey(have_currency)')
      .eq('status', 'completed')
      .gte('closed_at', sinceIso)
      .order('closed_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)) as unknown as CompletedTrade[];
    all.push(...page);
    if (page.length < PAGE) break;
  }
  return all;
}

async function loadOverview(): Promise<Overview> {
  const head = { count: 'exact' as const, head: true };
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (DAYS - 1));
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const [pending, reports, active, approvedWeek, statusCounts, tradesRes, vQueueRes, rQueueRes, logsRes] = await Promise.all([
    count(supabase.from('verification_requests').select('id', head).eq('status', 'pending')),
    count(supabase.from('reports').select('id', head).eq('status', 'open')),
    count(supabase.from('trades').select('id', head).eq('status', 'active')),
    count(supabase.from('verification_requests').select('id', head).eq('status', 'approved').gte('reviewed_at', weekAgo)),
    Promise.all(STATUSES.map((s) => count(supabase.from('profiles').select('id', head).eq('status', s)))),
    loadCompletedTrades(since.toISOString()),
    supabase.from('verification_requests')
      .select('id, created_at, profile:profiles(full_name, username)')
      .eq('status', 'pending').order('created_at', { ascending: true }).limit(5),
    supabase.from('reports')
      .select('id, created_at, reporter:profiles!reports_reporter_id_fkey(full_name), reported:profiles!reports_reported_id_fkey(full_name)')
      .eq('status', 'open').order('created_at', { ascending: true }).limit(5),
    supabase.from('staff_logs').select('*').order('created_at', { ascending: false }).limit(8),
  ]);

  // تجميع الصفقات المكتملة حسب اليوم (بتوقيت الجهاز)
  const days: Day[] = Array.from({ length: DAYS }, (_, i) => {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    return { key: dayKey(d), date: d, count: 0 };
  });
  const byKey = new Map(days.map((d) => [d.key, d]));
  let volumeRub = 0;
  let volumeUm = 0;
  const trades = tradesRes;
  for (const tr of trades) {
    const day = byKey.get(dayKey(new Date(tr.closed_at)));
    if (day) day.count++;
    const have = tr.offer?.have_currency ?? 'RUB';
    volumeRub += Number(have === 'RUB' ? tr.amount : tr.counter_amount);
    volumeUm += Number(have === 'UM' ? tr.amount : tr.counter_amount);
  }

  const vQueue = must(vQueueRes) as unknown as { id: string; created_at: string; profile: { full_name: string; username: string } | null }[];
  const rQueue = must(rQueueRes) as unknown as { id: string; created_at: string; reporter: { full_name: string } | null; reported: { full_name: string } | null }[];
  const queue: QueueItem[] = [
    ...vQueue.map((v) => ({ kind: 'verification' as const, id: v.id, title: v.profile?.full_name ?? '—', subtitle: v.profile ? `@${v.profile.username}` : undefined, at: v.created_at })),
    ...rQueue.map((r) => ({ kind: 'report' as const, id: r.id, title: r.reporter?.full_name ?? '—', to: r.reported?.full_name ?? '—', at: r.created_at })),
  ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 6);

  const activity = must(logsRes) as StaffLog[];
  const names = await loadProfileNames(activity.map((l) => l.target_user_id));

  return {
    pending, reports, active, approvedWeek,
    statusCounts: Object.fromEntries(STATUSES.map((s, i) => [s, statusCounts[i]])) as Record<UserStatus, number>,
    days, completed: trades.length, volumeRub, volumeUm, queue, activity, names,
  };
}

// ───────────── مكوّنات صغيرة ─────────────

function Panel({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('flex flex-col rounded-[1.5rem] bg-surface p-4 shadow-card ring-1 ring-border/70 sm:p-5', className)}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-foreground">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-2xl bg-surface-2', className)} aria-hidden />;
}

type Tone = 'warning' | 'danger' | 'primary' | 'info';
const TONES: Record<Tone, { chip: string; ring: string; dot: string }> = {
  warning: { chip: 'bg-warning-soft text-warning', ring: 'ring-warning/40', dot: 'bg-warning' },
  danger: { chip: 'bg-danger-soft text-danger', ring: 'ring-danger/40', dot: 'bg-danger' },
  primary: { chip: 'bg-primary-soft text-link', ring: 'ring-primary/40', dot: 'bg-primary' },
  info: { chip: 'bg-info-soft text-verified', ring: 'ring-verified/40', dot: 'bg-verified' },
};

function KpiTile({ to, label, value, sub, Icon, tone, alert }: {
  to?: string; label: string; value: number; sub: ReactNode; Icon: ComponentType<SVGProps<SVGSVGElement>>; tone: Tone; alert?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useTilt(ref);
  const shown = useCountUp(value, 0.9, 0);
  const s = TONES[tone];
  const body = (
    <div
      ref={ref}
      className={cx(
        'group relative flex h-full min-h-36 flex-col justify-between gap-3 overflow-hidden rounded-[1.5rem] bg-surface p-4 shadow-card ring-1 transition-shadow duration-300 hover:shadow-float sm:p-5',
        alert ? s.ring : 'ring-border/70',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={cx('flex size-11 items-center justify-center rounded-2xl', s.chip)}><Icon className="size-[22px]" /></span>
        {alert && (
          <span className="relative mt-1 flex size-2.5" aria-hidden>
            <span className={cx('absolute inset-0 animate-ping rounded-full opacity-60', s.dot)} />
            <span className={cx('relative size-2.5 rounded-full', s.dot)} />
          </span>
        )}
      </div>
      <div>
        <div className="text-3xl font-bold tracking-tight text-foreground sm:text-[2.1rem]"><span className="ltr-nums">{fmtNumber(shown ?? 0, 0)}</span></div>
        <div className="mt-0.5 text-sm font-semibold text-foreground-2">{label}</div>
        <div className="mt-1 truncate text-xs text-muted">{sub}</div>
      </div>
      {to && <ChevronIcon className="absolute end-4 bottom-4 size-4 text-muted opacity-0 transition-opacity group-hover:opacity-100 rtl:rotate-180" />}
    </div>
  );
  return to
    ? <Link to={to} className="block rounded-[1.5rem] [perspective:900px] focus-visible:outline-2 focus-visible:outline-primary">{body}</Link>
    : <div className="[perspective:900px]">{body}</div>;
}

/** أعمدة الصفقات المكتملة لكل يوم (سلسلة واحدة: لا حاجة لمفتاح ألوان، والعنوان يسمّيها) */
function TradesChart({ days, animate }: { days: Day[]; animate: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const max = Math.max(1, ...days.map((d) => d.count));
  const top = Math.max(2, Math.ceil(max / 2) * 2); // قيمة عليا زوجية لخطوط الشبكة
  const bars = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const done = useRef(false);

  // نمو الأعمدة من الأسفل مرة واحدة
  useLayoutEffect(() => {
    if (!animate || done.current || !bars.current) return;
    done.current = true;
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(bars.current!.querySelectorAll('[data-bar]'), { scaleY: 0, transformOrigin: '50% 100%', duration: 0.6, ease: 'power3.out', stagger: 0.03, clearProps: 'transform' });
    });
    return () => mm.revert();
  }, [animate]);

  const label = (d: Date, short = false) => new Intl.DateTimeFormat(localeFor(lang), short ? { day: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' }).format(d);

  return (
    <div className="relative">
      {/* خطوط الشبكة: 0، النصف، الأعلى */}
      <div className="pointer-events-none absolute inset-x-0 top-0 bottom-7" aria-hidden>
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="absolute inset-x-0 flex items-center gap-2" style={{ top: `${(1 - f) * 100}%` }}>
            <span className="ltr-nums w-6 -translate-y-1/2 text-end text-[11px] text-muted">{Math.round(top * f)}</span>
            <span className={cx('h-px flex-1 -translate-y-1/2', f === 0 ? 'bg-border' : 'bg-border/50')} />
          </div>
        ))}
      </div>

      <div ref={bars} className="relative ms-8 flex h-56 items-end gap-1 sm:gap-1.5">
        {days.map((d, i) => {
          const h = (d.count / top) * 100;
          return (
            <div
              key={d.key}
              className="group relative flex h-full flex-1 flex-col justify-end pb-7 outline-none"
              tabIndex={0}
              role="img"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${label(d.date)}: ${t('overview.tooltip', { count: d.count })}`}
            >
              <div
                data-bar
                className={cx('mx-auto w-full max-w-7 rounded-t-[4px] transition-colors', d.count ? 'bg-chart-1' : 'bg-border', hover === i && 'brightness-110')}
                style={{ height: d.count ? `max(${h}%, 4px)` : '2px' }}
              />
              {/* تسمية اليوم: كل يوم على الشاشات الكبيرة، يوم بعد يوم على الهاتف */}
              <span className={cx('ltr-nums absolute inset-x-0 bottom-0 text-center text-[11px] text-muted', i % 2 === 1 && i !== days.length - 1 && 'max-sm:invisible')}>
                {label(d.date, true)}
              </span>
              {hover === i && (
                <div
                  className={cx(
                    'pointer-events-none absolute z-10 whitespace-nowrap rounded-xl bg-foreground px-2.5 py-1.5 text-xs text-background shadow-float',
                    i < 2 ? 'start-0' : i > days.length - 3 ? 'end-0' : 'start-1/2 -translate-x-1/2 rtl:translate-x-1/2',
                  )}
                  style={{ bottom: `calc(${Math.min(h, 70)}% + 1.75rem + 6px)` }}
                >
                  <div className="font-semibold">{label(d.date)}</div>
                  <div>{t('overview.tooltip', { count: d.count })}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* نفس البيانات كجدول لقارئات الشاشة */}
      <table className="sr-only">
        <caption>{t('overview.tableCaption')}</caption>
        <thead><tr><th>{t('overview.day')}</th><th>{t('overview.count')}</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.key}><td>{fmtDate(d.date.toISOString(), lang)}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/** المستخدمون حسب الحالة: قائمة أعمدة أفقية بلون واحد (الكمية، لا الهوية) */
function UsersByStatus({ counts }: { counts: Record<UserStatus, number> }) {
  const { t } = useTranslation();
  const total = STATUSES.reduce((n, s) => n + counts[s], 0);
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(el.querySelectorAll('[data-fill]'), { scaleX: 0, duration: 0.7, ease: 'power3.out', stagger: 0.06, clearProps: 'transform' });
    });
    return () => mm.revert();
  }, []);
  return (
    <ul ref={ref} className="space-y-3.5">
      {STATUSES.map((s) => {
        const pct = total ? (counts[s] / total) * 100 : 0;
        return (
          <li key={s}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-foreground-2">{t(`userStatus.${s}`)}</span>
              <span className="ltr-nums font-semibold text-foreground">
                {fmtNumber(counts[s], 0)} <span className="text-xs font-normal text-muted">· {Math.round(pct)}%</span>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div data-fill className="h-full origin-left rounded-full bg-chart-1 rtl:origin-right" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ───────────── الصفحة ─────────────

export function OverviewPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const staff = useStaff();
  const staffNames = useStaffNames();
  const isSupervisor = staff.role === 'supervisor';
  const { data, error, loading, reload } = useAsync(loadOverview, []);
  useRealtimeReload(['verification_requests', 'reports', 'trades', 'profiles'], reload, 2000);

  const kpis = useRef<HTMLDivElement>(null);
  useStaggerIn(kpis, !!data);

  const total = useMemo(() => (data ? STATUSES.reduce((n, s) => n + data.statusCounts[s], 0) : 0), [data]);
  const oldest = (kind: QueueItem['kind']) => data?.queue.find((q) => q.kind === kind)?.at;
  const today = new Intl.DateTimeFormat(localeFor(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

  return (
    <div className="@container space-y-5">
      {/* الترحيب */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{today}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{t('overview.hello', { name: staff.full_name.split(' ')[0] })}</h1>
          <p className="mt-1 text-sm text-foreground-2">{t('overview.subtitle')}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full bg-success-soft px-3 py-1.5 text-xs font-semibold text-success">
          <span className="relative flex size-2" aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-success opacity-60" />
            <span className="relative size-2 rounded-full bg-success" />
          </span>
          {t('overview.liveNow')}
        </span>
      </header>

      <ErrorBox error={error} onRetry={reload} />

      {/* الأرقام الرئيسية */}
      {loading && !data ? (
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4 sm:gap-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}</div>
      ) : data && (
        <div ref={kpis} className="grid grid-cols-2 gap-3 @3xl:grid-cols-4 sm:gap-4">
          <KpiTile to="/verifications" Icon={ShieldIcon} tone="warning" alert={data.pending > 0} value={data.pending} label={t('overview.kpiPending')}
            sub={data.pending ? t('overview.oldest', { ago: fmtAgo(oldest('verification') ?? new Date().toISOString(), lang) }) : t('overview.nothingWaiting')} />
          <KpiTile to="/reports" Icon={FlagIcon} tone="danger" alert={data.reports > 0} value={data.reports} label={t('overview.kpiReports')}
            sub={data.reports ? t('overview.oldest', { ago: fmtAgo(oldest('report') ?? new Date().toISOString(), lang) }) : t('overview.nothingWaiting')} />
          <KpiTile Icon={SwapIcon2} tone="primary" value={data.active} label={t('overview.kpiActive')} sub={t('overview.liveNow')} />
          <KpiTile to="/users" Icon={UsersIcon} tone="info" value={data.statusCounts.verified} label={t('overview.kpiVerified')}
            sub={data.approvedWeek ? t('overview.thisWeek', { count: data.approvedWeek }) : t('overview.ofTotal', { total: fmtNumber(total, 0) })} />
        </div>
      )}

      {/* الرسم + الحالات */}
      <div className="grid gap-4 @4xl:grid-cols-3">
        <Panel
          className="@4xl:col-span-2"
          title={t('overview.chartTitle')}
          aside={<span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-foreground-2">{t('overview.chartRange')}</span>}
        >
          {loading && !data ? <Skeleton className="h-72" /> : data && (
            <>
              <dl className="mb-5 grid grid-cols-3 gap-2">
                {[
                  { v: data.completed, l: t('overview.completed') },
                  { v: data.volumeRub, l: t('overview.volumeRub') },
                  { v: data.volumeUm, l: t('overview.volumeUm') },
                ].map((s) => (
                  <div key={s.l} className="rounded-2xl bg-surface-2 px-3 py-2.5">
                    <dt className="truncate text-[11px] text-muted sm:text-xs">{s.l}</dt>
                    <dd className="mt-0.5 text-lg font-bold text-foreground sm:text-xl"><span className="ltr-nums">{fmtCompact(s.v, lang)}</span></dd>
                  </div>
                ))}
              </dl>
              <TradesChart days={data.days} animate={!!data} />
              {data.completed === 0 && <p className="mt-2 text-center text-xs text-muted">{t('overview.noTrades')}</p>}
            </>
          )}
        </Panel>

        <Panel title={t('overview.usersTitle')} aside={<span className="ltr-nums text-xs text-muted">{fmtNumber(total, 0)}</span>}>
          {loading && !data ? <Skeleton className="h-60" /> : data && <UsersByStatus counts={data.statusCounts} />}
        </Panel>
      </div>

      {/* يحتاج انتباهك + آخر النشاط */}
      <div className="grid gap-4 @2xl:grid-cols-2">
        <Panel title={t('overview.queueTitle')}>
          {loading && !data ? <Skeleton className="h-56" /> : data && (data.queue.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              </span>
              <p className="text-sm font-medium text-foreground-2">{t('overview.queueEmpty')}</p>
            </div>
          ) : (
            <ul className="-mx-2 divide-y divide-border/60">
              {data.queue.map((q) => (
                <li key={`${q.kind}-${q.id}`}>
                  <Link to={`/${q.kind === 'verification' ? 'verifications' : 'reports'}/${q.id}`} className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-surface-2">
                    <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl', q.kind === 'verification' ? TONES.warning.chip : TONES.danger.chip)}>
                      {q.kind === 'verification' ? <ShieldIcon className="size-5" /> : <FlagIcon className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">{q.title}{q.to && <span className="text-foreground-2"> {i18n.dir() === 'rtl' ? '←' : '→'} {q.to}</span>}</span>
                      <span className="flex items-center gap-1.5 text-xs text-muted">
                        <span>{q.kind === 'verification' ? t('overview.queueVerification') : t('overview.queueReport')}</span>
                        {q.subtitle && <span className="ltr-nums truncate">· {q.subtitle}</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted">{fmtAgo(q.at, lang)}</span>
                    <ChevronIcon className="size-4 shrink-0 text-muted rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </Panel>

        <Panel title={t('overview.activityTitle')} aside={<Link to={isSupervisor ? '/logs/all' : '/logs/mine'} className="text-sm font-semibold text-link hover:underline">{t('overview.viewAll')}</Link>}>
          {loading && !data ? <Skeleton className="h-56" /> : data && (data.activity.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">{t('overview.activityEmpty')}</p>
          ) : (
            <ol className="relative space-y-4 ps-6">
              <span className="absolute inset-y-1 start-[0.6875rem] w-px bg-border" aria-hidden />
              {data.activity.map((l) => (
                <li key={l.id} className="relative">
                  <span className="absolute -start-6 top-0.5 flex size-[1.375rem] items-center justify-center rounded-full bg-primary-soft text-link ring-4 ring-surface">
                    <ActivityIcon className="size-3" />
                  </span>
                  <div className="text-sm">
                    <span className="font-semibold text-foreground">{t(`logs.actions.${l.action}`)}</span>
                    {l.target_user_id && data.names[l.target_user_id] && <span className="text-foreground-2"> · {data.names[l.target_user_id].full_name}</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {isSupervisor && <span>{staffNames[l.staff_id]?.full_name ?? '—'} · </span>}
                    {fmtAgo(l.created_at, lang)}
                  </div>
                </li>
              ))}
            </ol>
          ))}
        </Panel>
      </div>
    </div>
  );
}
