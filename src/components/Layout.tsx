// الهيكل: قائمة جانبية (كمبيوتر) أو شريط أفقي (هاتف)، مع العدّادات المباشرة
import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth, useStaff } from '../auth/AuthProvider';
import { useCounters } from '../hooks/useCounters';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Badge, Button, CountBadge, cx } from './ui';

type Item = { to: string; label: string; count?: number; supervisorOnly?: boolean };

export function Layout() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const staff = useStaff();
  const counts = useCounters(staff.id);
  const isSupervisor = staff.role === 'supervisor';

  const items: Item[] = [
    { to: '/verifications', label: t('nav.verifications'), count: counts.verifications },
    { to: '/reports', label: t('nav.reports'), count: counts.reports },
    { to: '/users', label: t('nav.users') },
    { to: '/banned', label: t('nav.banned') },
    { to: '/logs/mine', label: t('nav.myLog') },
    { to: '/logs/all', label: t('nav.allLogs'), supervisorOnly: true },
    { to: '/members', label: t('nav.members'), supervisorOnly: true },
  ].filter((i) => !i.supervisorOnly || isSupervisor);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cx(
      'flex min-h-10 shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors',
      isActive ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'text-foreground-2 hover:bg-surface-2 hover:text-foreground',
    );

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="border-b border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-e lg:border-b-0">
        <div className="hero-gradient flex items-center justify-between gap-2 px-4 py-4 text-white lg:m-3 lg:rounded-2xl">
          <div className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="size-9 rounded-xl ring-2 ring-white/30" />
            <div className="leading-tight">
              <div className="text-lg font-bold">{t('app.name')}</div>
              <div className="text-xs text-white/90">{t('app.committee')}</div>
            </div>
          </div>
          <LanguageSwitcher className="lg:hidden" />
        </div>

        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              <span>{item.label}</span>
              {!!item.count && <CountBadge n={item.count} />}
            </NavLink>
          ))}
        </nav>

        <div className="hidden border-t border-border p-4 lg:block">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{staff.full_name}</div>
              <div className="ltr-nums truncate text-xs text-muted">@{staff.username}</div>
            </div>
            <Badge tone={isSupervisor ? 'teal' : 'slate'}>{t(`roles.${staff.role}`)}</Badge>
          </div>
          <div className="flex items-center justify-between gap-2">
            <LanguageSwitcher />
            <Button size="sm" variant="ghost" onClick={signOut}>{t('nav.signOut')}</Button>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
        <div className="mt-8 flex items-center justify-between border-t border-border pt-4 text-sm lg:hidden">
          <span className="text-foreground-2">{staff.full_name} · {t(`roles.${staff.role}`)}</span>
          <Button size="sm" variant="ghost" onClick={signOut}>{t('nav.signOut')}</Button>
        </div>
      </main>
    </div>
  );
}
