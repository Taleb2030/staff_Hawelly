// السجل (03 §8). "سجلي" لكل عضو، و"سجل كل الأعضاء" للمشرف فقط (RLS تفرض ذلك أيضاً).
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStaff } from '../auth/AuthProvider';
import { Button, Card, Empty, ErrorBox, Field, Input, Loading, Notice, PageHeader, Select } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { loadProfileNames, useStaffNames } from '../hooks/useNames';
import { must } from '../lib/api';
import { textDir } from '../lib/textDir';
import { fmtDateTime, shortId } from '../lib/format';
import { supabase } from '../lib/supabase';
import { STAFF_ACTIONS, type StaffAction, type StaffLog } from '../lib/types';

const PAGE = 100;

function targetLink(log: StaffLog): string | null {
  if (!log.target_id) return null;
  if (log.action === 'verify' || log.action === 'reject_verification') return `/verifications/${log.target_id}`;
  if (log.action === 'open_report_chat' || log.action === 'resolve_report') return `/reports/${log.target_id}`;
  return null;
}

const MEMBER_ACTIONS: StaffAction[] = ['create_member', 'deactivate_member', 'activate_member', 'delete_member', 'reset_member_password'];

export function LogsPage({ scope }: { scope: 'mine' | 'all' }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const staff = useStaff();
  const staffNames = useStaffNames();
  const [params, setParams] = useSearchParams();
  const action = (params.get('action') ?? '') as StaffAction | '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const member = scope === 'all' ? params.get('member') ?? '' : staff.id;
  const [pages, setPages] = useState(1);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setPages(1);
    setParams(next);
  };

  const { data, error, loading, reload } = useAsync(async () => {
    let q = supabase.from('staff_logs').select('*').order('created_at', { ascending: false }).range(0, pages * PAGE);
    if (member) q = q.eq('staff_id', member);
    if (action) q = q.eq('action', action);
    if (from) q = q.gte('created_at', new Date(`${from}T00:00:00`).toISOString());
    if (to) q = q.lte('created_at', new Date(`${to}T23:59:59.999`).toISOString());
    const rows = must(await q) as StaffLog[];
    const hasMore = rows.length > pages * PAGE;
    const logs = rows.slice(0, pages * PAGE);
    const names = await loadProfileNames(logs.map((l) => l.target_user_id));
    return { logs, hasMore, names };
  }, [scope, member, action, from, to, pages]);

  const targetLabel = (log: StaffLog, names: Record<string, { full_name: string }>) => {
    if (MEMBER_ACTIONS.includes(log.action) && log.target_id) return staffNames[log.target_id]?.full_name ?? shortId(log.target_id);
    if (log.target_user_id) return names[log.target_user_id]?.full_name ?? shortId(log.target_user_id);
    return shortId(log.target_id);
  };

  const exportCsv = () => {
    if (!data) return;
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = [t('logs.time'), t('logs.member'), t('logs.action'), t('logs.target'), 'target_id', t('logs.note')];
    const lines = data.logs.map((l) => [
      l.created_at,
      staffNames[l.staff_id]?.full_name ?? l.staff_id,
      t(`logs.actions.${l.action}`),
      targetLabel(l, data.names),
      l.target_id ?? '',
      l.note ?? '',
    ].map((v) => esc(String(v))).join(','));
    // BOM حتى يفتح Excel العربية بشكل صحيح
    const blob = new Blob(['﻿' + [header.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hawwili-staff-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const members = Object.values(staffNames).sort((a, b) => a.full_name.localeCompare(b.full_name));

  return (
    <>
      <PageHeader
        title={scope === 'mine' ? t('logs.myTitle') : t('logs.allTitle')}
        actions={scope === 'all' && <Button onClick={exportCsv} disabled={!data?.logs.length}>{t('common.exportCsv')}</Button>}
      />
      <div className="mb-3"><Notice>{t('logs.readOnly')}</Notice></div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {scope === 'all' && (
          <Field label={t('logs.member')}>
            {(id) => (
              <Select id={id} value={member} onChange={(e) => setFilter('member', e.target.value)}>
                <option value="">{t('common.all')}</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('logs.action')}>
          {(id) => (
            <Select id={id} value={action} onChange={(e) => setFilter('action', e.target.value)}>
              <option value="">{t('common.all')}</option>
              {STAFF_ACTIONS.map((a) => <option key={a} value={a}>{t(`logs.actions.${a}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('common.from')}>{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFilter('from', e.target.value)} />}</Field>
        <Field label={t('common.to')}>{(id) => <Input id={id} type="date" value={to} onChange={(e) => setFilter('to', e.target.value)} />}</Field>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.logs.length === 0 ? (
        <Card><Empty>{t('logs.empty')}</Empty></Card>
      ) : (
        <div className="overflow-hidden rounded-[1.5rem] bg-surface shadow-card ring-1 ring-border/70">
          {/* الهاتف: بطاقات بدل الجدول (بدون تمرير أفقي) */}
          <ul className="divide-y divide-border/70 md:hidden">
            {data?.logs.map((l) => {
              const link = targetLink(l) ?? (l.target_user_id ? `/users/${l.target_user_id}` : null);
              const label = targetLabel(l, data.names);
              return (
                <li key={l.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-semibold text-foreground">{t(`logs.actions.${l.action}`)}</span>
                    <span className="ltr-nums shrink-0 text-xs text-muted">{fmtDateTime(l.created_at, lang)}</span>
                  </div>
                  <div className="text-sm">
                    {link ? <Link to={link} className="text-link hover:underline">{label}</Link> : <span className="text-foreground-2">{label}</span>}
                    {scope === 'all' && <span className="text-muted"> · {staffNames[l.staff_id]?.full_name ?? shortId(l.staff_id)}</span>}
                  </div>
                  {l.note && <p dir={textDir(l.note)} className="text-start text-sm text-foreground-2">{l.note}</p>}
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-foreground-2">
              <tr>
                <th className="px-3 py-2 text-start font-medium">{t('logs.time')}</th>
                {scope === 'all' && <th className="px-3 py-2 text-start font-medium">{t('logs.member')}</th>}
                <th className="px-3 py-2 text-start font-medium">{t('logs.action')}</th>
                <th className="px-3 py-2 text-start font-medium">{t('logs.target')}</th>
                <th className="px-3 py-2 text-start font-medium">{t('logs.note')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data?.logs.map((l) => {
                const link = targetLink(l);
                const label = targetLabel(l, data.names);
                return (
                  <tr key={l.id} className="align-top">
                    <td className="ltr-nums px-3 py-2 whitespace-nowrap text-muted">{fmtDateTime(l.created_at, lang)}</td>
                    {scope === 'all' && <td className="px-3 py-2">{staffNames[l.staff_id]?.full_name ?? shortId(l.staff_id)}</td>}
                    <td className="px-3 py-2 font-medium">{t(`logs.actions.${l.action}`)}</td>
                    <td className="px-3 py-2">
                      {link ? <Link to={link} className="text-link hover:underline">{label}</Link>
                        : l.target_user_id ? <Link to={`/users/${l.target_user_id}`} className="text-link hover:underline">{label}</Link>
                        : label}
                    </td>
                    <td className="px-3 py-2 text-foreground-2">{l.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {data?.hasMore && (
            <div className="border-t border-border p-3 text-center">
              <Button size="sm" loading={loading} onClick={() => setPages((p) => p + 1)}>{t('common.loadMore')}</Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
