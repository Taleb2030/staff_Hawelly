-- إصلاح: طرفا الصفقة يقرآن عرضها دائماً.
-- قبل ذلك كان العرض المكتمل أو الملغى مخفياً عن الطرف الآخر (ليس صاحبه)،
-- فتفشل محادثة الصفقة عنده وتظهر عملتها خطأ في "صفقاتي".

create or replace function private.is_offer_trade_party(p_offer_id uuid, uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trades t
    where t.offer_id = p_offer_id and uid in (t.owner_id, t.taker_id)
  );
$$;

revoke all on function private.is_offer_trade_party(uuid, uuid) from public, anon;
grant execute on function private.is_offer_trade_party(uuid, uuid) to authenticated;

drop policy if exists offers_select on public.offers;
create policy offers_select on public.offers
  for select to authenticated
  using (
    status in ('open', 'locked')
    or owner_id = (select auth.uid())
    or private.is_offer_trade_party(id, (select auth.uid()))
    or private.is_active_staff((select auth.uid()))
  );
