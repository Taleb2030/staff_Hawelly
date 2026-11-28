-- حوّلي: Realtime
-- راجع 01-database-supabase.md §9

-- postgres_changes على الجداول (RLS تُطبَّق على كل حدث)
do $$
declare
  t text;
begin
  foreach t in array array['offers', 'trades', 'messages', 'verification_requests', 'reports'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- "يكتب الآن..." و "متصل الآن": Broadcast و Presence على قناة خاصة trade:{trade_id}
-- الواجهة تفتح القناة بـ { config: { private: true } }، فلا يدخلها إلا طرفا الصفقة.
create policy trade_channel_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and private.is_trade_party(private.trade_id_from_topic(realtime.topic()), (select auth.uid()))
  );

create policy trade_channel_write on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and private.is_trade_party(private.trade_id_from_topic(realtime.topic()), (select auth.uid()))
  );
