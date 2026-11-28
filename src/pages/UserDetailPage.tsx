// صفحة المستخدم (03 §6): بدون المحادثات (تُفتح من صفحة البلاغ فقط).
// تضارب المصالح: الأزرار معطّلة على الحساب المرتبط بالعضو.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStaff } from '../auth/AuthProvider';
import { BanDialog, ConfirmDialog, PasswordReveal, UnbanDialog } from '../components/dialogs';
import { ImageGrid } from '../components/ImageViewer';
import {
  Amount, Button, Card, Empty, ErrorBox, InfoRow, Loading, Notice, PageHeader, Phone, ReportStatusBadge,
  Stars, TradeStatusBadge, UserStatusBadge, VerifStatusBadge, VerifiedMark, WhatsappButton,
} from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { loadProfileNames, useStaffNames } from '../hooks/useNames';
import { invokeFn, must, signedUrls } from '../lib/api';
import { fmtDate, fmtDateTime, fmtNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { BannedIdentity, Currency, Profile, Report, TradeStatus, VerificationRequest } from '../lib/types';

type TradeRow = {
  id: string;
  owner_id: string;
  taker_id: string;
  amount: number;
  status: TradeStatus;
  started_at: string;
  closed_at: string | null;
  offer: { have_currency: Currency } | null;
};

type Loaded = {
  profile: Profile;
  requests: VerificationRequest[];
  photoUrls: Record<string, string>;
  reports: Report[];
  trades: TradeRow[];
  activeBan: BannedIdentity | null;
  names: Record<string, { full_name: string; username: string }>;
};

export function UserDetailPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const staff = useStaff();
  const staffNames = useStaffNames();
  const [banOpen, setBanOpen] = useState(false);
  const [unbanOpen, setUnbanOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const { data, error, loading, reload } = useAsync<Loaded | null>(async () => {
    const profile = must(await supabase.from('profiles').select('*').eq('id', id).maybeSingle()) as Profile | null;
    if (!profile) return null;
    const [reqRes, repRes, tradeRes, banRes] = await Promise.all([
      supabase.from('verification_requests').select('*').eq('user_id', id).order('created_at', { ascending: false }),
      supabase.from('reports').select('*').or(`reporter_id.eq.${id},reported_id.eq.${id}`).order('created_at', { ascending: false }),
      supabase.from('trades')
        .select('id, owner_id, taker_id, amount, status, started_at, closed_at, offer:offers!trades_offer_id_fkey(have_currency)')
        .or(`owner_id.eq.${id},taker_id.eq.${id}`)
        .order('started_at', { ascending: false })
        .limit(100),
      supabase.from('banned_identities').select('*').eq('user_id', id).is('lifted_at', null).maybeSingle(),
    ]);
    const requests = must(reqRes) as VerificationRequest[];
    const reports = must(repRes) as Report[];
    const trades = must(tradeRes) as unknown as TradeRow[];
    const others = [...reports.flatMap((r) => [r.reporter_id, r.reported_id]), ...trades.flatMap((tr) => [tr.owner_id, tr.taker_id])];
    const [photoUrls, names] = await Promise.all([
      signedUrls('passports', requests.flatMap((r) => r.passport_paths)),
      loadProfileNames(others),
    ]);
    return { profile, requests, photoUrls, reports, trades, activeBan: must(banRes) as BannedIdentity | null, names };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return (<><PageHeader title={t('users.title')} back="/users" /><Card><Empty>{t('common.notFound')}</Empty></Card></>);

  const { profile, requests, photoUrls, reports, trades, activeBan, names } = data;
  const conflict = staff.linked_profile_id === profile.id;
  const latest = requests.find((r) => r.status === 'approved') ?? requests[0];
  const passportNumber = requests.find((r) => r.passport_number)?.passport_number;

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-2">{profile.full_name} <VerifiedMark status={profile.status} /></span>}
        back="/users"
        actions={!conflict && (
          <>
            <Button onClick={() => setResetOpen(true)}>{t('users.resetPassword')}</Button>
            {profile.status === 'banned' && activeBan
              ? <Button variant="primary" onClick={() => setUnbanOpen(true)}>{t('unban.submit')}</Button>
              : profile.status !== 'banned' && <Button variant="danger" onClick={() => setBanOpen(true)}>{t('reports.ban')}</Button>}
          </>
        )}
      />

      {conflict && <div className="mb-4"><Notice tone="warning">{t('users.conflict')}</Notice></div>}
      {done && <div className="mb-4"><Notice tone="success">{done}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <dl>
              <InfoRow label={t('profile.username')}><span className="ltr-nums">@{profile.username}</span></InfoRow>
              <InfoRow label={t('profile.status')}><UserStatusBadge status={profile.status} /></InfoRow>
              <InfoRow label={t('profile.rating')}><Stars avg={profile.rating_avg} count={profile.rating_count} /></InfoRow>
              <InfoRow label={t('profile.trades')}><span className="ltr-nums">{fmtNumber(profile.completed_trades, 0)}</span></InfoRow>
              <InfoRow label={t('profile.memberSince')}><span className="ltr-nums">{fmtDate(profile.created_at, lang)}</span></InfoRow>
              {latest && <InfoRow label={t('verifications.whatsapp')}><Phone value={latest.whatsapp} /></InfoRow>}
              {passportNumber && <InfoRow label={t('users.passportNumber')}><span className="ltr-nums font-mono">{passportNumber}</span></InfoRow>}
            </dl>
            {latest && <div className="mt-3"><WhatsappButton phone={latest.whatsapp} /></div>}
          </Card>

          {activeBan && (
            <Card title={t('banned.tabs.active')}>
              <dl>
                <InfoRow label={t('banned.reason')}>{activeBan.reason}</InfoRow>
                <InfoRow label={t('banned.bannedBy')}>{staffNames[activeBan.banned_by]?.full_name ?? '—'}</InfoRow>
                <InfoRow label={t('banned.bannedAt')}><span className="ltr-nums">{fmtDateTime(activeBan.created_at, lang)}</span></InfoRow>
                {activeBan.report_id && <InfoRow label={t('banned.report')}><Link to={`/reports/${activeBan.report_id}`} className="text-brand-700 hover:underline">↗</Link></InfoRow>}
              </dl>
            </Card>
          )}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <Card title={t('users.verificationHistory')}>
            {requests.length === 0 ? <Empty>{t('common.none')}</Empty> : (
              <div className="space-y-4">
                {requests.map((r) => (
                  <div key={r.id} className="space-y-2 rounded-lg p-3 ring-1 ring-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <VerifStatusBadge status={r.status} />
                        <Phone value={r.whatsapp} />
                        {r.passport_number && <span className="ltr-nums font-mono text-slate-700">{r.passport_number}</span>}
                      </div>
                      <Link to={`/verifications/${r.id}`} className="ltr-nums text-slate-500 hover:underline">{fmtDateTime(r.created_at, lang)}</Link>
                    </div>
                    {r.reject_reason && <p className="text-sm text-red-700">{r.reject_reason}</p>}
                    {r.reviewed_by && <p className="text-xs text-slate-500">{t('verifications.reviewedBy')}: {staffNames[r.reviewed_by]?.full_name ?? '—'}</p>}
                    <ImageGrid urls={r.passport_paths.map((p) => photoUrls[p]).filter(Boolean)} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title={t('users.reports')}>
            {reports.length === 0 ? <Empty>{t('common.none')}</Empty> : (
              <ul className="divide-y divide-slate-100">
                {reports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link to={`/reports/${r.id}`} className="min-w-0 flex-1 hover:underline">
                      <span className="font-medium">{r.reporter_id === profile.id ? t('users.asReporter') : t('users.asReported')}</span>
                      <span className="text-slate-500"> · {names[r.reporter_id === profile.id ? r.reported_id : r.reporter_id]?.full_name}</span>
                      <span className="block truncate text-slate-600">{r.description}</span>
                    </Link>
                    <ReportStatusBadge status={r.status} />
                    <span className="ltr-nums text-slate-500">{fmtDateTime(r.created_at, lang)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t('users.trades')}>
            <p className="mb-2 text-xs text-slate-500">{t('users.tradesHint')}</p>
            {trades.length === 0 ? <Empty>{t('common.none')}</Empty> : (
              <ul className="divide-y divide-slate-100">
                {trades.map((tr) => {
                  const otherId = tr.owner_id === profile.id ? tr.taker_id : tr.owner_id;
                  return (
                    <li key={tr.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div className="flex items-center gap-2">
                        <TradeStatusBadge status={tr.status} />
                        <span className="text-slate-700">{tr.owner_id === profile.id ? t('reports.owner') : t('reports.taker')} · {names[otherId]?.full_name}</span>
                      </div>
                      {tr.offer && <Amount value={tr.amount} currency={tr.offer.have_currency} />}
                      <span className="ltr-nums text-slate-500">{fmtDateTime(tr.started_at, lang)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title={t('users.resetPassword')}
        confirmLabel={t('common.confirm')}
        action={() => invokeFn<{ password: string }>('staff-reset-user-password', { user_id: profile.id })}
        onDone={(r) => { setResetOpen(false); setTempPassword((r as { password: string }).password); }}
      >
        <p className="text-sm text-slate-700">{t('users.resetConfirm')}</p>
      </ConfirmDialog>
      <PasswordReveal password={tempPassword} onClose={() => setTempPassword(null)} title={`${t('users.tempPassword')}: ${profile.full_name}`} />

      <BanDialog
        open={banOpen}
        onClose={() => setBanOpen(false)}
        candidates={[{ id: profile.id, full_name: profile.full_name }]}
        onDone={() => { setBanOpen(false); setDone(t('ban.done')); reload(); }}
      />
      <UnbanDialog
        open={unbanOpen}
        onClose={() => setUnbanOpen(false)}
        userId={profile.id}
        name={profile.full_name}
        onDone={() => { setUnbanOpen(false); setDone(t('unban.done')); reload(); }}
      />
    </>
  );
}
