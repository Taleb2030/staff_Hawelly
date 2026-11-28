-- حوّلي: RLS والصلاحيات
-- راجع 01-database-supabase.md §8
-- القاعدة: القراءة بالسياسات، والكتابة عبر RPC فقط
-- (الاستثناءات: إرسال رسالة INSERT مباشر، وحذف اشتراك إشعارات).

-- ─────────────────────────────────────────────
-- تفعيل RLS على كل الجداول
-- ─────────────────────────────────────────────
alter table public.profiles              enable row level security;
alter table public.staff                 enable row level security;
alter table public.verification_requests enable row level security;
alter table public.offers                enable row level security;
alter table public.trades                enable row level security;
alter table public.messages              enable row level security;
alter table public.ratings               enable row level security;
alter table public.reports               enable row level security;
alter table public.banned_identities     enable row level security;
alter table public.staff_logs            enable row level security;
alter table public.push_subscriptions    enable row level security;
alter table private.staff_signup_allowlist enable row level security;

-- ─────────────────────────────────────────────
-- صلاحيات الجداول (حماية إضافية فوق RLS)
-- ─────────────────────────────────────────────
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on
  public.profiles, public.staff, public.verification_requests, public.offers, public.trades,
  public.messages, public.ratings, public.reports, public.banned_identities,
  public.staff_logs, public.push_subscriptions
to authenticated;

-- إرسال رسالة: أعمدة محددة فقط (لا read_at، ولا system_event، ولا created_at)
grant insert (id, trade_id, sender_id, type, body, media_path, duration_sec, reply_to_id)
  on public.messages to authenticated;

grant delete on public.push_subscriptions to authenticated;

grant select on public.my_verification_status, public.staff_directory to authenticated;

-- ─────────────────────────────────────────────
-- صلاحيات الدوال
-- ─────────────────────────────────────────────
revoke execute on all functions in schema public  from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

-- قبل الدخول
grant execute on function public.is_username_available(text) to anon, authenticated;

-- المستخدمون
grant execute on function public.can_trade(uuid)                                            to authenticated;
grant execute on function public.update_my_settings(text, boolean)                          to authenticated;
grant execute on function public.clear_must_change_password()                               to authenticated;
grant execute on function public.register_push_subscription(text, text, text, text)        to authenticated;
grant execute on function public.unregister_push_subscription(text)                         to authenticated;
grant execute on function public.submit_verification(text, text[])                          to authenticated;
grant execute on function public.create_offer(public.currency, numeric, numeric, boolean, text) to authenticated;
grant execute on function public.update_offer(uuid, numeric, numeric, boolean, text)        to authenticated;
grant execute on function public.cancel_offer(uuid)                                         to authenticated;
grant execute on function public.start_trade(uuid, numeric)                                 to authenticated;
grant execute on function public.confirm_trade(uuid)                                        to authenticated;
grant execute on function public.reject_trade(uuid)                                         to authenticated;
grant execute on function public.cancel_trade(uuid)                                         to authenticated;
grant execute on function public.rate_trade(uuid, int)                                      to authenticated;
grant execute on function public.report_trade(uuid, text)                                   to authenticated;
grant execute on function public.mark_messages_read(uuid)                                   to authenticated;

-- اللجنة (كل دالة تتحقق بنفسها أن المستدعي عضو نشط)
grant execute on function public.staff_approve_verification(uuid, text) to authenticated;
grant execute on function public.staff_reject_verification(uuid, text)  to authenticated;
grant execute on function public.staff_open_report_chat(uuid)           to authenticated;
grant execute on function public.staff_resolve_report(uuid, text)       to authenticated;
grant execute on function public.staff_ban_user(uuid, text, uuid)       to authenticated;
grant execute on function public.staff_unban_user(uuid, text)           to authenticated;

-- Edge Functions فقط
grant execute on function public.service_log_staff_action(uuid, public.staff_action, uuid, uuid, text) to service_role;

