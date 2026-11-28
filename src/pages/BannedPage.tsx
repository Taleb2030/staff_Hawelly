// المحظورون (03 §7). رفع الحظر لأي عضو (بدون تضارب).
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStaff } from '../auth/AuthProvider';
import { UnbanDialog } from '../components/dialogs';
import { AnimatedList, Button, Card, Empty, ErrorBox, Loading, Notice, PageHeader, Phone, Tabs } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { useStaffNames } from '../hooks/useNames';
import { must } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { BannedIdentity } from '../lib/types';

type Row = BannedIdentity & { user: { full_name: string; username: string } | null };
type Tab = 'active' | 'lifted';

export function BannedPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const staff = useStaff();
  const staffNames = useStaffNames();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'lifted' ? 'lifted' : 'active';
  const [unban, setUnban] = useState<Row | null>(null);
  const [done, setDone] = useState(false);

  const { data, error, loading, reload } = useAsync(async () => {
    let q = supabase.from('banned_identities').select('*, user:profiles(full_name, username)').limit(500);
    q = tab === 'active'
      ? q.is('lifted_at', null).order('created_at', { ascending: false })
      : q.not('lifted_at', 'is', null).order('lifted_at', { ascending: false });
    return must(await q) as unknown as Row[];
  }, [tab]);

  return (
    <>
      <PageHeader title={t('banned.title')} />
      <Tabs
        tabs={[{ key: 'active' as Tab, label: t('banned.tabs.active') }, { key: 'lifted' as Tab, label: t('banned.tabs.lifted') }]}
        value={tab}
        onChange={(k) => { setDone(false); setParams({ tab: k }); }}
      />
      {done && <div className="mb-3"><Notice tone="success">{t('unban.done')}</Notice></div>}
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.length === 0 ? (
        <Card><Empty>{t('banned.empty')}</Empty></Card>
      ) : (
        <AnimatedList key={tab} className="space-y-2">
          {data?.map((b) => (
            <li key={b.id} className="rounded-xl bg-surface px-4 py-3 shadow-sm ring-1 ring-border">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <Link to={`/users/${b.user_id}`} className="font-semibold hover:underline">{b.user?.full_name}</Link>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground-2">
                    <span>{t('banned.whatsapp')}: <Phone value={b.whatsapp} /></span>
                    <span>{t('banned.passport')}: <span className="ltr-nums font-mono">{b.passport_number ?? '—'}</span></span>
                  </div>
                  <p className="text-sm text-foreground"><span className="text-muted">{t('banned.reason')}:</span> {b.reason}</p>
                  <p className="text-xs text-muted">
                    {t('banned.bannedBy')}: {staffNames[b.banned_by]?.full_name ?? '—'} · <span className="ltr-nums">{fmtDateTime(b.created_at, lang)}</span>
                    {b.report_id && <> · <Link to={`/reports/${b.report_id}`} className="text-link hover:underline">{t('banned.report')} ↗</Link></>}
                  </p>
                  {b.lifted_at && (
                    <p className="text-xs text-success">
                      {t('banned.liftedBy')}: {staffNames[b.lifted_by ?? '']?.full_name ?? '—'} · <span className="ltr-nums">{fmtDateTime(b.lifted_at, lang)}</span>
                      {b.lift_reason && <> · {t('banned.liftReason')}: {b.lift_reason}</>}
                    </p>
                  )}
                </div>
                {tab === 'active' && staff.linked_profile_id !== b.user_id && (
                  <Button size="sm" variant="primary" onClick={() => setUnban(b)}>{t('unban.submit')}</Button>
                )}
              </div>
            </li>
          ))}
        </AnimatedList>
      )}
      {unban && (
        <UnbanDialog
          open
          onClose={() => setUnban(null)}
          userId={unban.user_id}
          name={unban.user?.full_name ?? ''}
          onDone={() => { setUnban(null); setDone(true); reload(); }}
        />
      )}
    </>
  );
}
