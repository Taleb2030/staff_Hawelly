-- حوّلي: دوال المستخدمين (RPC)
-- راجع 01-database-supabase.md §4 (للمستخدمين)
-- كل خطأ يرجع رمزاً واضحاً (مثل OFFER_NOT_OPEN) تترجمه الواجهة.

-- ─────────────────────────────────────────────
-- قبل الدخول: هل اسم المستخدم متاح؟ (متاحة لـ anon)
-- ─────────────────────────────────────────────
create or replace function public.is_username_available(p_username text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select lower(coalesce(p_username, '')) ~ '^[a-z0-9_]{3,20}$'
     and not exists (select 1 from public.profiles where username = lower(p_username));
$$;

-- ─────────────────────────────────────────────
-- الإعدادات وكلمة المرور
-- ─────────────────────────────────────────────
create or replace function public.update_my_settings(
  p_language text default null,
  p_notify_new_offers boolean default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if p_language is not null and p_language not in ('ar', 'en', 'fr') then
    raise exception 'INVALID_LANGUAGE';
  end if;
  update public.profiles
  set language = coalesce(p_language, language),
      notify_new_offers = coalesce(p_notify_new_offers, notify_new_offers)
  where id = v_uid;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
end;
$$;

-- تُستدعى بعد تغيير كلمة المرور بنجاح (A18). تعمل للمستخدم ولعضو اللجنة.
create or replace function public.clear_must_change_password()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  update public.profiles set must_change_password = false where id = v_uid and must_change_password;
  update public.staff    set must_change_password = false where id = v_uid and must_change_password;
end;
$$;

-- ─────────────────────────────────────────────
-- الإشعارات: تسجيل اشتراك الجهاز
-- إذا كان الجهاز مسجلاً لحساب آخر من قبل، يُنقل للحساب الحالي.
-- ─────────────────────────────────────────────
create or replace function public.register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_active_profile(v_uid);
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'INVALID_SUBSCRIPTION';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        created_at = now();
end;
$$;

create or replace function public.unregister_push_subscription(p_endpoint text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = v_uid;
end;
$$;

-- ─────────────────────────────────────────────
-- التوثيق
-- الواجهة ترفع الصور أولاً إلى passports/{user_id}/... ثم تستدعي هذه الدالة.
-- ─────────────────────────────────────────────
create or replace function public.submit_verification(p_whatsapp text, p_passport_paths text[])
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_profile public.profiles;
  v_whatsapp text := private.normalize_whatsapp(p_whatsapp);
  v_count int := coalesce(cardinality(p_passport_paths), 0);
  v_id uuid;
begin
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  if v_profile.status not in ('unverified', 'rejected') then
    raise exception 'VERIFICATION_NOT_ALLOWED';
  end if;
  if v_whatsapp !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'INVALID_WHATSAPP';
  end if;
  if v_count < 1 or v_count > 3
     or (select count(distinct p) from unnest(p_passport_paths) p) <> v_count
     or exists (select 1 from unnest(p_passport_paths) p where split_part(p, '/', 1) <> v_uid::text)
     or (select count(*) from storage.objects o
         where o.bucket_id = 'passports' and o.name = any (p_passport_paths)) <> v_count then
    raise exception 'INVALID_PASSPORT_PHOTOS';
  end if;
  if private.identity_banned(v_whatsapp, null) then
    raise exception 'IDENTITY_BANNED';
  end if;

  insert into public.verification_requests (user_id, whatsapp, passport_paths)
  values (v_uid, v_whatsapp, p_passport_paths)
  returning id into v_id;

  update public.profiles set status = 'pending' where id = v_uid;
  return v_id;
end;
$$;

-- ─────────────────────────────────────────────
-- العروض
-- ─────────────────────────────────────────────
create or replace function public.create_offer(
  p_have_currency public.currency,
  p_rate numeric,
  p_total_amount numeric,
  p_allow_partial boolean,
  p_note text default null
)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_rate numeric(12,4) := round(p_rate, 4);
  v_total numeric(14,2) := round(p_total_amount, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if not public.can_trade(v_uid) then
    raise exception 'NOT_ALLOWED_TO_TRADE';
  end if;
  if p_have_currency is null then
    raise exception 'INVALID_CURRENCY';
  end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'INVALID_RATE';
  end if;
  if v_total is null or v_total <= 0 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'NOTE_TOO_LONG';
  end if;

  insert into public.offers (owner_id, have_currency, want_currency, rate, total_amount, remaining_amount, allow_partial, note)
  values (
    v_uid,
    p_have_currency,
    case when p_have_currency = 'RUB' then 'UM'::public.currency else 'RUB'::public.currency end,
    v_rate, v_total, v_total, coalesce(p_allow_partial, false), v_note
  )
  returning id into v_id;

  -- إشعار لكل الموثَّقين (send-push يحدد المستلمين ويرسل على دفعات، ولا ننتظر)
  perform private.notify('new_offer', null, jsonb_build_object('offer_id', v_id));
  return v_id;
end;
$$;

create or replace function public.update_offer(
  p_offer_id uuid,
  p_rate numeric,
  p_total_amount numeric,
  p_allow_partial boolean,
  p_note text default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_o public.offers;
  v_rate numeric(12,4) := round(p_rate, 4);
  v_total numeric(14,2) := round(p_total_amount, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_done numeric(14,2);
begin
  if not public.can_trade(v_uid) then
    raise exception 'NOT_ALLOWED_TO_TRADE';
  end if;
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found then
    raise exception 'OFFER_NOT_FOUND';
  end if;
  if v_o.owner_id <> v_uid then
    raise exception 'NOT_OFFER_OWNER';
  end if;
  if v_o.status <> 'open' then
    raise exception 'OFFER_NOT_OPEN';
  end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'INVALID_RATE';
  end if;
  -- المبلغ الذي اكتمل في صفقات سابقة لا يمكن إنقاصه
  v_done := v_o.total_amount - v_o.remaining_amount;
  if v_total is null or v_total <= v_done then
    raise exception 'INVALID_AMOUNT';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'NOTE_TOO_LONG';
  end if;

  update public.offers
  set rate = v_rate,
      total_amount = v_total,
      remaining_amount = v_total - v_done,
      allow_partial = coalesce(p_allow_partial, allow_partial),
      note = v_note
  where id = p_offer_id;
end;
$$;

create or replace function public.cancel_offer(p_offer_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_o public.offers;
begin
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found then
    raise exception 'OFFER_NOT_FOUND';
  end if;
  if v_o.owner_id <> v_uid then
    raise exception 'NOT_OFFER_OWNER';
  end if;
  if v_o.status <> 'open' then
    raise exception 'OFFER_NOT_OPEN';
  end if;
  update public.offers set status = 'cancelled' where id = p_offer_id;
end;
$$;

-- ─────────────────────────────────────────────
-- الصفقات
-- ─────────────────────────────────────────────

-- عملية ذرّية: SELECT ... FOR UPDATE على العرض، فإذا ضغط شخصان معاً ينجح واحد فقط.
create or replace function public.start_trade(p_offer_id uuid, p_amount numeric)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_o public.offers;
  v_amount numeric(14,2) := round(p_amount, 2);
  v_counter numeric(14,2);
  v_trade_id uuid;
  v_name text;
begin
  if not public.can_trade(v_uid) then
    raise exception 'NOT_ALLOWED_TO_TRADE';
  end if;
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found then
    raise exception 'OFFER_NOT_FOUND';
  end if;
  if v_o.owner_id = v_uid then
    raise exception 'CANNOT_TRADE_OWN_OFFER';
  end if;
  if v_o.status <> 'open' or not public.can_trade(v_o.owner_id) then
    raise exception 'OFFER_NOT_OPEN';
  end if;
  if v_amount is null then
    raise exception 'INVALID_AMOUNT';
  end if;
  if not v_o.allow_partial then
    if v_amount <> v_o.remaining_amount then
      raise exception 'AMOUNT_MUST_EQUAL_REMAINING';
    end if;
  elsif v_amount <= 0 or v_amount > v_o.remaining_amount then
    raise exception 'INVALID_AMOUNT';
  end if;

  v_counter := private.counter_amount(v_o.have_currency, v_amount, v_o.rate);
  if v_counter <= 0 then
    raise exception 'INVALID_AMOUNT';
  end if;

  insert into public.trades (offer_id, owner_id, taker_id, amount, rate, counter_amount, started_at, expires_at)
  values (v_o.id, v_o.owner_id, v_uid, v_amount, v_o.rate, v_counter, now(), now() + interval '30 minutes')
  returning id into v_trade_id;

  update public.offers set status = 'locked', locked_by_trade = v_trade_id where id = v_o.id;

  perform private.add_system_message(v_trade_id, 'trade_started');

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify('trade_started', array[v_o.owner_id],
                         jsonb_build_object('trade_id', v_trade_id, 'name', v_name));
  return v_trade_id;
end;
$$;

-- يرجع 'confirmed' (أكّد طرف واحد) أو 'completed' (أكّد الطرفان)
create or replace function public.confirm_trade(p_trade_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_t public.trades;
  v_is_owner boolean;
  v_other uuid;
  v_name text;
begin
  perform private.require_active_profile(v_uid);
  select * into v_t from public.trades where id = p_trade_id for update;
  if not found then
    raise exception 'TRADE_NOT_FOUND';
  end if;
  if v_uid <> v_t.owner_id and v_uid <> v_t.taker_id then
    raise exception 'NOT_TRADE_PARTY';
  end if;
  if v_t.status <> 'active' then
    raise exception 'TRADE_NOT_ACTIVE';
  end if;
  if now() >= v_t.expires_at then
    raise exception 'TRADE_EXPIRED';
  end if;

  v_is_owner := v_uid = v_t.owner_id;
  v_other := case when v_is_owner then v_t.taker_id else v_t.owner_id end;

  if (v_is_owner and v_t.owner_confirmed_at is not null)
     or (not v_is_owner and v_t.taker_confirmed_at is not null) then
    raise exception 'ALREADY_CONFIRMED';
  end if;

  if v_is_owner then
    update public.trades set owner_confirmed_at = now() where id = v_t.id returning * into v_t;
  else
    update public.trades set taker_confirmed_at = now() where id = v_t.id returning * into v_t;
  end if;

  perform private.add_system_message(v_t.id, case when v_is_owner then 'owner_confirmed' else 'taker_confirmed' end);

  if v_t.owner_confirmed_at is not null and v_t.taker_confirmed_at is not null then
    update public.trades set status = 'completed', closed_at = now() where id = v_t.id;
    perform private.release_offer(v_t.offer_id, v_t.id, v_t.amount);
    update public.profiles set completed_trades = completed_trades + 1
    where id in (v_t.owner_id, v_t.taker_id);
    perform private.add_system_message(v_t.id, 'trade_completed');
    perform private.notify('trade_completed', array[v_t.owner_id, v_t.taker_id],
                           jsonb_build_object('trade_id', v_t.id));
    return 'completed';
  end if;

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify('trade_confirmed', array[v_other],
                         jsonb_build_object('trade_id', v_t.id, 'name', v_name));
  return 'confirmed';
end;
$$;

-- مشترك بين reject_trade و cancel_trade
create or replace function private.close_trade(
  p_trade_id uuid,
  p_uid uuid,
  p_as_owner boolean,
  p_status public.trade_status,
  p_event text
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_t public.trades;
  v_other uuid;
  v_name text;
begin
  perform private.require_active_profile(p_uid);
  select * into v_t from public.trades where id = p_trade_id for update;
  if not found then
    raise exception 'TRADE_NOT_FOUND';
  end if;
  if p_as_owner and v_t.owner_id <> p_uid then
    raise exception 'NOT_OFFER_OWNER';
  end if;
  if not p_as_owner and v_t.taker_id <> p_uid then
    raise exception 'NOT_TRADE_TAKER';
  end if;
  if v_t.status <> 'active' then
    raise exception 'TRADE_NOT_ACTIVE';
  end if;
  if now() >= v_t.expires_at then
    raise exception 'TRADE_EXPIRED';
  end if;

  update public.trades
  set status = p_status, closed_at = now(), closed_by = p_uid
  where id = v_t.id;

  perform private.release_offer(v_t.offer_id, v_t.id, 0);
  perform private.add_system_message(v_t.id, p_event);

  v_other := case when p_as_owner then v_t.taker_id else v_t.owner_id end;
  select full_name into v_name from public.profiles where id = p_uid;
  perform private.notify(p_event, array[v_other], jsonb_build_object('trade_id', v_t.id, 'name', v_name));
end;
$$;

-- لصاحب العرض فقط
create or replace function public.reject_trade(p_trade_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform private.close_trade(p_trade_id, private.require_uid(), true, 'rejected', 'trade_rejected');
end;
$$;

-- للطرف الآخر (taker) فقط
create or replace function public.cancel_trade(p_trade_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform private.close_trade(p_trade_id, private.require_uid(), false, 'cancelled', 'trade_cancelled');
end;
$$;

-- ─────────────────────────────────────────────
-- التقييم (A5)
-- ─────────────────────────────────────────────
create or replace function public.rate_trade(p_trade_id uuid, p_stars int)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_t public.trades;
begin
  perform private.require_active_profile(v_uid);
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'INVALID_STARS';
  end if;
  select * into v_t from public.trades where id = p_trade_id;
  if not found then
    raise exception 'TRADE_NOT_FOUND';
  end if;
  if v_uid <> v_t.owner_id and v_uid <> v_t.taker_id then
    raise exception 'NOT_TRADE_PARTY';
  end if;
  if v_t.status <> 'completed' then
    raise exception 'TRADE_NOT_COMPLETED';
  end if;

  insert into public.ratings (trade_id, rater_id, rated_id, stars)
  values (v_t.id, v_uid,
          case when v_uid = v_t.owner_id then v_t.taker_id else v_t.owner_id end,
          p_stars);
exception when unique_violation then
  raise exception 'ALREADY_RATED';
end;
$$;

-- ─────────────────────────────────────────────
-- البلاغ: لأي طرف وفي أي حالة للصفقة (A7)
-- ─────────────────────────────────────────────
create or replace function public.report_trade(p_trade_id uuid, p_description text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_t public.trades;
  v_desc text := btrim(coalesce(p_description, ''));
  v_id uuid;
begin
  perform private.require_active_profile(v_uid);
  if char_length(v_desc) < 1 or char_length(v_desc) > 2000 then
    raise exception 'INVALID_DESCRIPTION';
  end if;
  select * into v_t from public.trades where id = p_trade_id;
  if not found then
    raise exception 'TRADE_NOT_FOUND';
  end if;
  if v_uid <> v_t.owner_id and v_uid <> v_t.taker_id then
    raise exception 'NOT_TRADE_PARTY';
  end if;

  insert into public.reports (trade_id, reporter_id, reported_id, description)
  values (v_t.id, v_uid,
          case when v_uid = v_t.owner_id then v_t.taker_id else v_t.owner_id end,
          v_desc)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'REPORT_ALREADY_OPEN';
end;
$$;

-- ─────────────────────────────────────────────
-- علامات القراءة ✓✓
-- ─────────────────────────────────────────────
create or replace function public.mark_messages_read(p_trade_id uuid)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
  v_count int;
begin
  if not private.is_trade_party(p_trade_id, v_uid) then
    raise exception 'NOT_TRADE_PARTY';
  end if;
  update public.messages
  set read_at = now()
  where trade_id = p_trade_id
    and sender_id is not null
    and sender_id <> v_uid
    and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ─────────────────────────────────────────────
-- حالة التوثيق للمستخدم نفسه، بدون الواتساب ورقم الجواز (01 §8)
-- ─────────────────────────────────────────────
create or replace view public.my_verification_status as
select id, status, reject_reason, created_at, reviewed_at
from public.verification_requests
where user_id = auth.uid();
