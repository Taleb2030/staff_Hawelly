-- حوّلي: الإضافات والأنواع
-- راجع 01-database-supabase.md §0 و§1

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- مخطط داخلي لا يُعرض عبر الـ API (PostgREST يعرض public فقط)
create schema if not exists private;
revoke all on schema private from public;

create type public.user_status   as enum ('unverified', 'pending', 'verified', 'rejected', 'banned');
create type public.currency      as enum ('RUB', 'UM');  -- UM = الأوقية القديمة (A1)
create type public.offer_status  as enum ('open', 'locked', 'completed', 'cancelled');
create type public.trade_status  as enum ('active', 'completed', 'rejected', 'cancelled', 'expired');
create type public.message_type  as enum ('text', 'image', 'voice', 'system');  -- system = رسالة نظام (A19)
create type public.verif_status  as enum ('pending', 'approved', 'rejected');
create type public.report_status as enum ('open', 'resolved_banned', 'resolved_no_action');
create type public.staff_role    as enum ('supervisor', 'member');
create type public.staff_action  as enum (
  'verify', 'reject_verification', 'ban', 'unban',
  'open_report_chat', 'resolve_report', 'reset_password',
  'create_member', 'deactivate_member', 'activate_member',
  'delete_member', 'reset_member_password'
);
