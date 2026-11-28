// الأعضاء (03 §9، للمشرف فقط). المشرف لا يستطيع حذف أو تعطيل نفسه.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStaff } from '../auth/AuthProvider';
import { ConfirmDialog, PasswordReveal } from '../components/dialogs';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, cx } from '../components/ui';
import { useAction, useAsync } from '../hooks/useAsync';
import { loadProfileNames, loadStaffDirectory } from '../hooks/useNames';
import { invokeFn, must } from '../lib/api';
import { fmtDateTime, fmtNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { ProfileLite, Staff } from '../lib/types';
import { searchProfiles } from './UsersPage';

type MemberRow = Staff & { actions: number; lastActivity: string | null };

function generatePassword(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const limit = 256 - (256 % alphabet.length);
  const out: string[] = [];
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
    }
  }
  return out.join('');
}

type Pending =
  | { kind: 'toggle'; member: MemberRow }
  | { kind: 'delete'; member: MemberRow }
  | { kind: 'reset'; member: MemberRow };

export function MembersPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const me = useStaff();
  const [createOpen, setCreateOpen] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [tempPassword, setTempPassword] = useState<{ name: string; password: string } | null>(null);
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);

  const { data, error, loading, reload } = useAsync(async () => {
    const staff = must(await supabase.from('staff').select('*').order('created_at')) as Staff[];
    const stats = await Promise.all(staff.map(async (s) => {
      const [count, last] = await Promise.all([
        supabase.from('staff_logs').select('id', { count: 'exact', head: true }).eq('staff_id', s.id),
        supabase.from('staff_logs').select('created_at').eq('staff_id', s.id).order('created_at', { ascending: false }).limit(1),
      ]);
      return { actions: count.count ?? 0, lastActivity: (last.data?.[0]?.created_at as string | undefined) ?? null };
    }));
    const linked = await loadProfileNames(staff.map((s) => s.linked_profile_id));
    return { members: staff.map((s, i) => ({ ...s, ...stats[i] })) as MemberRow[], linked };
  }, []);

  const afterChange = () => {
    loadStaffDirectory(true);
    reload();
  };

  const pendingAction = (): Promise<unknown> => {
    if (!pending) return Promise.resolve(null);
    const m = pending.member;
    if (pending.kind === 'toggle') return invokeFn('staff-set-member-active', { member_id: m.id, active: !m.is_active });
    if (pending.kind === 'delete') return invokeFn('staff-delete-member', { member_id: m.id });
    return invokeFn<{ password: string }>('staff-reset-member-password', { member_id: m.id });
  };

  return (
    <>
      <PageHeader title={t('members.title')} actions={<Button variant="primary" onClick={() => setCreateOpen(true)}>{t('members.new')}</Button>} />
      {created && (
        <div className="mb-4">
          <Notice tone="success">
            <div className="font-semibold">{t('members.created')}</div>
            <div>{t('members.createdHint')}</div>
            <div className="ltr-nums mt-1 font-mono">{created.username} / {created.password}</div>
          </Notice>
        </div>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.members.length === 0 ? (
        <Card><Empty>{t('common.none')}</Empty></Card>
      ) : (
        <ul className="space-y-2">
          {data?.members.map((m) => {
            const isMe = m.id === me.id;
            const deleted = !!m.deleted_at;
            return (
              <li key={m.id} className={cx('rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200', deleted && 'opacity-60')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{m.full_name}</span>
                      <span className="ltr-nums text-sm text-slate-500">@{m.username}</span>
                      <Badge tone={m.role === 'supervisor' ? 'teal' : 'slate'}>{t(`roles.${m.role}`)}</Badge>
                      {deleted ? <Badge tone="red">{t('members.deleted')}</Badge>
                        : m.is_active ? <Badge tone="green">{t('members.active')}</Badge>
                        : <Badge tone="amber">{t('members.inactive')}</Badge>}
                      {isMe && <Badge tone="blue">{t('common.you')}</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                      <span>{t('members.actionsCount')}: <span className="ltr-nums">{fmtNumber(m.actions, 0)}</span></span>
                      <span>{t('members.lastActivity')}: <span className="ltr-nums">{fmtDateTime(m.lastActivity, lang)}</span></span>
                      {m.linked_profile_id && (
                        <span>{t('members.linkedAccount')}: <Link to={`/users/${m.linked_profile_id}`} className="text-brand-700 hover:underline">{data.linked[m.linked_profile_id]?.full_name ?? '—'}</Link></span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link to={`/logs/all?member=${m.id}`} className="inline-flex items-center rounded-lg px-3 py-1.5 text-sm text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">{t('members.viewLog')}</Link>
                    {!isMe && !deleted && (
                      <>
                        <Button size="sm" onClick={() => setPending({ kind: 'reset', member: m })}>{t('members.resetPassword')}</Button>
                        <Button size="sm" onClick={() => setPending({ kind: 'toggle', member: m })}>{m.is_active ? t('members.deactivate') : t('members.activate')}</Button>
                        <Button size="sm" variant="danger" onClick={() => setPending({ kind: 'delete', member: m })}>{t('members.delete')}</Button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!pending}
        onClose={() => setPending(null)}
        title={
          pending?.kind === 'delete' ? `${t('members.delete')}: ${pending.member.full_name}`
            : pending?.kind === 'reset' ? `${t('members.resetPassword')}: ${pending.member.full_name}`
            : pending ? `${pending.member.is_active ? t('members.deactivate') : t('members.activate')}: ${pending.member.full_name}` : ''
        }
        confirmLabel={t('common.confirm')}
        danger={pending?.kind === 'delete' || (pending?.kind === 'toggle' && pending.member.is_active)}
        action={pendingAction}
        onDone={(result) => {
          if (pending?.kind === 'reset') setTempPassword({ name: pending.member.full_name, password: (result as { password: string }).password });
          setPending(null);
          afterChange();
        }}
      >
        {pending?.kind === 'delete' && <p className="text-sm text-slate-700">{t('members.deleteConfirm')}</p>}
        {pending?.kind === 'reset' && <p className="text-sm text-slate-700">{t('members.resetConfirm')}</p>}
      </ConfirmDialog>

      <PasswordReveal password={tempPassword?.password ?? null} onClose={() => setTempPassword(null)} title={`${t('users.tempPassword')}: ${tempPassword?.name ?? ''}`} />

      <CreateMemberModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(username, password) => { setCreateOpen(false); setCreated({ username, password }); afterChange(); }}
      />
    </>
  );
}

function CreateMemberModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (username: string, password: string) => void }) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [linked, setLinked] = useState<ProfileLite | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProfileLite[]>([]);
  const { busy, error, run, setError } = useAction();

  useEffect(() => {
    if (open) {
      setFullName('');
      setUsername('');
      setPassword(generatePassword());
      setLinked(null);
      setQuery('');
      setResults([]);
      setError(null);
    }
  }, [open, setError]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      searchProfiles(query, 8).then(setResults).catch(() => setResults([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const usernameOk = /^[a-z0-9_]{3,20}$/.test(username);
  const valid = fullName.trim().length >= 2 && usernameOk && password.length >= 8;

  const submit = async () => {
    const r = await run(() => invokeFn('staff-create-member', {
      username,
      full_name: fullName.trim(),
      password,
      linked_profile_id: linked?.id ?? null,
    }));
    if (r !== undefined) onCreated(username, password);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('members.new')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!valid} onClick={submit}>{t('members.create')}</Button>
        </>
      }
    >
      <Field label={t('members.fullName')}>{(id) => <Input id={id} value={fullName} onChange={(e) => setFullName(e.target.value)} />}</Field>
      <Field label={t('members.username')} hint={t('members.usernameHint')} error={username && !usernameOk ? t('errors.INVALID_USERNAME') : undefined}>
        {(id) => <Input id={id} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().trim())} dir="ltr" autoCapitalize="none" autoComplete="off" spellCheck={false} />}
      </Field>
      <Field label={t('members.password')}>
        {(id) => (
          <div className="flex gap-2">
            <Input id={id} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" className="font-mono" autoComplete="off" />
            <Button type="button" onClick={() => setPassword(generatePassword())}>{t('members.generate')}</Button>
          </div>
        )}
      </Field>
      <Field label={<>{t('members.linked')} <span className="text-slate-400">({t('common.optional')})</span></>} hint={t('members.linkedHint')}>
        {(id) => linked ? (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2 ring-1 ring-brand-100">
            <span className="text-sm"><span className="font-medium">{linked.full_name}</span> <span className="ltr-nums text-slate-500">@{linked.username}</span></span>
            <Button size="sm" variant="ghost" onClick={() => setLinked(null)}>{t('common.clear')}</Button>
          </div>
        ) : (
          <div className="space-y-1">
            <Input id={id} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('members.searchUser')} />
            {results.length > 0 && (
              <ul className="max-h-48 overflow-y-auto rounded-lg ring-1 ring-slate-200">
                {results.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => setLinked(p)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50">
                      <span className="font-medium">{p.full_name}</span>
                      <span className="ltr-nums text-slate-500">@{p.username}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Field>
      <ErrorBox error={error} />
    </Modal>
  );
}
