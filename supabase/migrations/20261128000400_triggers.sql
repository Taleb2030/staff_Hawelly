-- حوّلي: الـ Triggers
-- إنشاء الملف الشخصي، التقييمات، الحظر، ومنع الحذف والتعديل.

-- ─────────────────────────────────────────────
-- إنشاء الصف تلقائياً عند التسجيل (01 §2 profiles)
-- - @users.hawwili.app  → صف في profiles من raw_user_meta_data
-- - @staff.hawwili.app  → مسموح فقط إذا أنشأته Edge Function (app_metadata.hawwili_staff)
--                          أو كان في private.staff_signup_allowlist (المشرف الأول)
-- - أي بريد آخر          → مرفوض
-- ─────────────────────────────────────────────
create or replace function private.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_email     text := lower(coalesce(new.email, ''));
  v_username  text := split_part(v_email, '@', 1);
  v_full_name text;
  v_lang      text;
  v_allow     private.staff_signup_allowlist;
begin
  if v_email like '%@users.hawwili.app' then
    v_full_name := regexp_replace(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '\s+', ' ', 'g');
    v_lang := coalesce(new.raw_user_meta_data ->> 'language', 'ar');
    if v_lang not in ('ar', 'en', 'fr') then
      v_lang := 'ar';
    end if;
    if v_username !~ '^[a-z0-9_]{3,20}$' then
      raise exception 'INVALID_USERNAME';
    end if;
    if char_length(v_full_name) < 2 or char_length(v_full_name) > 100 then
      raise exception 'INVALID_FULL_NAME';
    end if;
    insert into public.profiles (id, username, full_name, language)
    values (new.id, v_username, v_full_name, v_lang);
    return new;
  end if;

  if v_email like '%@staff.hawwili.app' then
    -- أنشأته Edge Function staff-create-member (لا يستطيع العميل وضع app_metadata)
    if coalesce(new.raw_app_meta_data ->> 'hawwili_staff', '') = 'true' then
      return new;
    end if;
    -- المشرف الأول (seed_supervisor.sql)
    select * into v_allow from private.staff_signup_allowlist where email = v_email;
    if found then
      insert into public.staff (id, username, full_name, role)
      values (new.id, v_allow.username, v_allow.full_name, v_allow.role);
      delete from private.staff_signup_allowlist where email = v_email;
      return new;
    end if;
  end if;

  raise exception 'SIGNUP_NOT_ALLOWED';
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ─────────────────────────────────────────────
-- التقييم: تحديث rating_avg و rating_count
-- ─────────────────────────────────────────────
create or replace function private.on_rating_insert()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  update public.profiles p
  set rating_count = s.cnt,
      rating_avg   = round(s.avg_stars, 1)
  from (
    select count(*)::int as cnt, avg(stars)::numeric as avg_stars
    from public.ratings where rated_id = new.rated_id
  ) s
  where p.id = new.rated_id;
  return null;
end;
$$;

create trigger ratings_update_profile
  after insert on public.ratings
  for each row execute function private.on_rating_insert();

-- ─────────────────────────────────────────────
-- الحظر: إلغاء العروض المفتوحة (01 §4 Trigger مهم، A13)
-- الصفقات النشطة تبقى، والعرض المقفل يُلغى عند انتهاء صفقته (release_offer).
-- ─────────────────────────────────────────────
create or replace function private.on_profile_banned()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  update public.offers
  set status = 'cancelled', updated_at = now()
  where owner_id = new.id and status = 'open';
  return null;
end;
$$;

create trigger profiles_on_banned
  after update of status on public.profiles
  for each row
  when (new.status = 'banned' and old.status is distinct from 'banned')
  execute function private.on_profile_banned();

-- ─────────────────────────────────────────────
-- updated_at للعروض
-- ─────────────────────────────────────────────
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger offers_touch_updated_at
  before update on public.offers
  for each row execute function private.touch_updated_at();

-- ─────────────────────────────────────────────
-- منع الحذف: لا شيء يُحذف (حتى بمفتاح service_role)
-- ─────────────────────────────────────────────
create or replace function private.forbid_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'DELETE_NOT_ALLOWED';
end;
$$;

