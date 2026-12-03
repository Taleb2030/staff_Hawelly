// الهيكل المتجاوب للوحة اللجنة:
// - كمبيوتر (lg+): قائمة جانبية كاملة بمجموعات وأيقونات وعدّادات مباشرة
// - iPad عمودي (md): شريط أيقونات مضغوط بعناوين صغيرة، فيأخذ المحتوى كل العرض
// - هاتف (< md): شريط علوي + شريط تنقل سفلي (4 أقسام + "المزيد")
import { useState, type ComponentType, type SVGProps } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth, useStaff } from '../auth/AuthProvider';
import { useCounters } from '../hooks/useCounters';
import { BanIcon, ClipboardIcon, FlagIcon, GridIcon, ListIcon, LogoutIcon, MoreIcon, ShieldIcon, UserCogIcon, UsersIcon } from './icons';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Badge, CountBadge, Modal, cx } from './ui';

type Group = 'main' | 'review' | 'manage' | 'records';
type Item = {
  to: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  group: Group;
  count?: number;
  end?: boolean;
  supervisorOnly?: boolean;
  /** يظهر في شريط الهاتف السفلي */
  primary?: boolean;
};

function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-bold text-link', className)}>
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const staff = useStaff();
  const counts = useCounters(staff.id);
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const isSupervisor = staff.role === 'supervisor';

  const allItems: Item[] = [
    { to: '/', label: t('nav.overview'), Icon: GridIcon, group: 'main', end: true, primary: true },
    { to: '/verifications', label: t('nav.verifications'), Icon: ShieldIcon, group: 'review', count: counts.verifications, primary: true },
    { to: '/reports', label: t('nav.reports'), Icon: FlagIcon, group: 'review', count: counts.reports, primary: true },
    { to: '/users', label: t('nav.users'), Icon: UsersIcon, group: 'manage', primary: true },
    { to: '/banned', label: t('nav.banned'), Icon: BanIcon, group: 'manage' },
    { to: '/members', label: t('nav.members'), Icon: UserCogIcon, group: 'manage', supervisorOnly: true },
    { to: '/logs/mine', label: t('nav.myLog'), Icon: ListIcon, group: 'records' },
    { to: '/logs/all', label: t('nav.allLogs'), Icon: ClipboardIcon, group: 'records', supervisorOnly: true },
  ];
  const items = allItems.filter((i) => !i.supervisorOnly || isSupervisor);

  const groups: { key: Group; label?: string }[] = [
    { key: 'main' },
    { key: 'review', label: t('nav.review') },
    { key: 'manage', label: t('nav.manage') },
    { key: 'records', label: t('nav.records') },
  ];
  const secondary = items.filter((i) => !i.primary);
  const moreActive = secondary.some((i) => location.pathname.startsWith(i.to));

  return (
    <div className="min-h-dvh bg-background md:flex">
      {/* ───── القائمة الجانبية: iPad (شريط أيقونات) و كمبيوتر (كاملة) ───── */}
      <aside className="sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-border/70 bg-surface md:flex md:w-[5.75rem] lg:w-72">
        <div className="p-3">
          <div className="hero-gradient flex items-center justify-center gap-3 rounded-2xl p-2.5 lg:justify-start lg:p-3.5">
            <img src="/favicon.svg" alt="" className="size-10 rounded-xl shadow-sm ring-2 ring-hero-ring" />
            <div className="hidden leading-tight lg:block">
              <div className="text-lg font-bold">{t('app.name')}</div>
              <div className="text-xs text-hero-fg-2">{t('app.committee')}</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-4 lg:px-3" aria-label={t('nav.menu')}>
          {groups.map((g) => {
            const groupItems = items.filter((i) => i.group === g.key);
            if (!groupItems.length) return null;
            return (
              <div key={g.key} className="space-y-1">
                {g.label && <div className="hidden px-3 pb-1 text-[11px] font-bold tracking-wide text-muted uppercase lg:block">{g.label}</div>}
                {g.label && <div className="mx-auto my-2 h-px w-8 bg-border lg:hidden" aria-hidden />}
                {groupItems.map(({ to, label, Icon, count, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    title={label}
                    className={({ isActive }) => cx(
                      'group relative flex items-center rounded-2xl transition-colors duration-200',
                      'flex-col gap-1 px-1 py-2.5 text-center text-[10.5px] font-semibold leading-tight',
                      'lg:flex-row lg:gap-3 lg:px-3 lg:py-2.5 lg:text-start lg:text-sm',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25'
                        : 'text-foreground-2 hover:bg-surface-2 hover:text-foreground',
                    )}
                  >
                    <span className="relative">
                      <Icon className="size-[22px] lg:size-5" />
                      {!!count && <span className="absolute -top-2 -end-3 lg:hidden"><CountBadge n={count} /></span>}
                    </span>
                    <span className="line-clamp-2 lg:flex-1 lg:truncate">{label}</span>
                    {!!count && <span className="hidden lg:inline-flex"><CountBadge n={count} /></span>}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-border/70 p-3">
          <div className="flex items-center justify-center gap-3 lg:justify-start">
            <Initials name={staff.full_name} className="size-10 text-sm" />
            <div className="hidden min-w-0 flex-1 lg:block">
              <div className="truncate text-sm font-semibold">{staff.full_name}</div>
              <div className="flex items-center gap-2">
                <span className="ltr-nums truncate text-xs text-muted">@{staff.username}</span>
                <Badge tone={isSupervisor ? 'teal' : 'slate'}>{t(`roles.${staff.role}`)}</Badge>
              </div>
            </div>
          </div>
          <div className="flex flex-col items-center gap-2 lg:flex-row lg:justify-between">
            {/* القائمة تمتد نحو المحتوى، لا خارج الشاشة */}
            <div className="lg:hidden"><LanguageSwitcher up align="start" compact /></div>
            <div className="hidden lg:block"><LanguageSwitcher up align="start" /></div>
            <button
              onClick={signOut}
              title={t('nav.signOut')}
              className="flex h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-danger hover:bg-danger-soft"
            >
              <LogoutIcon className="size-5 rtl:rotate-180" />
              <span className="hidden lg:inline">{t('nav.signOut')}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ───── الهاتف: شريط علوي ───── */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border/70 bg-surface/90 px-4 py-2.5 backdrop-blur-xl md:hidden"
        style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-9 rounded-xl" />
          <div className="leading-tight">
            <div className="font-bold">{t('app.name')}</div>
            <div className="text-[11px] text-muted">{t('app.committee')}</div>
          </div>
        </div>
        <LanguageSwitcher />
      </header>

      <main className="min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 md:pb-10 lg:px-10 lg:pt-8">
        <div className="mx-auto max-w-7xl">
          <Outlet />
        </div>
      </main>

      {/* ───── الهاتف: شريط التنقل السفلي ───── */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-surface/90 shadow-[0_-4px_20px_-8px_rgb(0_0_0/0.12)] backdrop-blur-xl md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        aria-label={t('nav.menu')}
      >
        <div className="grid grid-cols-5">
          {items.filter((i) => i.primary).map(({ to, label, Icon, count, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('flex min-h-14 flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[10.5px] font-semibold', isActive ? 'text-link' : 'text-muted')}
            >
              {({ isActive }) => (
                <>
                  <span className={cx('relative flex h-8 w-12 items-center justify-center rounded-full transition-colors', isActive && 'bg-primary-soft')}>
                    <Icon className="size-[22px]" />
                    {!!count && <span className="absolute -top-1 end-0"><CountBadge n={count} /></span>}
                  </span>
                  <span className="max-w-full truncate px-0.5">{label}</span>
                </>
              )}
            </NavLink>
          ))}
          <button
            onClick={() => setMoreOpen(true)}
            className={cx('flex min-h-14 flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[10.5px] font-semibold', moreActive ? 'text-link' : 'text-muted')}
            aria-haspopup="dialog"
          >
            <span className={cx('flex h-8 w-12 items-center justify-center rounded-full', moreActive && 'bg-primary-soft')}><MoreIcon className="size-[22px]" /></span>
            {t('nav.more')}
          </button>
        </div>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title={t('nav.more')}>
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
          <Initials name={staff.full_name} className="size-11" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{staff.full_name}</div>
            <div className="ltr-nums text-xs text-muted">@{staff.username}</div>
          </div>
          <Badge tone={isSupervisor ? 'teal' : 'slate'}>{t(`roles.${staff.role}`)}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {secondary.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) => cx(
                'flex min-h-20 flex-col items-start justify-between gap-2 rounded-2xl p-3 text-sm font-semibold ring-1 transition-colors',
                isActive ? 'bg-primary text-primary-foreground ring-primary' : 'bg-surface text-foreground ring-border/70 hover:bg-surface-2',
              )}
            >
              <Icon className="size-6" />
              {label}
            </NavLink>
          ))}
        </div>
        <button
          onClick={signOut}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-danger-soft text-sm font-semibold text-danger"
        >
          <LogoutIcon className="size-5 rtl:rotate-180" />
          {t('nav.signOut')}
        </button>
      </Modal>
    </div>
  );
}
