-- حوّلي: التخزين (Storage)
-- راجع 01-database-supabase.md §3
-- لا توجد سياسات UPDATE أو DELETE، فلا أحد يحذف أو يستبدل أي ملف عبر الـ API.
-- الواجهة ترفع دائماً بـ upsert: false.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('passports', 'passports', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('chat-media', 'chat-media', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
         'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────────────────────────────
-- passports: المستخدم يرفع في مجلده فقط، ولا يقرأ بعد الرفع.
-- القراءة لأعضاء اللجنة النشطين (signed URL)، ما عدا الحساب المرتبط.
-- ─────────────────────────────────────────────
create policy passports_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'passports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.status in ('unverified', 'rejected')
    )
  );

create policy passports_select_staff on storage.objects
  for select to authenticated
  using (
    bucket_id = 'passports'
    and private.is_active_staff((select auth.uid()))
    and not private.staff_conflicts_with_user(
      (select auth.uid()),
      private.try_uuid((storage.foldername(name))[1])
    )
  );

-- ─────────────────────────────────────────────
-- chat-media: المسار {trade_id}/{uuid}.{ext}
-- الرفع والقراءة لطرفي الصفقة. اللجنة تقرأ فقط مع بلاغ وبعد تسجيل الفتح.
-- ─────────────────────────────────────────────
create policy chat_media_insert_party on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and private.is_trade_party(private.try_uuid((storage.foldername(name))[1]), (select auth.uid()))
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.status <> 'banned'
    )
  );

create policy chat_media_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-media'
    and (
      private.is_trade_party(private.try_uuid((storage.foldername(name))[1]), (select auth.uid()))
      or private.staff_can_read_trade_chat((select auth.uid()), private.try_uuid((storage.foldername(name))[1]))
    )
  );
