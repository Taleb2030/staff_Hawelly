-- حوّلي: صلاحيات service_role (للـ Edge Functions)
-- مشاريع Supabase الجديدة لا تعطي service_role صلاحيات تلقائية على الجداول الجديدة،
-- فكانت الدوال تفشل بـ "permission denied for table staff".
-- service_role يتجاوز RLS، لكن الـ triggers تبقى: لا حذف ولا تعديل للبيانات المحمية حتى بهذا المفتاح.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- الجداول الجديدة لاحقاً
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
