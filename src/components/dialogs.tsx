// نوافذ الحظر ورفع الحظر والتأكيد وكلمة المرور المؤقتة
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { rpc } from '../lib/api';
import { useAction } from '../hooks/useAsync';
import { Button, Checkbox, ErrorBox, Field, Modal, Notice, TextArea } from './ui';

export type BanCandidate = { id: string; full_name: string; roleLabel?: string };

/**
 * نافذة الحظر (03 §5): سبب إلزامي + اختيار الطرف + تأكيد "هذا الحظر نهائي".
 * العضو يحظر وحده بدون موافقة أحد.
 */
export function BanDialog({ open, onClose, candidates, reportId, onDone }: {
  open: boolean;
  onClose: () => void;
  candidates: BanCandidate[];
  reportId?: string | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [userId, setUserId] = useState(candidates[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (open) {
      setUserId(candidates[0]?.id ?? '');
      setReason('');
      setSure(false);
    }
    // نعيد الضبط عند الفتح فقط (candidates قد تُنشأ من جديد في كل رسم)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    const ok = await run(() => rpc('staff_ban_user', { p_user_id: userId, p_reason: reason.trim(), p_report_id: reportId ?? null }));
    if (ok !== undefined) onDone();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ban.title')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={busy} disabled={!userId || !reason.trim() || !sure} onClick={submit}>{t('ban.submit')}</Button>
        </>
      }
    >
      <Notice tone="warning">{t('reports.reviewReminder')}</Notice>
      {candidates.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-foreground-2">{t('ban.who')}</legend>
          {candidates.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 ring-1 ring-border has-[:checked]:bg-danger-soft has-[:checked]:ring-danger/40">
              <input type="radio" name="ban-target" checked={userId === c.id} onChange={() => setUserId(c.id)} className="accent-red-600" />
              <span className="font-medium">{c.full_name}</span>
              {c.roleLabel && <span className="text-xs text-muted">({c.roleLabel})</span>}
            </label>
          ))}
        </fieldset>
      )}
      {candidates.length === 1 && <p className="font-medium">{candidates[0].full_name}</p>}
      <Field label={t('ban.reason')}>{(id) => <TextArea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}</Field>
      <Checkbox checked={sure} onChange={setSure}>{t('ban.final')}</Checkbox>
      <ErrorBox error={error} />
    </Modal>
  );
}

export function UnbanDialog({ open, onClose, userId, name, onDone }: { open: boolean; onClose: () => void; userId: string; name: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const submit = async () => {
    const ok = await run(() => rpc('staff_unban_user', { p_user_id: userId, p_lift_reason: reason.trim() }));
    if (ok !== undefined) onDone();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t('unban.title')}: ${name}`}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!reason.trim()} onClick={submit}>{t('unban.submit')}</Button>
        </>
      }
    >
      <Field label={t('unban.reason')}>{(id) => <TextArea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}</Field>
      <ErrorBox error={error} />
    </Modal>
  );
}

/** نافذة تأكيد عامة. action ترجع قيمة عند النجاح. */
export function ConfirmDialog({ open, onClose, title, children, confirmLabel, danger, action, onDone }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: ReactNode;
  danger?: boolean;
  action: () => Promise<unknown>;
  onDone: (result: unknown) => void;
}) {
  const { t } = useTranslation();
  const { busy, error, run, setError } = useAction();
  useEffect(() => {
    if (open) setError(null);
  }, [open, setError]);
  const submit = async () => {
    const result = await run(action);
    if (result !== undefined) onDone(result);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={submit}>{confirmLabel}</Button>
        </>
      }
    >
      {children}
      <ErrorBox error={error} />
    </Modal>
  );
}

/** كلمة مرور مؤقتة تُعرض مرة واحدة */
export function PasswordReveal({ password, onClose, title }: { password: string | null; onClose: () => void; title: ReactNode }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [password]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password ?? '');
      setCopied(true);
    } catch {
      /* النسخ غير متاح */
    }
  };
  return (
    <Modal open={!!password} onClose={onClose} title={title} footer={<Button variant="primary" onClick={onClose}>{t('common.close')}</Button>}>
      <p className="text-sm text-foreground-2">{t('users.tempPasswordHint')}</p>
      <div className="flex items-center gap-2">
        <code className="ltr-nums flex-1 rounded-lg bg-surface-2 px-3 py-2 text-center font-mono text-lg tracking-wider select-all">{password}</code>
        <Button onClick={copy}>{copied ? t('common.copied') : t('common.copy')}</Button>
      </div>
    </Modal>
  );
}
