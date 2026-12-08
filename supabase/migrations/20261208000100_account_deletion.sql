-- ريم-أكس: حذف الحساب من داخل التطبيق (شرط App Store، الإرشاد 5.1.1(v))
--
-- الحساب يختفي فوراً، لكن بيانات الهوية تُحفظ مختومة 90 يوماً لمنع الاحتيال:
-- شخص ينصب في صفقة ثم يحذف حسابه فوراً يبقى معروفاً للجنة، ويمكن الإبلاغ عنه وحظر هويته.
--
-- عند الحذف (service_delete_account، من Edge Function "delete-account" فقط):
--   • يُرفض إذا كانت هناك صفقة جارية (ACTIVE_TRADE) أو بلاغ مفتوح منه أو عليه (REPORT_OPEN).
--   • تُلغى عروضه المفتوحة، ويُرفض طلب توثيق قيد المراجعة.
--   • تُحذف أجهزة الإشعارات.
--   • يصبح الملف مجهولاً: "حساب محذوف · Deleted"، واسم مستخدم عشوائي، وdeleted_at.
--   • تبقى طلبات التوثيق (الواتساب، صور الجواز، رقم الجواز) كما هي: لا يراها إلا اللجنة.
--
-- بعد 90 يوماً (مهمة يومية ← Edge Function "purge-deleted-accounts"):
--   • تُحذف طلبات التوثيق وصور الجواز نهائياً، إلا إذا كان هناك بلاغ مفتوح عليه أو منه.
--   • الهويات المحظورة (banned_identities) تبقى دائماً كما هي.

alter table public.profiles add column if not exists deleted_at timestamptz;

-- مدة الاحتفاظ بالهوية بعد الحذف
create or replace function private.identity_retention()
returns interval
language sql
immutable
as $$ select interval '90 days' $$;

-- طلبات التوثيق: الحذف ممنوع دائماً، إلا أثناء التنظيف النهائي لحساب محذوف بعينه
create or replace function private.verification_requests_forbid_delete()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('rimex.identity_purge', true), '') = old.user_id::text then
    return old;
  end if;
  raise exception 'DELETE_NOT_ALLOWED';
end;
$$;

drop trigger if exists verification_requests_no_delete on public.verification_requests;
create trigger verification_requests_no_delete
  before delete on public.verification_requests
  for each row execute function private.verification_requests_forbid_delete();

create or replace function private.has_open_report(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reports
    where status = 'open' and (reporter_id = p_user_id or reported_id = p_user_id)
  );
$$;

-- ───── الحذف (فوري) ─────
create or replace function public.service_delete_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
begin
  select deleted_at into v_deleted_at from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v_deleted_at is not null then
    return;  -- محذوف من قبل
  end if;

  if exists (
    select 1 from public.trades
    where status = 'active' and (owner_id = p_user_id or taker_id = p_user_id)
  ) then
    raise exception 'ACTIVE_TRADE';
  end if;
  if private.has_open_report(p_user_id) then
    raise exception 'REPORT_OPEN';
  end if;

  update public.offers set status = 'cancelled'
  where owner_id = p_user_id and status = 'open';

  update public.verification_requests
  set status = 'rejected', reject_reason = 'account deleted', reviewed_at = now()
  where user_id = p_user_id and status = 'pending';

  delete from public.expo_push_tokens where user_id = p_user_id;
  delete from public.push_subscriptions where user_id = p_user_id;

  update public.profiles set
    full_name = 'حساب محذوف · Deleted',
    username = 'deleted_' || substr(replace(p_user_id::text, '-', ''), 1, 12),
    status = case when status = 'banned' then status else 'unverified'::public.user_status end,
    notify_new_offers = false,
    deleted_at = now()
  where id = p_user_id;
end;
$$;

-- ───── التنظيف بعد 90 يوماً ─────
-- الحسابات التي حان حذف هويتها، مع مسارات صور الجواز (تحذفها الدالة من التخزين أولاً)
create or replace function public.service_identity_purge_candidates()
returns table (user_id uuid, passport_paths text[])
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(array_agg(path) filter (where path is not null), '{}'::text[])
  from public.profiles p
  join public.verification_requests vr on vr.user_id = p.id
  left join lateral unnest(vr.passport_paths) as path on true
  where p.deleted_at is not null
    and p.deleted_at <= now() - private.identity_retention()
    and not private.has_open_report(p.id)
  group by p.id
  limit 200;
$$;

-- يحذف طلبات التوثيق لحساب واحد (بعد حذف صوره من التخزين). يعيد عدد الطلبات المحذوفة.
create or replace function public.service_purge_identity(p_user_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
  v_count int;
begin
  select deleted_at into v_deleted_at from public.profiles where id = p_user_id for update;
  if v_deleted_at is null or v_deleted_at > now() - private.identity_retention() then
    raise exception 'NOT_DUE';
  end if;
  if private.has_open_report(p_user_id) then
    raise exception 'REPORT_OPEN';
  end if;

  perform set_config('rimex.identity_purge', p_user_id::text, true);
  delete from public.verification_requests where user_id = p_user_id;
  get diagnostics v_count = row_count;
  perform set_config('rimex.identity_purge', '', true);
  return v_count;
end;
$$;

revoke all on function public.service_delete_account(uuid) from public, anon, authenticated;
revoke all on function public.service_identity_purge_candidates() from public, anon, authenticated;
revoke all on function public.service_purge_identity(uuid) from public, anon, authenticated;
grant execute on function public.service_delete_account(uuid) to service_role;
grant execute on function public.service_identity_purge_candidates() to service_role;
grant execute on function public.service_purge_identity(uuid) to service_role;

-- مهمة يومية (04:00 UTC): تستدعي purge-deleted-accounts بنفس السر المشترك مع send-push
create or replace function private.request_identity_purge()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  select replace(decrypted_secret, '/send-push', '/purge-deleted-accounts') into v_url
  from vault.decrypted_secrets where name = 'send_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then
    raise warning 'purge-deleted-accounts is not configured in Vault (send_push_url / push_webhook_secret)';
    return;
  end if;
  perform net.http_post(
    url     := v_url,
    body    := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret)
  );
end;
$$;

select cron.schedule('rimex-purge-deleted-identities', '0 4 * * *', $$select private.request_identity_purge()$$);
