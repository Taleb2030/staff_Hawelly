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
      'flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      isActive ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100',
    );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-e lg:border-b-0">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="size-8" />
            <div className="leading-tight">
              <div className="font-bold text-slate-900">{t('app.name')}</div>
              <div className="text-xs text-slate-500">{t('app.committee')}</div>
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

        <div className="hidden border-t border-slate-100 p-4 lg:block">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{staff.full_name}</div>
              <div className="ltr-nums truncate text-xs text-slate-500">@{staff.username}</div>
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
        <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4 text-sm lg:hidden">
          <span className="text-slate-600">{staff.full_name} · {t(`roles.${staff.role}`)}</span>
          <Button size="sm" variant="ghost" onClick={signOut}>{t('nav.signOut')}</Button>
        </div>
      </main>
    </div>
  );
}
