-- حوّلي: إشعارات تطبيق الهاتف (Expo Push) بجانب إشعارات المتصفح (Web Push).
-- كل جهاز = رمز Expo واحد. إذا دخل الجهاز بحساب آخر يُنقل الرمز إلى الحساب الجديد.
-- send-push يرسل إلى الجدولين بنفس النصوص.

create table if not exists public.expo_push_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  token      text not null unique,
  platform   text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now()
);
create index if not exists expo_push_tokens_user_idx on public.expo_push_tokens (user_id);

alter table public.expo_push_tokens enable row level security;

-- القراءة والحذف لأجهزتي فقط، والإضافة عبر register_expo_push_token
drop policy if exists expo_push_tokens_select on public.expo_push_tokens;
create policy expo_push_tokens_select on public.expo_push_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists expo_push_tokens_delete on public.expo_push_tokens;
create policy expo_push_tokens_delete on public.expo_push_tokens
  for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, delete on public.expo_push_tokens to authenticated;
grant all on public.expo_push_tokens to service_role;

create or replace function public.register_expo_push_token(p_token text, p_platform text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_active_profile(v_uid);
  if coalesce(p_token, '') !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$'
     or coalesce(p_platform, '') not in ('ios', 'android') then
    raise exception 'INVALID_SUBSCRIPTION';
  end if;
  insert into public.expo_push_tokens (user_id, token, platform)
  values (v_uid, p_token, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        created_at = now();
end;
$$;

create or replace function public.unregister_expo_push_token(p_token text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := private.require_uid();
begin
  delete from public.expo_push_tokens where token = p_token and user_id = v_uid;
end;
$$;

revoke all on function public.register_expo_push_token(text, text) from public, anon;
revoke all on function public.unregister_expo_push_token(text) from public, anon;
grant execute on function public.register_expo_push_token(text, text) to authenticated;
grant execute on function public.unregister_expo_push_token(text) to authenticated;
