// صفحة طلب التوثيق (03 §4)
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ImageGrid } from '../components/ImageViewer';
import {
  Button, Card, Checkbox, Empty, ErrorBox, Field, InfoRow, Input, Loading, Modal, Notice, PageHeader, Phone,
  TextArea, UserStatusBadge, VerifStatusBadge, WhatsappButton,
} from '../components/ui';
import { useAction, useAsync } from '../hooks/useAsync';
import { useStaffNames } from '../hooks/useNames';
import { must, rpc, signedUrls } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Profile, VerificationRequest } from '../lib/types';

type Loaded = {
  request: VerificationRequest;
  profile: Profile;
  photos: string[];
  previous: VerificationRequest[];
  whatsappBanned: boolean;
};

export function VerificationDetailPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const staffNames = useStaffNames();
  const [checks, setChecks] = useState({ contacted: false, name: false, photo: false });
  const [passportNumber, setPassportNumber] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<'approved' | 'rejected' | null>(null);
  const approve = useAction();
  const reject = useAction();

  const { data, error, loading, reload } = useAsync<Loaded | null>(async () => {
    const request = must(await supabase.from('verification_requests').select('*').eq('id', id).maybeSingle()) as VerificationRequest | null;
    if (!request) return null;
    const [profileRes, previousRes, bannedRes, urls] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', request.user_id).single(),
      supabase.from('verification_requests').select('*').eq('user_id', request.user_id).neq('id', request.id).order('created_at', { ascending: false }),
      supabase.from('banned_identities').select('id').eq('whatsapp', request.whatsapp).is('lifted_at', null).limit(1),
      signedUrls('passports', request.passport_paths),
    ]);
    return {
      request,
      profile: must(profileRes) as Profile,
      photos: request.passport_paths.map((p) => urls[p]).filter(Boolean),
      previous: must(previousRes) as VerificationRequest[],
      whatsappBanned: (must(bannedRes) as unknown[]).length > 0,
    };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return (<><PageHeader title={t('verifications.title')} back="/verifications" /><Card><Empty>{t('common.notFound')}</Empty></Card></>);

  const { request, profile, photos, previous, whatsappBanned } = data;
  const pending = request.status === 'pending';
  const lang = i18n.language;

  const doApprove = async () => {
    const r = await approve.run(() => rpc('staff_approve_verification', { p_request_id: request.id, p_passport_number: passportNumber }));
    if (r !== undefined) {
      setDone('approved');
      reload();
    }
  };
  const doReject = async () => {
    const r = await reject.run(() => rpc('staff_reject_verification', { p_request_id: request.id, p_reason: reason.trim() }));
    if (r !== undefined) {
      setRejectOpen(false);
      setDone('rejected');
      reload();
    }
  };

  return (
    <>
      <PageHeader title={profile.full_name} back="/verifications" actions={<VerifStatusBadge status={request.status} />} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('verifications.photos')}>
            {photos.length ? <ImageGrid urls={photos} /> : <Empty>{t('common.none')}</Empty>}
          </Card>

          {previous.length > 0 && (
            <Card title={t('verifications.previous')}>
              <ul className="divide-y divide-slate-100">
                {previous.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="flex items-center gap-2">
                      <VerifStatusBadge status={p.status} />
                      {p.reject_reason && <span className="text-slate-700">{p.reject_reason}</span>}
                    </div>
                    <Link to={`/verifications/${p.id}`} className="ltr-nums text-slate-500 hover:underline">{fmtDateTime(p.created_at, lang)}</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <dl>
              <InfoRow label={t('verifications.fullName')}><span className="font-semibold">{profile.full_name}</span></InfoRow>
              <InfoRow label={t('profile.username')}><Link to={`/users/${profile.id}`} className="ltr-nums text-brand-700 hover:underline">@{profile.username}</Link></InfoRow>
              <InfoRow label={t('profile.status')}><UserStatusBadge status={profile.status} /></InfoRow>
              <InfoRow label={t('verifications.whatsapp')}><Phone value={request.whatsapp} /></InfoRow>
              <InfoRow label={t('verifications.submittedAt')}><span className="ltr-nums">{fmtDateTime(request.created_at, lang)}</span></InfoRow>
              {request.passport_number && <InfoRow label={t('verifications.passportNumber')}><span className="ltr-nums font-mono">{request.passport_number}</span></InfoRow>}
              {request.reviewed_by && <InfoRow label={t('verifications.reviewedBy')}>{staffNames[request.reviewed_by]?.full_name ?? '—'}</InfoRow>}
              {request.reviewed_at && <InfoRow label={t('verifications.reviewedAt')}><span className="ltr-nums">{fmtDateTime(request.reviewed_at, lang)}</span></InfoRow>}
              {request.reject_reason && <InfoRow label={t('verifications.rejectReason')}><span className="text-red-700">{request.reject_reason}</span></InfoRow>}
            </dl>
            <div className="mt-3"><WhatsappButton phone={request.whatsapp} /></div>
          </Card>

          {whatsappBanned && <Notice tone="danger">⚠ {t('verifications.bannedNumber')}</Notice>}
          {done === 'approved' && <Notice tone="success">{t('verifications.approvedDone')}</Notice>}
          {done === 'rejected' && <Notice tone="success">{t('verifications.rejectedDone')}</Notice>}

          {pending && (
            <Card title={t('verifications.checklistTitle')}>
              <div className="space-y-2">
                <Checkbox checked={checks.contacted} onChange={(v) => setChecks((c) => ({ ...c, contacted: v }))}>{t('verifications.checkContacted')}</Checkbox>
                <Checkbox checked={checks.name} onChange={(v) => setChecks((c) => ({ ...c, name: v }))}>{t('verifications.checkName')}</Checkbox>
                <Checkbox checked={checks.photo} onChange={(v) => setChecks((c) => ({ ...c, photo: v }))}>{t('verifications.checkPhoto')}</Checkbox>
              </div>
              <div className="mt-4 space-y-3">
                <Field label={t('verifications.passportNumber')} hint={t('verifications.passportNumberHint')}>
                  {(fid) => <Input id={fid} value={passportNumber} onChange={(e) => setPassportNumber(e.target.value.toUpperCase())} dir="ltr" className="font-mono" autoComplete="off" />}
                </Field>
                <ErrorBox error={approve.error} />
                <div className="flex flex-wrap gap-2">
                  <Button variant="success" loading={approve.busy} disabled={!passportNumber.trim()} onClick={doApprove}>✔ {t('verifications.approve')}</Button>
                  <Button variant="danger" onClick={() => { setReason(''); setRejectOpen(true); }}>{t('verifications.reject')}</Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title={t('verifications.rejectTitle')}
        footer={
          <>
            <Button onClick={() => setRejectOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" loading={reject.busy} disabled={!reason.trim()} onClick={doReject}>{t('verifications.reject')}</Button>
          </>
        }
      >
        <Field label={t('verifications.rejectReason')}>{(fid) => <TextArea id={fid} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        <ErrorBox error={reject.error} />
      </Modal>
    </>
  );
}
