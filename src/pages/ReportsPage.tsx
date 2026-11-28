// قائمة البلاغات (03 §5). البلاغات التي يكون العضو طرفاً فيها لا تظهر له (RLS).
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedList, Amount, Card, Empty, ErrorBox, Loading, PageHeader, ReportStatusBadge, Tabs, TradeStatusBadge } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { useRealtimeReload } from '../hooks/useRealtimeReload';
import { must } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Currency, ReportStatus, TradeStatus } from '../lib/types';

type Row = {
  id: string;
  status: ReportStatus;
  created_at: string;
  reporter: { full_name: string } | null;
  reported: { full_name: string } | null;
  trade: { amount: number; status: TradeStatus; offer: { have_currency: Currency } | null } | null;
};

type Tab = 'open' | 'handled';

export function ReportsPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'handled' ? 'handled' : 'open';

  const { data, error, loading, reload } = useAsync(async () => {
    let q = supabase
      .from('reports')
      .select(`id, status, created_at,
        reporter:profiles!reports_reporter_id_fkey(full_name),
        reported:profiles!reports_reported_id_fkey(full_name),
        trade:trades(amount, status, offer:offers!trades_offer_id_fkey(have_currency))`)
      .limit(300);
    q = tab === 'open' ? q.eq('status', 'open').order('created_at', { ascending: true }) : q.neq('status', 'open').order('created_at', { ascending: false });
    return must(await q) as unknown as Row[];
  }, [tab]);

  useRealtimeReload(['reports'], reload);

  return (
    <>
      <PageHeader title={t('reports.title')} />
      <Tabs
        tabs={[{ key: 'open' as Tab, label: t('reports.tabs.open') }, { key: 'handled' as Tab, label: t('reports.tabs.handled') }]}
        value={tab}
        onChange={(k) => setParams({ tab: k })}
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.length === 0 ? (
        <Card><Empty>{t('reports.empty')}</Empty></Card>
      ) : (
        <AnimatedList key={tab} className="space-y-2">
          {data?.map((r) => (
            <li key={r.id}>
              <Link to={`/reports/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 shadow-sm ring-1 ring-border transition hover:ring-primary">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                    <span>{r.reporter?.full_name}</span>
                    <span aria-hidden className="inline-block text-muted rtl:rotate-180">→</span>
                    <span className="text-danger">{r.reported?.full_name}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {r.trade && <TradeStatusBadge status={r.trade.status} />}
                    {r.status !== 'open' && <ReportStatusBadge status={r.status} />}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 text-sm">
                  {r.trade?.offer && <Amount value={r.trade.amount} currency={r.trade.offer.have_currency} />}
                  <span className="ltr-nums text-muted">{fmtDateTime(r.created_at, i18n.language)}</span>
                </div>
              </Link>
            </li>
          ))}
        </AnimatedList>
      )}
    </>
  );
}
