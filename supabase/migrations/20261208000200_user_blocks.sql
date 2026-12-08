-- ريم-أكس: حظر مستخدم (شرط App Store للمحتوى الذي ينشئه المستخدمون، الإرشاد 1.2)
--
-- • كل مستخدم يرى قائمة من حظرهم فقط (لا يعرف من حظره).
-- • لا تبدأ صفقة جديدة بين شخصين بينهما حظر (في أي اتجاه): BLOCKED.
-- • لا رسائل بينهما في صفقة قائمة (رسائل النظام تستمر حتى تُغلق الصفقة أو تنتهي مهلتها).
-- • التطبيق يخفي عروض من حظرتهم من الصفحة الرئيسية.

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;

drop policy if exists user_blocks_select_own on public.user_blocks;
create policy user_blocks_select_own on public.user_blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()));

grant select on public.user_blocks to authenticated;
grant select, insert, update, delete on public.user_blocks to service_role;

create or replace function private.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create or replace function public.block_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_user_id is null or p_user_id = v_uid then
    raise exception 'INVALID_USER';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, p_user_id)
  on conflict do nothing;
end;
$$;

create or replace function public.unblock_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  delete from public.user_blocks where blocker_id = v_uid and blocked_id = p_user_id;
end;
$$;

revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

-- لا صفقة جديدة بين محظورَين
create or replace function private.trades_block_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blocked_between(new.owner_id, new.taker_id) then
    raise exception 'BLOCKED';
  end if;
  return new;
end;
$$;

drop trigger if exists trades_block_check on public.trades;
create trigger trades_block_check
  before insert on public.trades
  for each row execute function private.trades_block_check();

-- لا رسائل بين محظورَين (رسائل النظام مستثناة)
create or replace function private.messages_block_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type <> 'system' and exists (
    select 1 from public.trades t
    where t.id = new.trade_id and private.is_blocked_between(t.owner_id, t.taker_id)
  ) then
    raise exception 'BLOCKED';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_block_check on public.messages;
create trigger messages_block_check
  before insert on public.messages
  for each row execute function private.messages_block_check();
