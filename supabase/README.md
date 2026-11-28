# حوّلي: قاعدة البيانات (Supabase)

هذا المجلد هو تنفيذ [01-database-supabase.md](../docs/01-database-supabase.md). يُنفَّذ **مرة واحدة** على مشروع Supabase واحد يشترك فيه الموقعان، ومكانه النهائي مستودع موقع اللجنة (03 §0).

```
supabase/
├── config.toml                 إعدادات CLI (بدون تأكيد بريد، verify_jwt=false للدوال)
├── migrations/                 10 ملفات SQL بالترتيب
├── functions/                  6 Edge Functions + _shared
├── seed_supervisor.sql         المشرف الأول
└── tests/                      اختبارات SQL محلية (PGlite)
```

## 1. خطوات الإطلاق

1. **أنشئ مشروع Supabase**، ثم ثبّت [Supabase CLI](https://supabase.com/docs/guides/cli) واربطه:
   ```bash
   supabase login
   supabase link --project-ref <PROJECT_REF>
   ```
2. **Auth** (لوحة Supabase ← Authentication ← Providers ← Email): فعّل Email، و**أوقف** "Confirm email".
3. **الإضافات**: Database ← Extensions ← فعّل `pg_cron` و`pg_net` (الـ migration يحاول تفعيلهما أيضاً).
4. **نفّذ الـ migrations**:
   ```bash
   supabase db push
   ```
5. **سر الإشعارات**: سر عشوائي واحد يُوضع في مكانين (قاعدة البيانات و send-push). لا تكتبه في أي ملف:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # انسخ الناتج
   supabase secrets set PUSH_WEBHOOK_SECRET=<السر>
   ```
   ثم في SQL Editor:
   ```sql
   select vault.create_secret('https://<PROJECT_REF>.supabase.co/functions/v1/send-push', 'send_push_url');
   select vault.create_secret('<السر نفسه>', 'push_webhook_secret');
   ```
   > لا نضع مفتاح service_role في قاعدة البيانات، لأن صيغته تختلف بين المشاريع (JWT أو `sb_secret_…`)، ولأن السر المخصص أقل خطراً إذا تسرّب.
6. **مفاتيح VAPID** للإشعارات:
   ```bash
   npx web-push generate-vapid-keys
   supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<بريد المسؤول>
   ```
   المفتاح العام نفسه يوضع في موقع المستخدمين كـ `VITE_VAPID_PUBLIC_KEY`.
   اختياري: `supabase secrets set ALLOWED_ORIGIN=https://<رابط موقع اللجنة>` لتقييد CORS.
7. **انشر الدوال**:
   ```bash
   supabase functions deploy
   ```
8. **المشرف الأول**: اتبع التعليمات داخل [seed_supervisor.sql](seed_supervisor.sql).

> `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` متاحان تلقائياً داخل الدوال. القيمة في Vault (`push_webhook_secret`) يجب أن تساوي `PUSH_WEBHOOK_SECRET`، لأن `send-push` يقارن بينهما.
>
> **إذا نُفّذت الـ migrations من SQL Editor** (بدون CLI)، فنفّذ أي ملف جديد في `migrations/` بنفس الطريقة، بالترتيب، ولا تعد تنفيذ القديمة.

## 2. قرارات التنفيذ (إضافات على المواصفات)

| الموضوع | ما تم |
|---|---|
| قراءة اللجنة للمحادثة | أقوى من المواصفات: السياسة تسمح بقراءة رسائل وصور صفقة عليها بلاغ **فقط إذا سجّل العضو فتحها** (`staff_open_report_chat`) خلال آخر ساعتين. لا يمكن قراءة محادثة بدون أثر في السجل (A17). |
| منع الحذف | trigger على كل الجداول المهمة يرفض DELETE، **حتى بمفتاح service_role**. الرسائل لا يتغير فيها إلا `read_at` مرة واحدة. |
| التسجيل | trigger `handle_new_user` يقبل فقط `@users.hawwili.app` (ينشئ profile) و`@staff.hawwili.app`. أي بريد آخر يُرفض. صلاحية اللجنة تأتي **فقط** من صف في `staff` (تنشئه Edge Function، أو القائمة المؤقتة للمشرف الأول)، فحساب `@staff` بدون صف لا يملك شيئاً. (Supabase Auth يضيف app_metadata بعد الإدراج، فلا يمكن الاعتماد عليه في trigger.) |
| اشتراك الإشعارات | عبر RPC `register_push_subscription` (إذا انتقل الجهاز لحساب آخر يُنقل الاشتراك). الحذف مباشر أو عبر `unregister_push_subscription`. |
| أسماء اللجنة | الأعضاء يقرؤون الأسماء من view `staff_directory`. جدول `staff` كاملاً للمشرف فقط (وكل عضو يقرأ صفه). |
| رفع الحظر | يعود `verified` إذا كان للمستخدم طلب موافَق عليه، وإلا `unverified`. |
| عرض المحظور المقفل | إذا انتهت صفقة على عرض صاحبه محظور، يُلغى العرض بدل أن يعود مفتوحاً. |
| `banned_identities.whatsapp` | قد يكون فارغاً إذا حُظر مستخدم لم يرسل طلب توثيق أبداً. |
| بلاغ مكرر | بلاغ مفتوح واحد لكل مُبلِّغ في كل صفقة (`REPORT_ALREADY_OPEN`). |

## 3. عقد الواجهة (للموقعين)

### الدوال (RPC) والأخطاء
كل خطأ يرجع في `error.message` كرمز، وتترجمه الواجهة:

| الرمز | المعنى |
|---|---|
| `NOT_AUTHENTICATED` | لم يسجّل الدخول |
| `PROFILE_NOT_FOUND` / `USER_NOT_FOUND` | الحساب غير موجود |
| `ACCOUNT_BANNED` | الحساب محظور |
| `NOT_ALLOWED_TO_TRADE` | غير موثَّق (`can_trade = false`) |
| `VERIFICATION_NOT_ALLOWED` | لا يمكن إرسال طلب توثيق في هذه الحالة |
| `INVALID_WHATSAPP` / `INVALID_PASSPORT_PHOTOS` | بيانات التوثيق غير صحيحة |
| `IDENTITY_BANNED` | الرقم أو الجواز محظور |
| `INVALID_CURRENCY` / `INVALID_RATE` / `INVALID_AMOUNT` / `NOTE_TOO_LONG` | بيانات العرض |
| `OFFER_NOT_FOUND` / `OFFER_NOT_OPEN` / `NOT_OFFER_OWNER` | العرض |
| `CANNOT_TRADE_OWN_OFFER` / `AMOUNT_MUST_EQUAL_REMAINING` | بدء الصفقة |
| `TRADE_NOT_FOUND` / `NOT_TRADE_PARTY` / `NOT_TRADE_TAKER` / `TRADE_NOT_ACTIVE` / `TRADE_EXPIRED` / `ALREADY_CONFIRMED` | الصفقة |
| `TRADE_NOT_COMPLETED` / `INVALID_STARS` / `ALREADY_RATED` | التقييم |
| `INVALID_DESCRIPTION` / `REPORT_ALREADY_OPEN` | البلاغ |
| `INVALID_REPLY` | الرد على رسالة من محادثة أخرى |
| `INVALID_LANGUAGE` / `INVALID_SUBSCRIPTION` | الإعدادات |
| `INVALID_USERNAME` / `INVALID_FULL_NAME` / `SIGNUP_NOT_ALLOWED` | التسجيل (من trigger) |
| `NOT_STAFF` / `CONFLICT_OF_INTEREST` | اللجنة |
| `REQUEST_NOT_FOUND` / `REQUEST_NOT_PENDING` / `PASSPORT_NUMBER_REQUIRED` / `INVALID_PASSPORT_NUMBER` / `USER_BANNED` | التوثيق (لجنة) |
| `REASON_REQUIRED` / `NOTE_REQUIRED` / `REPORT_NOT_FOUND` / `REPORT_NOT_OPEN` / `REPORT_USER_MISMATCH` / `ALREADY_BANNED` / `NOT_BANNED` | البلاغ والحظر |
| `DELETE_NOT_ALLOWED` / `UPDATE_NOT_ALLOWED` | محاولة حذف أو تعديل ممنوعة |

Edge Functions ترجع `{ "error": "<CODE>" }` مع حالة HTTP، وتضيف: `NOT_SUPERVISOR`، `CANNOT_TARGET_SELF`، `MEMBER_NOT_FOUND`، `USERNAME_TAKEN`، `PASSWORD_TOO_SHORT`، `LINKED_PROFILE_NOT_FOUND`، `PROFILE_ALREADY_LINKED`.

### موقع المستخدمين
- **التسجيل**: `supabase.auth.signUp({ email: \`${username}@users.hawwili.app\`, password, options: { data: { full_name, language } } })`. فحص الاسم قبلها: `rpc('is_username_available', { p_username })`.
- **حالة التوثيق**: `from('my_verification_status')` (لا يحتوي الواتساب).
- **رفع الجواز**: `storage.from('passports').upload(\`${userId}/${uuid}.jpg\`, file, { upsert: false })` ثم `rpc('submit_verification', { p_whatsapp, p_passport_paths })`.
- **الرسائل**: `from('messages').insert({ id, trade_id, sender_id, type, body | media_path + duration_sec, reply_to_id })`. أرسل `id` من الواجهة (`crypto.randomUUID()`) حتى تكون إعادة المحاولة آمنة (التكرار يرجع `duplicate key`، أي أنها وصلت).
- **صور وصوت المحادثة**: `chat-media/{trade_id}/{uuid}.{ext}`. أرسل `contentType` بدون codecs (مثلاً `audio/webm` وليس `audio/webm;codecs=opus`). الحد: 10MB للصور، والواجهة تتأكد أن الصوت ≤ 5MB (دقيقتان).
- **رسائل النظام**: `type = 'system'` و`system_event` أحد: `trade_started`، `owner_confirmed`، `taker_confirmed`، `trade_completed`، `trade_rejected`، `trade_cancelled`، `trade_expired`.
- **"يكتب الآن"**: `supabase.channel(\`trade:${tradeId}\`, { config: { private: true } })`، فلا يدخلها إلا طرفا الصفقة.
- **روابط الإشعارات** (يجب أن يدعمها الـ Router): `/chat/{trade_id}`، و`/?offer={offer_id}`، و`/profile`. الـ payload: `{ title, body, url, tag }`.

### موقع اللجنة
- **صفي**: `from('staff').select('*').eq('id', uid)` (إذا لم يرجع صف أو `is_active = false` أو `deleted_at` موجود: اخرج).
- **فتح محادثة بلاغ**: `rpc('staff_open_report_chat', { p_report_id })` **قبل** قراءة `messages` أو إنشاء signed URLs من `chat-media`. السماح صالح لساعتين، وكل فتح للصفحة يستدعيها من جديد.
- **صور الجواز**: `storage.from('passports').createSignedUrl(path, 600)`.
- **الدوال**: `supabase.functions.invoke('staff-create-member', { body })` وهكذا، مع JWT العضو.

## 4. الاختبارات

```bash
cd supabase/tests
npm install
npm test
```

تشغّل كل الـ migrations على PGlite (Postgres حقيقي في WASM) مع بدائل بسيطة لمخططات Supabase (`auth`، `storage`، `vault`، `net`، `cron`، `realtime`)، ثم **151 اختباراً** تغطي قائمة 01 §10 كاملة. ما لا تغطيه:
- **التزامن الحقيقي** (ضغطتان في نفس اللحظة): PGlite اتصال واحد. الحماية هنا `SELECT ... FOR UPDATE` + فهرس فريد لصفقة نشطة واحدة لكل عرض.
- **Edge Functions والإرسال الفعلي للإشعارات**: تحتاج مشروع Supabase حقيقياً.
