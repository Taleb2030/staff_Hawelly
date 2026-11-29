// صفحة البلاغ (03 §5)
// المحادثة لا تُقرأ إلا بعد staff_open_report_chat (يُسجَّل في كل مرة، A17).
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChatView } from '../components/ChatView';
import { BanDialog } from '../components/dialogs';
import {
  Amount, Button, Card, Empty, ErrorBox, Field, InfoRow, Loading, Modal, Notice, PageHeader, Phone,
  ReportStatusBadge, Stars, TextArea, TradeStatusBadge, UserStatusBadge, VerifiedMark, WhatsappButton,
} from '../components/ui';
import { useAction, useAsync } from '../hooks/useAsync';
import { useStaffNames } from '../hooks/useNames';
import { must, rpc, signedUrls } from '../lib/api';
import { fmtDateTime, fmtNumber, otherCurrency } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Currency, Message, Profile, Report, Trade } from '../lib/types';
import { textDir } from '../lib/textDir';

type Party = { profile: Profile; whatsapp: string | null };

type Loaded = {
  report: Report;
  trade: Trade;
  currency: Currency;
  owner: Party;
  taker: Party;
  previous: Report[];
};

/** الواتساب من آخر طلب موافَق عليه، وإلا آخر طلب */
function pickWhatsapp(rows: { user_id: string; whatsapp: string; status: string }[], userId: string): string | null {
  const mine = rows.filter((r) => r.user_id === userId);
  return (mine.find((r) => r.status === 'approved') ?? mine[0])?.whatsapp ?? null;
}

