-- حوّلي: إنشاء المشرف الأول (مرة واحدة فقط)
--
-- الخطوات:
--   1) عدّل القيم الثلاث أدناه (اسم الدخول والاسم الكامل)، ثم نفّذ هذا الملف في SQL Editor.
--   2) في لوحة Supabase: Authentication → Users → Add user → Create new user
--        Email:    {اسم الدخول}@staff.hawwili.app   (مثال: admin@staff.hawwili.app)
--        Password: كلمة مرور قوية
--        ✔ Auto Confirm User
--   3) عند إنشاء المستخدم، يُنشئ trigger ‏handle_new_user صف المشرف في staff تلقائياً،
--      ويحذف الاسم من القائمة المؤقتة.
--   4) تحقق:  select * from public.staff;
--
-- ⚠️ حساب @staff.hawwili.app غير موجود في هذه القائمة لا يحصل على صف في staff، فلا يملك أي صلاحية.
-- بعد ذلك، المشرف ينشئ باقي الأعضاء من موقع اللجنة (Edge Function staff-create-member).

insert into private.staff_signup_allowlist (email, username, full_name, role)
values (
  'admin@staff.hawwili.app',   -- البريد الداخلي = {اسم الدخول}@staff.hawwili.app
  'admin',                     -- اسم الدخول: a-z 0-9 _ من 3 إلى 20
  'الاسم الكامل للمشرف',
  'supervisor'
);
