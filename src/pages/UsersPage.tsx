// المستخدمون (03 §6): بحث بالاسم أو اسم المستخدم أو رقم الواتساب
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, Empty, ErrorBox, Input, Loading, PageHeader, Stars, UserStatusBadge, VerifiedMark } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { must, sanitizeSearch } from '../lib/api';
import { fmtNumber } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { ProfileLite } from '../lib/types';

const COLUMNS = 'id, username, full_name, status, rating_avg, rating_count, completed_trades';

export async function searchProfiles(raw: string, limit = 50): Promise<ProfileLite[]> {
  const q = sanitizeSearch(raw);
  if (q.length < 2) {
    return must(await supabase.from('profiles').select(COLUMNS).order('created_at', { ascending: false }).limit(30)) as ProfileLite[];
  }
  const digits = q.replace(/[^0-9]/g, '');
  const [byName, byPhone] = await Promise.all([
    supabase.from('profiles').select(COLUMNS).or(`full_name.ilike.%${q}%,username.ilike.%${q.toLowerCase()}%`).limit(limit),
    digits.length >= 3
      ? supabase.from('verification_requests').select('user_id').ilike('whatsapp', `%${digits}%`).limit(limit)
      : Promise.resolve({ data: [] as { user_id: string }[], error: null }),
  ]);
  const results = must(byName) as ProfileLite[];
  const phoneIds = [...new Set((must(byPhone) as { user_id: string }[]).map((r) => r.user_id))].filter((id) => !results.some((p) => p.id === id));
  if (phoneIds.length) {
    results.push(...(must(await supabase.from('profiles').select(COLUMNS).in('id', phoneIds)) as ProfileLite[]));
  }
  return results.slice(0, limit);
}

export function UsersPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const { data, error, loading, reload } = useAsync(() => searchProfiles(debounced), [debounced]);

  return (
    <>
      <PageHeader title={t('users.title')} />
      <div className="mb-4">
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('users.searchPlaceholder')} autoFocus />
        {query.trim().length === 1 && <p className="mt-1 text-xs text-slate-500">{t('users.minChars')}</p>}
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.length === 0 ? (
        <Card><Empty>{t('users.empty')}</Empty></Card>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data?.map((p) => (
            <li key={p.id}>
              <Link to={`/users/${p.id}`} className="flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-600">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold">{p.full_name} <VerifiedMark status={p.status} /></div>
                  <div className="ltr-nums text-sm text-slate-500">@{p.username}</div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <UserStatusBadge status={p.status} />
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Stars avg={p.rating_avg} count={p.rating_count} />
                    <span className="ltr-nums">{fmtNumber(p.completed_trades, 0)}</span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