export function ReportDetailPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const staffNames = useStaffNames();
  const [chat, setChat] = useState<{ messages: Message[]; urls: Record<string, string> } | null>(null);
  const [banOpen, setBanOpen] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [note, setNote] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const openChat = useAction();
  const resolve = useAction();

  const { data, error, loading, reload } = useAsync<Loaded | null>(async () => {
    const report = must(await supabase.from('reports').select('*').eq('id', id).maybeSingle()) as Report | null;
    if (!report) return null;
    const trade = must(await supabase.from('trades').select('*').eq('id', report.trade_id).single()) as Trade;
    const [offerRes, profilesRes, verifRes, previousRes] = await Promise.all([
      supabase.from('offers').select('have_currency').eq('id', trade.offer_id).single(),
      supabase.from('profiles').select('*').in('id', [trade.owner_id, trade.taker_id]),
      supabase.from('verification_requests').select('user_id, whatsapp, status').in('user_id', [trade.owner_id, trade.taker_id]).order('created_at', { ascending: false }),
      supabase.from('reports').select('*').eq('reported_id', report.reported_id).neq('id', report.id).order('created_at', { ascending: false }),
    ]);
    const profiles = must(profilesRes) as Profile[];
    const verif = must(verifRes) as { user_id: string; whatsapp: string; status: string }[];
    const party = (uid: string): Party => ({ profile: profiles.find((p) => p.id === uid)!, whatsapp: pickWhatsapp(verif, uid) });
    return {
      report,
      trade,
      currency: (must(offerRes) as { have_currency: Currency }).have_currency,
      owner: party(trade.owner_id),
      taker: party(trade.taker_id),
      previous: must(previousRes) as Report[],
    };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return (<><PageHeader title={t('reports.title')} back="/reports" /><Card><Empty>{t('common.notFound')}</Empty></Card></>);

  const { report, trade, currency, owner, taker, previous } = data;
  const isOpen = report.status === 'open';
  const nameOf = (uid: string) => (uid === owner.profile.id ? owner.profile.full_name : taker.profile.full_name);
  const roleOf = (uid: string) => (uid === report.reporter_id ? t('reports.reporter') : t('reports.reported'));

  const loadChat = async () => {
    await openChat.run(async () => {
      await rpc('staff_open_report_chat', { p_report_id: report.id }); // يُسجَّل في السجل
      const messages = must(await supabase.from('messages').select('*').eq('trade_id', trade.id).order('created_at')) as Message[];
      const paths = messages.map((m) => m.media_path).filter((p): p is string => !!p);
      const urls = await signedUrls('chat-media', paths);
      setChat({ messages, urls });
      return true;
    });
  };

  const doResolve = async () => {
    const r = await resolve.run(() => rpc('staff_resolve_report', { p_report_id: report.id, p_note: note.trim() }));
    if (r !== undefined) {
      setResolveOpen(false);
      setDone(t('reports.resolvedDone'));
      reload();
    }
  };

  const PartyCard = ({ p, role }: { p: Party; role: string }) => (
    <div className="space-y-2 rounded-lg p-3 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">{role} · {roleOf(p.profile.id)}</span>
        <UserStatusBadge status={p.profile.status} />
      </div>
      <Link to={`/users/${p.profile.id}`} className="flex items-center gap-1.5 font-semibold hover:underline">
        {p.profile.full_name} <VerifiedMark status={p.profile.status} />
      </Link>
      <div className="flex flex-wrap items-center gap-3 text-sm text-foreground-2">
        <Stars avg={p.profile.rating_avg} count={p.profile.rating_count} />
        <span><span className="ltr-nums">{fmtNumber(p.profile.completed_trades, 0)}</span> {t('profile.trades')}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Phone value={p.whatsapp} />
        {p.whatsapp && <WhatsappButton phone={p.whatsapp} />}
      </div>
    </div>
  );

  return (
    <>
      <PageHeader title={`${nameOf(report.reporter_id)} → ${nameOf(report.reported_id)}`} back="/reports" actions={<ReportStatusBadge status={report.status} />} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('reports.description')}>
            <p dir={textDir(report.description)} className="whitespace-pre-wrap text-start text-sm text-foreground">{report.description}</p>
            <p className="ltr-nums mt-2 text-xs text-muted">{fmtDateTime(report.created_at, lang)}</p>
          </Card>

          <Card title={t('reports.chat')}>
            {!chat ? (
              <div className="space-y-3 text-center">
                <p className="text-sm text-muted">{t('reports.showChatHint')}</p>
                <Button variant="primary" loading={openChat.busy} onClick={loadChat}>{t('reports.showChat')}</Button>
                <ErrorBox error={openChat.error} />
              </div>
            ) : (
              <div className="space-y-3">
                <Notice tone="warning">🔒 {t('reports.chatWarning')}</Notice>
                <ChatView
                  messages={chat.messages}
                  mediaUrls={chat.urls}
                  ownerId={trade.owner_id}
                  names={{ [owner.profile.id]: owner.profile.full_name, [taker.profile.id]: taker.profile.full_name }}
                />
              </div>
            )}
          </Card>

          {previous.length > 0 && (
            <Card title={t('reports.previousReports')}>
              <ul className="divide-y divide-border">
                {previous.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link to={`/reports/${p.id}`} className="min-w-0 flex-1 truncate text-foreground hover:underline">{p.description}</Link>
                    <ReportStatusBadge status={p.status} />
                    <span className="ltr-nums text-muted">{fmtDateTime(p.created_at, lang)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title={t('reports.parties')}>
            <div className="space-y-3">
              <PartyCard p={owner} role={t('reports.owner')} />
              <PartyCard p={taker} role={t('reports.taker')} />
            </div>
          </Card>

          <Card title={t('reports.trade')} actions={<TradeStatusBadge status={trade.status} />}>
            <dl>
              <InfoRow label={t('reports.amounts')}>
                <div className="flex flex-col items-end gap-1">
                  <Amount value={trade.amount} currency={currency} />
                  <span aria-hidden className="text-muted">⇅</span>
                  <Amount value={trade.counter_amount} currency={otherCurrency(currency)} />
                </div>
              </InfoRow>
              <InfoRow label={t('reports.rate')}>{t('reports.rateValue', { rate: fmtNumber(trade.rate, 4) })}</InfoRow>
              <InfoRow label={`${t('reports.owner')}: ${owner.profile.full_name}`}>
                {trade.owner_confirmed_at ? <span className="text-success">✔ {t('reports.confirmed')} · <span className="ltr-nums">{fmtDateTime(trade.owner_confirmed_at, lang)}</span></span> : <span className="text-muted">⏳ {t('reports.notConfirmed')}</span>}
              </InfoRow>
              <InfoRow label={`${t('reports.taker')}: ${taker.profile.full_name}`}>
                {trade.taker_confirmed_at ? <span className="text-success">✔ {t('reports.confirmed')} · <span className="ltr-nums">{fmtDateTime(trade.taker_confirmed_at, lang)}</span></span> : <span className="text-muted">⏳ {t('reports.notConfirmed')}</span>}
              </InfoRow>
              <InfoRow label={t('reports.startedAt')}><span className="ltr-nums">{fmtDateTime(trade.started_at, lang)}</span></InfoRow>
              <InfoRow label={t('reports.expiresAt')}><span className="ltr-nums">{fmtDateTime(trade.expires_at, lang)}</span></InfoRow>
              {trade.closed_at && <InfoRow label={t('reports.closedAt')}><span className="ltr-nums">{fmtDateTime(trade.closed_at, lang)}</span></InfoRow>}
            </dl>
          </Card>

          {done && <Notice tone="success">{done}</Notice>}

          {isOpen ? (
            <Card title={t('reports.decisions')}>
              <div className="space-y-3">
                <Notice tone="warning">⚠ {t('reports.reviewReminder')}</Notice>
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" onClick={() => setBanOpen(true)}>{t('reports.ban')} {nameOf(report.reported_id)}</Button>
                  <Button onClick={() => { setNote(''); setResolveOpen(true); }}>{t('reports.resolve')}</Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title={t('reports.decisions')}>
              <dl>
                <InfoRow label={t('profile.status')}><ReportStatusBadge status={report.status} /></InfoRow>
                {report.handled_by && <InfoRow label={t('reports.handledBy')}>{staffNames[report.handled_by]?.full_name ?? '—'}</InfoRow>}
                {report.handled_at && <InfoRow label={t('banned.bannedAt')}><span className="ltr-nums">{fmtDateTime(report.handled_at, lang)}</span></InfoRow>}
                {report.resolution_note && <InfoRow label={t('reports.resolutionNote')}>{report.resolution_note}</InfoRow>}
              </dl>
            </Card>
          )}
        </div>
      </div>

      <BanDialog
        open={banOpen}
        onClose={() => setBanOpen(false)}
        reportId={report.id}
        candidates={[
          { id: report.reported_id, full_name: nameOf(report.reported_id), roleLabel: t('reports.reported') },
          { id: report.reporter_id, full_name: nameOf(report.reporter_id), roleLabel: t('reports.reporter') },
        ]}
        onDone={() => { setBanOpen(false); setDone(t('ban.done')); reload(); }}
      />

      <Modal
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title={t('reports.resolveTitle')}
        footer={
          <>
            <Button onClick={() => setResolveOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={resolve.busy} disabled={!note.trim()} onClick={doResolve}>{t('reports.resolve')}</Button>
          </>
        }
      >
        <Field label={t('reports.resolveNote')}>{(fid) => <TextArea id={fid} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />}</Field>
        <ErrorBox error={resolve.error} />
      </Modal>
    </>
  );
}