create trigger profiles_no_delete              before delete on public.profiles              for each row execute function private.forbid_delete();
create trigger staff_no_delete                 before delete on public.staff                 for each row execute function private.forbid_delete();
create trigger verification_requests_no_delete before delete on public.verification_requests for each row execute function private.forbid_delete();
create trigger offers_no_delete                before delete on public.offers                for each row execute function private.forbid_delete();
create trigger trades_no_delete                before delete on public.trades                for each row execute function private.forbid_delete();
create trigger messages_no_delete              before delete on public.messages              for each row execute function private.forbid_delete();
create trigger ratings_no_delete               before delete on public.ratings               for each row execute function private.forbid_delete();
create trigger reports_no_delete               before delete on public.reports               for each row execute function private.forbid_delete();
create trigger banned_identities_no_delete     before delete on public.banned_identities     for each row execute function private.forbid_delete();
create trigger staff_logs_no_delete            before delete on public.staff_logs            for each row execute function private.forbid_delete();

-- ─────────────────────────────────────────────
-- منع التعديل
-- ─────────────────────────────────────────────

-- الرسائل: لا تعديل إلا read_at، ومرة واحدة فقط (من فارغ إلى وقت)
create or replace function private.messages_guard_update()
returns trigger
language plpgsql
as $$
declare
  r public.messages;
begin
  r := new;
  r.read_at := old.read_at;
  if r is distinct from old then
    raise exception 'UPDATE_NOT_ALLOWED';
  end if;
  if old.read_at is not null and new.read_at is distinct from old.read_at then
    raise exception 'UPDATE_NOT_ALLOWED';
  end if;
  return new;
end;
$$;

create trigger messages_guard_update
  before update on public.messages
  for each row execute function private.messages_guard_update();

-- سجل اللجنة: لا تعديل إطلاقاً
create or replace function private.forbid_update()
returns trigger
language plpgsql
as $$
begin
  raise exception 'UPDATE_NOT_ALLOWED';
end;
$$;

create trigger staff_logs_no_update
  before update on public.staff_logs
  for each row execute function private.forbid_update();

-- طلبات التوثيق: الصور والرقم لا يتغيران، والطلب المُراجَع لا يتغير
create or replace function private.verification_requests_guard_update()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.whatsapp is distinct from old.whatsapp
     or new.passport_paths is distinct from old.passport_paths
     or new.created_at is distinct from old.created_at
     or old.status <> 'pending' then
    raise exception 'UPDATE_NOT_ALLOWED';
  end if;
  return new;
end;
$$;

create trigger verification_requests_guard_update
  before update on public.verification_requests
  for each row execute function private.verification_requests_guard_update();

-- الهويات المحظورة: لا يتغير إلا بيانات رفع الحظر، ومرة واحدة
create or replace function private.banned_identities_guard_update()
returns trigger
language plpgsql
as $$
begin
  if old.lifted_at is not null
     or new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.whatsapp is distinct from old.whatsapp
     or new.passport_number is distinct from old.passport_number
     or new.reason is distinct from old.reason
     or new.report_id is distinct from old.report_id
     or new.banned_by is distinct from old.banned_by
     or new.created_at is distinct from old.created_at then
    raise exception 'UPDATE_NOT_ALLOWED';
  end if;
  return new;
end;
$$;

create trigger banned_identities_guard_update
  before update on public.banned_identities
  for each row execute function private.banned_identities_guard_update();

-- ─────────────────────────────────────────────
-- الرسائل: تحقق قبل الإدراج + إشعار بعده
-- ─────────────────────────────────────────────
create or replace function private.messages_before_insert()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  new.created_at := now();
  new.read_at := null;

  if new.type <> 'system' then
    if not private.is_trade_party(new.trade_id, new.sender_id) then
      raise exception 'NOT_TRADE_PARTY';
    end if;
    if new.reply_to_id is not null and not exists (
      select 1 from public.messages m
      where m.id = new.reply_to_id and m.trade_id = new.trade_id
    ) then
      raise exception 'INVALID_REPLY';
    end if;
  end if;
  return new;
end;
$$;

create trigger messages_before_insert
  before insert on public.messages
  for each row execute function private.messages_before_insert();

-- إشعار "رسالة جديدة" للطرف الآخر (ليس لرسائل النظام)
create or replace function private.messages_after_insert()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_t public.trades;
  v_recipient uuid;
  v_name text;
begin
  if new.type = 'system' then
    return null;
  end if;
  select * into v_t from public.trades where id = new.trade_id;
  v_recipient := case when new.sender_id = v_t.owner_id then v_t.taker_id else v_t.owner_id end;
  select full_name into v_name from public.profiles where id = new.sender_id;

  perform private.notify(
    'new_message',
    array[v_recipient],
    jsonb_build_object(
      'trade_id', new.trade_id,
      'name', v_name,
      'type', new.type,
      'preview', case when new.type = 'text' then left(new.body, 120) end
    )
  );
  return null;
end;
$$;

create trigger messages_after_insert
  after insert on public.messages
  for each row execute function private.messages_after_insert();
