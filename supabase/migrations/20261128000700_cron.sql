-- حوّلي: المهمة الدورية (pg_cron)
-- راجع 01-database-supabase.md §7

create or replace function private.expire_trades()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  v_t public.trades;
  v_count int := 0;
begin
  for v_t in
    select * from public.trades
    where status = 'active' and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    update public.trades set status = 'expired', closed_at = now() where id = v_t.id;
    perform private.release_offer(v_t.offer_id, v_t.id, 0);
    perform private.add_system_message(v_t.id, 'trade_expired');
    perform private.notify('trade_expired', array[v_t.owner_id, v_t.taker_id],
                           jsonb_build_object('trade_id', v_t.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- كل دقيقة. cron.schedule بنفس الاسم يحدّث المهمة إذا كانت موجودة.
select cron.schedule('hawwili-expire-trades', '* * * * *', $$select private.expire_trades()$$);
