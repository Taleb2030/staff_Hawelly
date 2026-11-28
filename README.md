# حوّلي: موقع اللجنة

تنفيذ [03-committee-site.md](docs/03-committee-site.md). React + Vite + TypeScript + Tailwind، بثلاث لغات (العربية افتراضية RTL).

## التشغيل محلياً

```bash
cp .env.example .env.local     # ثم ضع VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY
npm install
npm run dev                    # http://localhost:5173
```

القيم من Supabase → Project Settings → API (المفتاح العام `anon` / `publishable` فقط، **ليس** service_role).

## النشر على Netlify (GitHub → Netlify)

1. ارفع هذا المجلد إلى مستودع GitHub خاص به.
2. في Netlify: Add new site → Import from Git → اختر المستودع. الإعدادات تُقرأ من `netlify.toml` (`npm run build` ← `dist`).
3. Site configuration → Environment variables: أضف `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY`.
4. اختياري: ضع رابط الموقع في Supabase كسر `ALLOWED_ORIGIN` لتقييد CORS للدوال.

`public/_redirects` يجعل كل المسارات تفتح التطبيق، و`<meta name="robots" content="noindex">` + ترويسة `X-Robots-Tag` تمنع ظهوره في محركات البحث.

## البنية

```
src/
├── auth/AuthProvider.tsx   الجلسة + صف staff (خروج فوري إذا لم يكن عضواً نشطاً)
├── lib/                    supabase، api (رموز الأخطاء)، format، types
├── i18n/locales/           ar.json / en.json / fr.json
├── hooks/                  useAsync، useCounters (Realtime)، useNames
├── components/             ui، Layout، ChatView، ImageViewer، dialogs
└── pages/                  التوثيق، البلاغات، المستخدمون، المحظورون، السجل، الأعضاء
```

## ملاحظات

- **المحادثة** تُعرض فقط بعد الضغط على "عرض المحادثة" في صفحة البلاغ، فيُستدعى `staff_open_report_chat` ويُسجَّل الفتح (A17). قاعدة البيانات نفسها ترفض قراءة الرسائل بدون هذا السجل.
- **تضارب المصالح** تفرضه قاعدة البيانات (RLS). الواجهة تكتفي بإخفاء الأزرار وشرح السبب.
- **إدارة الأعضاء** وإعادة كلمات المرور تحتاج Edge Functions منشورة (`supabase functions deploy`).
- كل نص في ملفات الترجمة. لإضافة نص: أضف المفتاح في الملفات الثلاثة.
