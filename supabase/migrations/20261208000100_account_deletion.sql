-- ريم-أكس: حذف الحساب من داخل التطبيق (شرط App Store، الإرشاد 5.1.1(v))
--
-- لا يُحذف صف الملف الشخصي نفسه، لأن الصفقات والرسائل والتقييمات والبلاغات تشير إليه،
-- وهي سجلات الطرف الآخر أيضاً. بدلاً من ذلك:
--   • يُمنع الحذف إذا كانت هناك صفقة جارية (ACTIVE_TRADE).
--   • تُلغى عروضه المفتوحة.
--   • تُحذف طلبات التوثيق (رقم الواتساب ومسارات صور الجواز)، وتُرجع المسارات
--     لتحذف الدالة delete-account الصور نفسها من التخزين.
--   • تُحذف أجهزة الإشعارات.
--   • يصبح الملف مجهولاً: الاسم "حساب محذوف · Deleted"، واسم مستخدم عشوائي، وdeleted_at.
-- الحظر (banned_identities) يبقى كما هو لمنع التحايل.
-- الدالة تُستدعى فقط من Edge Function "delete-account" بمفتاح service_role.

alter table public.profiles add column if not exists deleted_at timestamptz;

-- طلبات التوثيق: الحذف ممنوع دائماً، إلا أثناء حذف حساب صاحبها نفسه
create or replace function private.verification_requests_forbid_delete()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('rimex.account_deletion', true), '') = old.user_id::text then
    return old;
  end if;
  raise exception 'DELETE_NOT_ALLOWED';
end;
$$;

drop trigger if exists verification_requests_no_delete on public.verification_requests;
create trigger verification_requests_no_delete
  before delete on public.verification_requests
  for each row execute function private.verification_requests_forbid_delete();

create or replace function public.service_delete_account(p_user_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
  v_paths text[];
begin
  select deleted_at into v_deleted_at from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v_deleted_at is not null then
    return '{}'::text[];  -- محذوف من قبل: لا شيء
  end if;

  if exists (
    select 1 from public.trades
    where status = 'active' and (owner_id = p_user_id or taker_id = p_user_id)
  ) then
    raise exception 'ACTIVE_TRADE';
  end if;

  update public.offers set status = 'cancelled'
  where owner_id = p_user_id and status = 'open';

  select coalesce(array_agg(p), '{}'::text[]) into v_paths
  from public.verification_requests vr, unnest(vr.passport_paths) as p
  where vr.user_id = p_user_id;

  perform set_config('rimex.account_deletion', p_user_id::text, true);
  delete from public.verification_requests where user_id = p_user_id;
  perform set_config('rimex.account_deletion', '', true);

  delete from public.expo_push_tokens where user_id = p_user_id;
  delete from public.push_subscriptions where user_id = p_user_id;

  update public.profiles set
    full_name = 'حساب محذوف · Deleted',
    username = 'deleted_' || substr(replace(p_user_id::text, '-', ''), 1, 12),
    status = case when status = 'banned' then status else 'unverified'::public.user_status end,
    notify_new_offers = false,
    deleted_at = now()
  where id = p_user_id;

  return v_paths;
end;
$$;

revoke all on function public.service_delete_account(uuid) from public, anon, authenticated;
grant execute on function public.service_delete_account(uuid) to service_role;
