-- حوّلي: الدوال المساعدة
-- راجع 01-database-supabase.md §4 (دوال مساعدة)
-- الدوال في المخطط private لا تُعرض عبر الـ API، وتُستخدم داخل الدوال والسياسات.

-- ─────────────────────────────────────────────
-- can_trade: المكان الوحيد الذي يقرر "هل يستطيع المستخدم التداول؟"
-- الآن: موثَّق (والمحظور حالته banned فلا يمر).
-- لاحقاً: أضف شرط الاشتراك هنا فقط (00-overview.md §7).
-- ─────────────────────────────────────────────
create or replace function public.can_trade(uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.status = 'verified'
  );
$$;

create or replace function private.is_active_staff(uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff s
    where s.id = uid and s.is_active and s.deleted_at is null
  );
$$;

create or replace function private.is_supervisor(uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff s
    where s.id = uid and s.is_active and s.deleted_at is null and s.role = 'supervisor'
  );
$$;

-- تضارب المصالح (A15)
create or replace function private.staff_conflicts_with_user(staff_uid uuid, user_uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff s
    where s.id = staff_uid and s.linked_profile_id = user_uid
  );
$$;

create or replace function private.staff_conflicts_with_trade(staff_uid uuid, p_trade_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trades t
    join public.staff s on s.id = staff_uid
    where t.id = p_trade_id
      and s.linked_profile_id in (t.owner_id, t.taker_id)
  );
$$;

create or replace function private.is_trade_party(p_trade_id uuid, uid uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trades t
    where t.id = p_trade_id and uid in (t.owner_id, t.taker_id)
  );
$$;

-- عضو اللجنة يقرأ محادثة صفقة فقط إذا:
-- عليها بلاغ + لا تضارب + سجّل فتحها (staff_open_report_chat) خلال آخر ساعتين.
-- هكذا لا يمكن قراءة أي محادثة بدون أن يُسجَّل ذلك (A17).
create or replace function private.staff_can_read_trade_chat(staff_uid uuid, p_trade_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select private.is_active_staff(staff_uid)
     and not private.staff_conflicts_with_trade(staff_uid, p_trade_id)
     and exists (
       select 1
       from public.reports r
       join public.staff_logs l on l.target_id = r.id
       where r.trade_id = p_trade_id
         and l.staff_id = staff_uid
         and l.action = 'open_report_chat'
         and l.created_at > now() - interval '2 hours'
     );
$$;

create or replace function private.try_uuid(t text)
returns uuid
language plpgsql immutable
as $$
begin
  return t::uuid;
exception when others then
  return null;
end;
$$;

-- قناة Realtime للصفقة: trade:{trade_id}
create or replace function private.trade_id_from_topic(topic text)
returns uuid
language sql immutable
as $$
  select case when topic like 'trade:%' then private.try_uuid(substr(topic, 7)) end;
$$;

create or replace function private.require_uid()
returns uuid
language plpgsql stable
as $$
declare
  v uuid := auth.uid();
begin
  if v is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  return v;
end;
$$;

-- يرجع الملف الشخصي للمستخدم، ويرفض المحظور
create or replace function private.require_active_profile(uid uuid)
returns public.profiles
language plpgsql stable security definer
set search_path = public
as $$
declare
  v public.profiles;
begin
  select * into v from public.profiles where id = uid;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  if v.status = 'banned' then
    raise exception 'ACCOUNT_BANNED';
  end if;
  return v;
end;
$$;

create or replace function private.require_staff()
returns uuid
language plpgsql stable security definer
set search_path = public
as $$
declare
  v uuid := auth.uid();
begin
  if v is null or not private.is_active_staff(v) then
    raise exception 'NOT_STAFF';
  end if;
  return v;
end;
$$;

create or replace function private.normalize_whatsapp(p text)
returns text
language sql immutable
as $$
  select regexp_replace(
           regexp_replace(coalesce(p, ''), '[\s\-\(\)\.]', '', 'g'),
           '^00', '+'
         );
$$;

create or replace function private.normalize_passport(p text)
returns text
language sql immutable
as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[\s\-]', '', 'g')), '');
$$;

create or replace function private.identity_banned(p_whatsapp text, p_passport text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.banned_identities b
    where b.lifted_at is null
      and (
        (p_whatsapp is not null and b.whatsapp = p_whatsapp)
        or (p_passport is not null and b.passport_number = p_passport)
      )
  );
$$;

-- حساب المبلغ المقابل (01-database-supabase.md §2 trades)
create or replace function private.counter_amount(p_have public.currency, p_amount numeric, p_rate numeric)
returns numeric
language sql immutable
as $$
  select round(
    case when p_have = 'RUB' then p_amount * p_rate   -- الناتج بالأوقية القديمة
         else p_amount / p_rate                        -- الناتج بالروبل
    end, 2);
$$;

create or replace function private.log_staff(
  p_staff_id uuid,
  p_action public.staff_action,
  p_target_user_id uuid,
  p_target_id uuid,
  p_note text
)
returns void
language sql security definer
set search_path = public
as $$
  insert into public.staff_logs (staff_id, action, target_user_id, target_id, note)
  values (p_staff_id, p_action, p_target_user_id, p_target_id, p_note);
$$;

create or replace function private.add_system_message(p_trade_id uuid, p_event text)
returns void
language sql security definer
set search_path = public
as $$
  insert into public.messages (trade_id, sender_id, type, system_event)
  values (p_trade_id, null, 'system', p_event);
$$;

-- ─────────────────────────────────────────────
-- الإشعارات: طلب غير متزامن إلى Edge Function send-push عبر pg_net.
-- pg_net يرسل الطلب بعد COMMIT فقط، فلا إشعار لعملية فشلت.
-- أي خطأ هنا لا يُفشل العملية الأصلية.
-- ─────────────────────────────────────────────
create or replace function private.notify(p_event text, p_recipients uuid[], p_data jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'send_push_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    raise warning 'send-push is not configured in Vault (send_push_url / service_role_key)';
    return;
  end if;

  perform net.http_post(
    url     := v_url,
    body    := jsonb_build_object(
                 'event', p_event,
                 'recipients', coalesce(to_jsonb(p_recipients), '[]'::jsonb),
                 'data', coalesce(p_data, '{}'::jsonb)
               ),
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'Authorization', 'Bearer ' || v_key
               ),
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'notify(%) failed: %', p_event, sqlerrm;
end;
$$;

-- يعيد العرض بعد انتهاء صفقة عليه.
-- p_done = المبلغ الذي اكتمل فعلاً (0 عند الرفض أو الإلغاء أو الانتهاء).
-- إذا لم يعد المالك يستطيع التداول (حُظر مثلاً) يُلغى العرض بدل فتحه.
create or replace function private.release_offer(p_offer_id uuid, p_trade_id uuid, p_done numeric)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_o public.offers;
  v_remaining numeric(14,2);
begin
  select * into v_o from public.offers where id = p_offer_id for update;
  if not found or v_o.locked_by_trade is distinct from p_trade_id then
    return;
  end if;

  v_remaining := v_o.remaining_amount - coalesce(p_done, 0);

  update public.offers
  set remaining_amount = v_remaining,
      status = case
                 when v_remaining <= 0 then 'completed'::public.offer_status
                 when public.can_trade(v_o.owner_id) then 'open'::public.offer_status
                 else 'cancelled'::public.offer_status
               end,
      locked_by_trade = null,
      updated_at = now()
  where id = p_offer_id;
end;
$$;
