-- حوّلي: إصلاح إنشاء أعضاء اللجنة
-- المشكلة: Supabase Auth (admin.createUser) يُدرج المستخدم أولاً ثم يضيف app_metadata في UPDATE لاحق،
-- فكان trigger ‏handle_new_user يرى المستخدم بدون hawwili_staff ويرفضه (SIGNUP_NOT_ALLOWED).
--
-- الحل: صلاحية اللجنة تأتي فقط من جدول staff (لا يكتب فيه إلا service_role أو قائمة المشرف الأول).
-- لذلك حساب @staff.hawwili.app بدون صف في staff لا يملك أي صلاحية، وموقع اللجنة يرفضه.
-- - @users.hawwili.app  → صف في profiles (كما كان)
-- - @staff.hawwili.app  → مسموح. إذا كان في staff_signup_allowlist يُنشأ صف المشرف الأول.
--                          غير ذلك: Edge Function ‏staff-create-member تنشئ صف staff بنفسها.
-- - أي بريد آخر          → مرفوض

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
    if v_username !~ '^[a-z0-9_]{3,20}$' then
      raise exception 'INVALID_USERNAME';
    end if;
    -- المشرف الأول (seed_supervisor.sql)
    select * into v_allow from private.staff_signup_allowlist where email = v_email;
    if found then
      insert into public.staff (id, username, full_name, role)
      values (new.id, v_allow.username, v_allow.full_name, v_allow.role);
      delete from private.staff_signup_allowlist where email = v_email;
    end if;
    -- بدون صف في staff لا توجد أي صلاحية
    return new;
  end if;

  raise exception 'SIGNUP_NOT_ALLOWED';
end;
$$;