-- الدوال المساعدة التي تستدعيها السياسات (تُنفَّذ بصلاحية المستعلم)
grant usage on schema private to authenticated;
grant execute on function private.is_active_staff(uuid)                  to authenticated;
grant execute on function private.is_supervisor(uuid)                    to authenticated;
grant execute on function private.staff_conflicts_with_user(uuid, uuid)  to authenticated;
grant execute on function private.staff_conflicts_with_trade(uuid, uuid) to authenticated;
grant execute on function private.is_trade_party(uuid, uuid)             to authenticated;
grant execute on function private.staff_can_read_trade_chat(uuid, uuid)  to authenticated;
grant execute on function private.try_uuid(text)                         to authenticated;
grant execute on function private.trade_id_from_topic(text)              to authenticated;

-- الدوال الجديدة لاحقاً في public لا تُتاح تلقائياً لـ anon/authenticated (Supabase يتيحها افتراضياً).
-- أي دالة جديدة تحتاج GRANT صريحاً، مع REVOKE ... FROM PUBLIC.
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- ─────────────────────────────────────────────
-- السياسات
-- ─────────────────────────────────────────────

-- profiles: يقرأ الجميع (المسجلون). التعديل عبر update_my_settings فقط.
create policy profiles_select on public.profiles
  for select to authenticated
  using (true);

-- staff: كل عضو يقرأ صفه، والمشرف يقرأ الكل. الأسماء للأعضاء عبر view staff_directory.
create policy staff_select on public.staff
  for select to authenticated
  using (id = (select auth.uid()) or private.is_supervisor((select auth.uid())));

-- verification_requests: اللجنة فقط، ما عدا طلبات الحساب المرتبط.
-- المستخدم يرى حالته عبر view my_verification_status (بدون الواتساب والجواز).
create policy verification_requests_select_staff on public.verification_requests
  for select to authenticated
  using (
    private.is_active_staff((select auth.uid()))
    and not private.staff_conflicts_with_user((select auth.uid()), user_id)
  );

-- offers: المفتوحة والمقفلة للجميع، وعروضي بكل حالاتها، واللجنة ترى الكل.
create policy offers_select on public.offers
  for select to authenticated
  using (
    status in ('open', 'locked')
    or owner_id = (select auth.uid())
    or private.is_active_staff((select auth.uid()))
  );

-- trades: طرفا الصفقة، واللجنة بدون تضارب (بيانات الصفقة فقط، لا المحادثة).
create policy trades_select on public.trades
  for select to authenticated
  using (
    (select auth.uid()) in (owner_id, taker_id)
    or (
      private.is_active_staff((select auth.uid()))
      and not private.staff_conflicts_with_trade((select auth.uid()), id)
    )
  );

-- messages: طرفا الصفقة. اللجنة فقط لصفقة عليها بلاغ وبعد تسجيل الفتح (A17).
create policy messages_select on public.messages
  for select to authenticated
  using (
    private.is_trade_party(trade_id, (select auth.uid()))
    or private.staff_can_read_trade_chat((select auth.uid()), trade_id)
  );

-- إرسال: المرسل = أنا، طرف في الصفقة، غير محظور، وليست رسالة نظام.
create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and type in ('text', 'image', 'voice')
    and system_event is null
    and private.is_trade_party(trade_id, (select auth.uid()))
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.status <> 'banned'
    )
  );

-- ratings: يقرأ الجميع.
create policy ratings_select on public.ratings
  for select to authenticated
  using (true);

-- reports: المُبلِّغ يرى بلاغاته، واللجنة ترى الكل ما عدا ما هي طرف فيه.
create policy reports_select on public.reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or (
      private.is_active_staff((select auth.uid()))
      and not private.staff_conflicts_with_trade((select auth.uid()), trade_id)
    )
  );

-- banned_identities: اللجنة فقط.
create policy banned_identities_select on public.banned_identities
  for select to authenticated
  using (private.is_active_staff((select auth.uid())));

-- staff_logs: العضو يرى سجلاته فقط، والمشرف يرى الكل.
create policy staff_logs_select on public.staff_logs
  for select to authenticated
  using (
    (staff_id = (select auth.uid()) and private.is_active_staff((select auth.uid())))
    or private.is_supervisor((select auth.uid()))
  );

-- push_subscriptions: اشتراكاتي فقط (الإضافة عبر register_push_subscription).
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated
  using (user_id = (select auth.uid()));
