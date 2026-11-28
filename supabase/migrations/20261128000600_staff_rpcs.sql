-- حوّلي: دوال اللجنة (RPC)
-- راجع 01-database-supabase.md §4 (للجنة)
-- كل دالة: عضو نشط + لا تضارب مصالح + تسجيل في staff_logs.

-- ─────────────────────────────────────────────
-- التوثيق
-- ─────────────────────────────────────────────
create or replace function public.staff_approve_verification(p_request_id uuid, p_passport_number text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_r public.verification_requests;
  v_passport text := private.normalize_passport(p_passport_number);
  v_status public.user_status;
begin
  select * into v_r from public.verification_requests where id = p_request_id for update;
  if not found then
    raise exception 'REQUEST_NOT_FOUND';
  end if;
  if private.staff_conflicts_with_user(v_staff, v_r.user_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;
  if v_r.status <> 'pending' then
    raise exception 'REQUEST_NOT_PENDING';
  end if;
  if v_passport is null then
    raise exception 'PASSPORT_NUMBER_REQUIRED';
  end if;
  if v_passport !~ '^[A-Z0-9]{5,20}$' then
    raise exception 'INVALID_PASSPORT_NUMBER';
  end if;
  if private.identity_banned(v_r.whatsapp, v_passport) then
    raise exception 'IDENTITY_BANNED';
  end if;

  select status into v_status from public.profiles where id = v_r.user_id for update;
  if v_status = 'banned' then
    raise exception 'USER_BANNED';
  end if;

  update public.verification_requests
  set status = 'approved', passport_number = v_passport, reviewed_by = v_staff, reviewed_at = now()
  where id = v_r.id;

  update public.profiles set status = 'verified' where id = v_r.user_id;

  perform private.log_staff(v_staff, 'verify', v_r.user_id, v_r.id, null);
  perform private.notify('verification_approved', array[v_r.user_id], '{}'::jsonb);
end;
$$;

create or replace function public.staff_reject_verification(p_request_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_r public.verification_requests;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status public.user_status;
begin
  if v_reason is null then
    raise exception 'REASON_REQUIRED';
  end if;
  select * into v_r from public.verification_requests where id = p_request_id for update;
  if not found then
    raise exception 'REQUEST_NOT_FOUND';
  end if;
  if private.staff_conflicts_with_user(v_staff, v_r.user_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;
  if v_r.status <> 'pending' then
    raise exception 'REQUEST_NOT_PENDING';
  end if;

  update public.verification_requests
  set status = 'rejected', reject_reason = v_reason, reviewed_by = v_staff, reviewed_at = now()
  where id = v_r.id;

  select status into v_status from public.profiles where id = v_r.user_id for update;
  if v_status = 'pending' then
    update public.profiles set status = 'rejected' where id = v_r.user_id;
  end if;

  perform private.log_staff(v_staff, 'reject_verification', v_r.user_id, v_r.id, v_reason);
  perform private.notify('verification_rejected', array[v_r.user_id], jsonb_build_object('reason', v_reason));
end;
$$;

-- ─────────────────────────────────────────────
-- البلاغات
-- ─────────────────────────────────────────────

-- تُستدعى عند كل فتح لمحادثة بلاغ (A17). ترجع trade_id.
-- بدون هذا الاستدعاء لا تسمح السياسات بقراءة الرسائل (private.staff_can_read_trade_chat).
create or replace function public.staff_open_report_chat(p_report_id uuid)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_r public.reports;
begin
  select * into v_r from public.reports where id = p_report_id;
  if not found then
    raise exception 'REPORT_NOT_FOUND';
  end if;
  if private.staff_conflicts_with_trade(v_staff, v_r.trade_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;
  perform private.log_staff(v_staff, 'open_report_chat', v_r.reported_id, v_r.id, null);
  return v_r.trade_id;
end;
$$;

create or replace function public.staff_resolve_report(p_report_id uuid, p_note text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_r public.reports;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_note is null then
    raise exception 'NOTE_REQUIRED';
  end if;
  select * into v_r from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'REPORT_NOT_FOUND';
  end if;
  if private.staff_conflicts_with_trade(v_staff, v_r.trade_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;
  if v_r.status <> 'open' then
    raise exception 'REPORT_NOT_OPEN';
  end if;

  update public.reports
  set status = 'resolved_no_action', handled_by = v_staff, handled_at = now(), resolution_note = v_note
  where id = v_r.id;

  perform private.log_staff(v_staff, 'resolve_report', v_r.reported_id, v_r.id, v_note);
end;
$$;

-- ─────────────────────────────────────────────
-- الحظر: العضو يحظر وحده (4.9)
-- ─────────────────────────────────────────────
create or replace function public.staff_ban_user(p_user_id uuid, p_reason text, p_report_id uuid default null)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status public.user_status;
  v_r public.reports;
  v_whatsapp text;
  v_passport text;
  v_ban_id uuid;
begin
  if v_reason is null then
    raise exception 'REASON_REQUIRED';
  end if;
  if private.staff_conflicts_with_user(v_staff, p_user_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;

  select status into v_status from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_status = 'banned' then
    raise exception 'ALREADY_BANNED';
  end if;

  if p_report_id is not null then
    select * into v_r from public.reports where id = p_report_id for update;
    if not found then
      raise exception 'REPORT_NOT_FOUND';
    end if;
    if p_user_id <> v_r.reporter_id and p_user_id <> v_r.reported_id then
      raise exception 'REPORT_USER_MISMATCH';
    end if;
    if private.staff_conflicts_with_trade(v_staff, v_r.trade_id) then
      raise exception 'CONFLICT_OF_INTEREST';
    end if;
    if v_r.status <> 'open' then
      raise exception 'REPORT_NOT_OPEN';
    end if;
  end if;

  -- الواتساب ورقم الجواز من آخر طلب موافَق عليه (أو آخر طلب إن لم يوجد)
  select whatsapp, passport_number into v_whatsapp, v_passport
  from public.verification_requests
  where user_id = p_user_id
  order by (status = 'approved') desc, created_at desc
  limit 1;

  update public.profiles set status = 'banned' where id = p_user_id;  -- trigger يلغي العروض المفتوحة

  insert into public.banned_identities (user_id, whatsapp, passport_number, reason, report_id, banned_by)
  values (p_user_id, v_whatsapp, v_passport, v_reason, p_report_id, v_staff)
  returning id into v_ban_id;

  if p_report_id is not null then
    update public.reports
    set status = 'resolved_banned', handled_by = v_staff, handled_at = now(), resolution_note = v_reason
    where id = p_report_id;
  end if;

  perform private.log_staff(v_staff, 'ban', p_user_id, coalesce(p_report_id, v_ban_id), v_reason);
  return v_ban_id;
end;
$$;

-- رفع الحظر: يعود موثَّقاً إذا كان له طلب موافَق عليه، وإلا unverified
create or replace function public.staff_unban_user(p_user_id uuid, p_lift_reason text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_staff uuid := private.require_staff();
  v_reason text := nullif(btrim(coalesce(p_lift_reason, '')), '');
  v_ban_id uuid;
begin
  if v_reason is null then
    raise exception 'REASON_REQUIRED';
  end if;
  if private.staff_conflicts_with_user(v_staff, p_user_id) then
    raise exception 'CONFLICT_OF_INTEREST';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  update public.banned_identities
  set lifted_at = now(), lifted_by = v_staff, lift_reason = v_reason
  where user_id = p_user_id and lifted_at is null
  returning id into v_ban_id;
  if v_ban_id is null then
    raise exception 'NOT_BANNED';
  end if;

  update public.profiles
  set status = case
                 when exists (select 1 from public.verification_requests
                              where user_id = p_user_id and status = 'approved')
                 then 'verified'::public.user_status
                 else 'unverified'::public.user_status
               end
  where id = p_user_id;

  perform private.log_staff(v_staff, 'unban', p_user_id, v_ban_id, v_reason);
end;
$$;

-- ─────────────────────────────────────────────
-- للـ Edge Functions فقط (service_role): تسجيل عمليات المشرف
-- ─────────────────────────────────────────────
create or replace function public.service_log_staff_action(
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
  select private.log_staff(p_staff_id, p_action, p_target_user_id, p_target_id, p_note);
$$;

-- ─────────────────────────────────────────────
-- أسماء أعضاء اللجنة (للأعضاء). المشرف يقرأ جدول staff كاملاً.
-- ─────────────────────────────────────────────
create or replace view public.staff_directory as
select id, username, full_name, role, is_active, deleted_at
from public.staff
where private.is_active_staff(auth.uid());
