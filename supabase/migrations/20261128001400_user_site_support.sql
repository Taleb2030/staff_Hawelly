-- حوّلي: دعم موقع المستخدمين
-- 1) profiles في Realtime: حتى ينتقل المستخدم فوراً لشاشة الحظر أو يتحدث توثيقه (02 §10).
--    الواجهة تشترك بفلتر id=eq.{uid}، فلا يصلها إلا صفها.
-- 2) my_conversations(): قائمة المحادثات (آخر رسالة + عدد غير المقروءة) في طلب واحد (02 §6.1).

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end;
$$;

create or replace function public.my_conversations()
returns table (
  trade_id uuid,
  last_message_id uuid,
  last_type public.message_type,
  last_body text,
  last_system_event text,
  last_sender_id uuid,
  last_at timestamptz,
  unread int
)
language sql stable security definer
set search_path = public
as $$
  select
    t.id,
    lm.id,
    lm.type,
    left(lm.body, 120),
    lm.system_event,
    lm.sender_id,
    coalesce(lm.created_at, t.started_at),
    (
      select count(*)::int from public.messages m
      where m.trade_id = t.id
        and m.sender_id is not null
        and m.sender_id <> auth.uid()
        and m.read_at is null
    )
  from public.trades t
  left join lateral (
    select * from public.messages m
    where m.trade_id = t.id
    order by m.created_at desc
    limit 1
  ) lm on true
  where auth.uid() in (t.owner_id, t.taker_id)
  order by coalesce(lm.created_at, t.started_at) desc;
$$;

revoke execute on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;
