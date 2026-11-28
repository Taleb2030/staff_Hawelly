// قائمة طلبات التوثيق (03 §4)
// طلب الحساب المرتبط بالعضو لا يظهر له إطلاقاً (RLS).
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedList, Badge, Card, Empty, ErrorBox, Loading, PageHeader, Phone, Tabs } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { useRealtimeReload } from '../hooks/useRealtimeReload';
import { must } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { VerifStatus } from '../lib/types';

type Row = {
  id: string;
  user_id: string;
  whatsapp: string;
  created_at: string;
  reviewed_at: string | null;
  reject_reason: string | null;
  profile: { full_name: string; username: string } | null;
};

const TABS: VerifStatus[] = ['pending', 'approved', 'rejected'];

export function VerificationsPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get('tab') as VerifStatus) ? params.get('tab') : 'pending') as VerifStatus;

  const { data, error, loading, reload } = useAsync(async () => {
    const [rows, banned] = await Promise.all([
      supabase
        .from('verification_requests')
        .select('id, user_id, whatsapp, created_at, reviewed_at, reject_reason, profile:profiles(full_name, username)')
        .eq('status', tab)
        .order('created_at', { ascending: tab === 'pending' }) // في الانتظار: الأقدم أولاً
        .limit(300),
      supabase.from('banned_identities').select('whatsapp'),
    ]);
    const bannedSet = new Set((must(banned) as { whatsapp: string | null }[]).map((b) => b.whatsapp).filter(Boolean));
    return { rows: must(rows) as unknown as Row[], bannedSet };
  }, [tab]);

  useRealtimeReload(['verification_requests'], reload);

  return (
    <>
      <PageHeader title={t('verifications.title')} />
      <Tabs
        tabs={TABS.map((k) => ({ key: k, label: t(`verifications.tabs.${k}`) }))}
        value={tab}
        onChange={(k) => setParams({ tab: k })}
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.rows.length === 0 ? (
        <Card><Empty>{t('verifications.empty')}</Empty></Card>
      ) : (
        <AnimatedList key={tab} className="space-y-2">
          {data?.rows.map((r) => (
            <li key={r.id}>
              <Link to={`/verifications/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 shadow-sm ring-1 ring-border transition hover:ring-primary">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{r.profile?.full_name}</span>
                    <span className="ltr-nums text-sm text-muted">@{r.profile?.username}</span>
                    {data.bannedSet.has(r.whatsapp) && <Badge tone="red">⚠ {t('verifications.bannedNumber')}</Badge>}
                  </div>
                  <div className="mt-0.5 text-sm text-muted"><Phone value={r.whatsapp} /></div>
                  {tab === 'rejected' && r.reject_reason && <div className="mt-1 text-sm text-danger">{r.reject_reason}</div>}
                </div>
                <div className="text-end text-sm text-muted">
                  <div>{t('verifications.submittedAt')}: <span className="ltr-nums">{fmtDateTime(r.created_at, i18n.language)}</span></div>
                  {r.reviewed_at && <div>{t('verifications.reviewedAt')}: <span className="ltr-nums">{fmtDateTime(r.reviewed_at, i18n.language)}</span></div>}
                </div>
              </Link>
            </li>
          ))}
        </AnimatedList>
      )}
    </>
  );
}
