# حوّلي: قاعدة البيانات (Supabase)

> اقرأ `00-overview.md` أولاً.
> هذا الملف يُنفَّذ **مرة واحدة** على مشروع Supabase واحد يشترك فيه الموقعان. اكتب كل شيء كملفات migrations في مجلد `supabase/migrations/` حتى يمكن إعادة تنفيذها.
>
> ✅ **تم التنفيذ** في مجلد `supabase/`. اقرأ `supabase/README.md` قبل بناء أي موقع، ففيه خطوات الإطلاق، وقرارات التنفيذ، وعقد الواجهة (رموز الأخطاء، ومسارات التخزين، والقنوات، وروابط الإشعارات).

## 0. إعدادات المشروع

- **Auth**: فعّل Email/Password، و**أوقف** "Confirm email" (لأن البريد داخلي ومصنوع، انظر A2).
- البريد الداخلي:
  - للمستخدم: `{username}@users.hawwili.app`
  - لعضو اللجنة: `{username}@staff.hawwili.app`
- اسم المستخدم: أحرف إنجليزية صغيرة وأرقام و`_` فقط، من 3 إلى 20 حرفاً، وفريد.
- فعّل **Realtime** على الجداول: `offers`، `trades`، `messages`، `verification_requests`، `reports`.
- فعّل الإضافات: `pg_cron` و`pg_net`.
- **Supabase Vault**: احفظ فيه رابط Edge Function `send-push` (`send_push_url`) وسراً عشوائياً مخصصاً (`push_webhook_secret`، ونفس القيمة في Edge Function كـ `PUSH_WEBHOOK_SECRET`). الدوال تقرؤهما من Vault عند استدعاء `send-push` عبر `pg_net`. **لا يُكتب أي مفتاح داخل ملفات الـ migrations، ولا يوضع مفتاح service_role في قاعدة البيانات.**

## 1. الأنواع (Enums)

```
user_status:      unverified | pending | verified | rejected | banned
currency:         RUB | UM        -- UM = الأوقية القديمة (A1)
offer_status:     open | locked | completed | cancelled
trade_status:     active | completed | rejected | cancelled | expired
message_type:     text | image | voice | system   -- system = رسالة نظام (A19)
verif_status:     pending | approved | rejected
report_status:    open | resolved_banned | resolved_no_action
staff_role:       supervisor | member
staff_action:     verify | reject_verification | ban | unban |
                  open_report_chat | resolve_report | reset_password |
                  create_member | deactivate_member | activate_member |
                  delete_member | reset_member_password
```

## 2. الجداول

### `profiles`: المستخدمون العاديون (عام، يراه الجميع)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | = auth.users.id |
| username | text unique | |
| full_name | text | الاسم الحقيقي كما في الجواز |
| status | user_status | الافتراضي `unverified` |
| rating_avg | numeric(2,1) | الافتراضي 0، ويُحدَّث بـ trigger |
| rating_count | int | الافتراضي 0 |
| completed_trades | int | الافتراضي 0 |
| language | text | `ar` / `en` / `fr`، الافتراضي `ar` |
| notify_new_offers | bool | الافتراضي true (A11) |
| must_change_password | bool | الافتراضي false، ويصبح true بعد إعادة التعيين (A18) |
| created_at | timestamptz | |

> ⚠️ **لا يوجد رقم واتساب في هذا الجدول.** الرقم موجود في `verification_requests` فقط، ولا تراه إلا اللجنة.

**إنشاء الصف تلقائياً**: trigger `handle_new_user` على `auth.users` (AFTER INSERT، `SECURITY DEFINER`):
- إذا كان البريد ينتهي بـ `@users.hawwili.app`: ينشئ صف `profiles` من `raw_user_meta_data` (`username`، `full_name`، `language`).
- يتحقق من صيغة اسم المستخدم (القسم 0) ومن أن `full_name` غير فارغ، وإلا يرفض التسجيل.
- حسابات `@staff.hawwili.app` **لا تمر بهذا**، فصفها في `staff` تنشئه Edge Function `staff-create-member`.

### `verification_requests`: طلبات التوثيق (خاص)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| user_id | uuid → profiles | |
| whatsapp | text | بصيغة دولية مثل +79xxxxxxxxx أو +222xxxxxxxx |
| passport_paths | text[] | مسارات الصور في bucket `passports` |
| passport_number | text null | **يكتبه عضو اللجنة** من الصورة عند التوثيق |
| status | verif_status | الافتراضي `pending` |
| reviewed_by | uuid null → staff | |
| reviewed_at | timestamptz null | |
| reject_reason | text null | |
| created_at | timestamptz | |

- المستخدم يستطيع إنشاء طلب جديد فقط إذا كانت حالته `unverified` أو `rejected`.
- عند الإنشاء: `profiles.status = pending`.
- **لا UPDATE ولا DELETE من الواجهة.** التغيير فقط عبر الدوال (RPC) في القسم 4.

### `staff`: أعضاء اللجنة
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | = auth.users.id |
| username | text unique | |
| full_name | text | |
| role | staff_role | |
| linked_profile_id | uuid null → profiles | حسابه كمستخدم عادي (A15)، ويُستخدم لمنع تضارب المصالح |
| is_active | bool | الافتراضي true |
| must_change_password | bool | الافتراضي false (A18) |
| deleted_at | timestamptz null | حذف ناعم (A14) |
| created_by | uuid null → staff | |
| created_at | timestamptz | |

- **المشرف الأول** يُنشأ يدوياً بسكربت seed (`supabase/seed_supervisor.sql`) أو بأمر CLI. اكتب تعليمات واضحة لذلك.

### `offers`: العروض
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| owner_id | uuid → profiles | |
| have_currency | currency | العملة التي يملكها صاحب العرض |
| want_currency | currency | العكس دائماً (CHECK: مختلفتان) |
| rate | numeric(12,4) | **أوقية قديمة (UM) مقابل 1 روبل** دائماً، مهما كان الاتجاه (A1) |
| total_amount | numeric(14,2) | بعملة `have_currency` |
| remaining_amount | numeric(14,2) | يبدأ = total_amount |
| allow_partial | bool | false = "دفعة واحدة فقط"، true = "يقبل التقسيم" |
| status | offer_status | الافتراضي `open` |
| locked_by_trade | uuid null → trades | |
| note | text null | ملاحظة اختيارية، حد أقصى 200 حرف |
| created_at / updated_at | timestamptz | |

- CHECK: `rate > 0`، `total_amount > 0`، `0 <= remaining_amount <= total_amount`.
- لا يوجد حد أدنى للطلب.
- ⚠️ **مفتاح دائري**: `offers.locked_by_trade` يشير إلى `trades`، و`trades.offer_id` يشير إلى `offers`. لذلك أنشئ `offers` أولاً **بدون** FK على `locked_by_trade`، ثم `trades`، ثم أضف المفتاح بأمر `ALTER TABLE offers ADD CONSTRAINT ... REFERENCES trades(id)`.

### `trades`: الصفقات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| offer_id | uuid → offers | |
| owner_id | uuid → profiles | صاحب العرض |
| taker_id | uuid → profiles | من ضغط على العرض |
| amount | numeric(14,2) | بعملة `have_currency` للعرض |
| rate | numeric(12,4) | نسخة من سعر العرض لحظة البدء |
| counter_amount | numeric(14,2) | المبلغ المقابل محسوباً بالعملة الأخرى |
| status | trade_status | الافتراضي `active` |
| owner_confirmed_at | timestamptz null | |
| taker_confirmed_at | timestamptz null | |
| started_at | timestamptz | |
| expires_at | timestamptz | = started_at + 30 دقيقة |
| closed_at | timestamptz null | |
| closed_by | uuid null | من رفض أو ألغى |

حساب `counter_amount`:
- إذا كان `have_currency = RUB`: counter (UM) = amount × rate
- إذا كان `have_currency = UM`: counter (RUB) = amount ÷ rate
- كل مبالغ الأوقية في القاعدة **بالأوقية القديمة**. التحويل إلى الجديدة (÷ 10) للعرض فقط في الواجهة.
- التقريب إلى منزلتين عشريتين.

### `messages`: الرسائل
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| trade_id | uuid → trades | كل صفقة = محادثة (A8) |
| sender_id | uuid null → profiles | فارغ فقط لرسائل النظام |
| type | message_type | |
| system_event | text null | لرسائل النظام فقط: `trade_started` / `owner_confirmed` / `taker_confirmed` / `trade_completed` / `trade_rejected` / `trade_cancelled` / `trade_expired` |
| body | text null | للنص |
| media_path | text null | للصورة أو الصوت في bucket `chat-media` |
| duration_sec | int null | للصوت |
| reply_to_id | uuid null → messages | الرد على رسالة |
| read_at | timestamptz null | ✓✓ |
| created_at | timestamptz | |

- **لا DELETE إطلاقاً. ولا UPDATE إلا لعمود `read_at`**، عبر RPC `mark_messages_read`.
- ✓ = أُرسلت (موجودة في القاعدة)، ✓✓ = قُرئت (`read_at` غير فارغ).
- **رسائل النظام (A19)**: CHECK ‏`(type = 'system') = (sender_id IS NULL AND system_event IS NOT NULL)`. تُدرَج **فقط** من داخل دوال RPC ومهمة pg_cron، وسياسة INSERT للمستخدم ترفض `type = 'system'`. لا تُحسب في عدد غير المقروءة، ولا يُرسل لها إشعار "رسالة جديدة".

### `ratings`: التقييمات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| trade_id | uuid → trades | |
| rater_id | uuid | |
| rated_id | uuid | |
| stars | int | CHECK بين 1 و5 |
| created_at | timestamptz | |

- UNIQUE (trade_id, rater_id): تقييم واحد لكل طرف في كل صفقة.
- مسموح فقط إذا كانت الصفقة `completed` وكان المقيِّم طرفاً فيها.
- trigger يُحدِّث `profiles.rating_avg` و`rating_count`.

### `reports`: البلاغات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| trade_id | uuid → trades | |
| reporter_id | uuid → profiles | |
| reported_id | uuid → profiles | الطرف الآخر تلقائياً |
| description | text | |
| status | report_status | الافتراضي `open` |
| handled_by | uuid null → staff | |
| handled_at | timestamptz null | |
| resolution_note | text null | |
| created_at | timestamptz | |

- البلاغ مسموح لأي طرف في الصفقة، في أي حالة كانت الصفقة (حتى بعد انتهائها، انظر A7).

### `banned_identities`: الهويات المحظورة
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| user_id | uuid → profiles | |
| whatsapp | text | |
| passport_number | text null | |
| reason | text | إلزامي |
| report_id | uuid null → reports | |
| banned_by | uuid → staff | |
| created_at | timestamptz | |
| lifted_at | timestamptz null | عند رفع الحظر |
| lifted_by | uuid null → staff | |
| lift_reason | text null | |

- الحظر "نشط" عندما يكون `lifted_at IS NULL`.

### `staff_logs`: سجل اللجنة (للإضافة فقط)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | bigserial PK | |
| staff_id | uuid → staff | |
| action | staff_action | |
| target_user_id | uuid null | |
| target_id | uuid null | id الطلب أو البلاغ أو الصفقة أو العضو |
| note | text null | |
| created_at | timestamptz | |

- **INSERT فقط من داخل دوال RPC.** لا UPDATE ولا DELETE لأي أحد.

### `push_subscriptions`: اشتراكات الإشعارات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| user_id | uuid → profiles | |
| endpoint | text unique | |
| p256dh | text | |
| auth | text | |
| user_agent | text null | |
| created_at | timestamptz | |

## 3. التخزين (Storage)

| Bucket | خاص؟ | القواعد |
|---|---|---|
| `passports` | خاص | المستخدم يرفع **فقط** في مجلده `{user_id}/...`. **لا SELECT للمستخدم بعد الرفع. لا UPDATE ولا DELETE لأي أحد.** القراءة لأعضاء اللجنة النشطين فقط (عبر signed URL). الحد الأقصى 10MB للصورة، صور فقط. |
| `chat-media` | خاص | الرفع لطرفي الصفقة في مجلد `{trade_id}/...`. القراءة لطرفي الصفقة، **وللجنة فقط إذا كان هناك بلاغ على هذه الصفقة**. **لا UPDATE ولا DELETE.** الصور حتى 10MB، والصوت حتى 5MB. |

## 4. الدوال (RPC): كل منطق العمل هنا

> كل الدوال `SECURITY DEFINER` مع `set search_path = public`، وتتحقق من `auth.uid()` بنفسها. أي خطأ يرجع رمزاً واضحاً (مثل `OFFER_NOT_OPEN`) حتى تترجمه الواجهة.

### دوال مساعدة
- `can_trade(uid)` → true إذا كان `status = verified`. **(هنا يُضاف شرط الاشتراك لاحقاً.)**
- `is_active_staff(uid)` → عضو نشط وغير محذوف.
- `is_supervisor(uid)`
- `staff_conflicts_with_user(staff_uid, user_uid)` → true إذا كان `staff.linked_profile_id = user_uid`.
- `staff_conflicts_with_trade(staff_uid, trade_id)` → true إذا كان `linked_profile_id` هو owner أو taker في الصفقة.

### للمستخدمين
| الدالة | ماذا تفعل |
|---|---|
| `is_username_available(username)` | **متاحة لـ `anon`** (قبل الدخول). ترجع `true`/`false` فقط، ولا تكشف أي بيانات أخرى. |
| `update_my_settings(language, notify_new_offers)` | تعدّل هذين العمودين فقط في صف المستخدم الحالي. |
| `clear_must_change_password()` | تُستدعى بعد أن يغيّر المستخدم (أو عضو اللجنة) كلمة مروره بنجاح. تجعل `must_change_password = false` في صفه. |
| `submit_verification(whatsapp, passport_paths[])` | تتحقق أن الحالة `unverified` أو `rejected`. تتحقق أن الرقم **ليس محظوراً** (إذا كان محظوراً ترفض بـ `IDENTITY_BANNED`). تنشئ الطلب وتجعل `status = pending`. |
| `create_offer(have_currency, rate, total_amount, allow_partial, note)` | تتطلب `can_trade`. تنشئ العرض `open`. **بعدها يُرسل إشعار للجميع** (القسم 6). |
| `update_offer(offer_id, rate, total_amount, allow_partial, note)` | للمالك فقط، وفقط إذا كان العرض `open`. |
| `cancel_offer(offer_id)` | للمالك فقط، وفقط إذا كان `open`. يصبح `cancelled`. |
| `start_trade(offer_id, amount)` | **عملية ذرّية** (`SELECT ... FOR UPDATE`): تتطلب `can_trade`، والعرض `open`، والطالب ليس صاحب العرض. إذا كان `allow_partial = false` يجب أن يكون `amount = remaining_amount`. وإذا كان true: `0 < amount <= remaining_amount`. تنشئ الصفقة (`expires_at = now() + 30 min`) وتقفل العرض (`status = locked`، `locked_by_trade`). ترجع trade_id. **ترسل إشعاراً لصاحب العرض.** |
| `confirm_trade(trade_id)` | طرف في صفقة `active` وغير منتهية. تسجل وقت تأكيده. **إذا أكّد الطرفان**: الصفقة `completed`، و`remaining_amount -= amount`، وإذا بقي مبلغ > 0 يعود العرض `open` وإلا يصبح `completed`، و`completed_trades + 1` للطرفين. ترسل إشعاراً للطرف الآخر. |
| `reject_trade(trade_id)` | لصاحب العرض فقط، والصفقة `active`. الصفقة `rejected`، والعرض يعود `open`. ترسل إشعاراً. |
| `cancel_trade(trade_id)` | للطرف الآخر (taker)، والصفقة `active`. الصفقة `cancelled`، والعرض يعود `open`. ترسل إشعاراً. |
| `rate_trade(trade_id, stars)` | انظر جدول `ratings`. |
| `report_trade(trade_id, description)` | طرف في الصفقة. تنشئ البلاغ. |
| `mark_messages_read(trade_id)` | تجعل `read_at = now()` لرسائل الطرف الآخر غير المقروءة. |

> ملاحظة: لا يمكن تأكيد صفقة أو رفضها أو إلغاؤها بعد أن تصبح `expired` أو `completed`.
>
> **المهلة**: `confirm_trade` و`reject_trade` و`cancel_trade` تفحص `now() < expires_at` **بنفسها**، وإلا ترجع `TRADE_EXPIRED`، حتى لو لم تعمل مهمة pg_cron بعد (فهي تعمل كل دقيقة فقط).
>
> **رسائل النظام (A19)**: كل من `start_trade` (`trade_started`)، و`confirm_trade` (`owner_confirmed` أو `taker_confirmed`، ثم `trade_completed` عند اكتمالها)، و`reject_trade` (`trade_rejected`)، و`cancel_trade` (`trade_cancelled`)، ومهمة pg_cron (`trade_expired`) تُدرج رسالة النظام المناسبة في محادثة الصفقة.

### للجنة
| الدالة | ماذا تفعل | السجل |
|---|---|---|
| `staff_approve_verification(request_id, passport_number)` | عضو نشط، و**ليس في تضارب** مع صاحب الطلب. تتحقق أن رقم الجواز والواتساب **غير محظورين** (وإلا `IDENTITY_BANNED`). الطلب `approved`، والمستخدم `verified`. ترسل إشعاراً للمستخدم. | `verify` |
| `staff_reject_verification(request_id, reason)` | نفس الشروط. الطلب `rejected`، والمستخدم `rejected`. ترسل إشعاراً. | `reject_verification` |
| `staff_open_report_chat(report_id)` | تُستدعى عند فتح محادثة بلاغ، **لكل فتح**. بدون تضارب. | `open_report_chat` |
| `staff_ban_user(user_id, reason, report_id?)` | عضو نشط **وحده**، بدون تضارب. المستخدم `banned`. تضيف `banned_identities` (الواتساب + رقم الجواز من آخر طلب موافَق عليه). **تلغي كل عروضه المفتوحة.** إذا كان مرتبطاً ببلاغ يصبح البلاغ `resolved_banned`. | `ban` |
| `staff_unban_user(user_id, lift_reason)` | عضو نشط، بدون تضارب. `lifted_at/by/reason`، والمستخدم يعود `verified`. | `unban` |
| `staff_resolve_report(report_id, note)` | بلاغ بدون حظر: `resolved_no_action`. | `resolve_report` |

### للمشرف (عبر Edge Functions لأنها تحتاج Auth Admin)
انظر القسم 5.

### Trigger مهم
- عند تغيير `profiles.status` إلى `banned`: تُلغى عروضه `open`. والصفقات `active` تبقى، حتى يستطيع الطرف الآخر الإبلاغ أو الكلام، لكن المحظور لا يستطيع إرسال رسائل.

## 5. Edge Functions

| الدالة | من يستدعيها | ماذا تفعل |
|---|---|---|
| `staff-create-member` | المشرف | تنشئ auth user (`username@staff.hawwili.app` + كلمة المرور) وتنشئ صفاً في `staff` مع `role = member` و`linked_profile_id` اختياري. السجل: `create_member`. |
| `staff-set-member-active` | المشرف | تعطيل أو تفعيل عضو (`is_active`)، ويُمنع العضو المعطَّل من الدخول (ban في auth)، ويُرفع المنع عند التفعيل. السجل: `deactivate_member` أو `activate_member`. لا يستطيع المشرف تعطيل نفسه. |
| `staff-delete-member` | المشرف | حذف ناعم: `deleted_at = now()`، `is_active = false`، ومنع الدخول. **لا يُمسح أي سجل.** السجل: `delete_member`. لا يستطيع المشرف حذف نفسه. |
| `staff-reset-user-password` | أي عضو نشط (بدون تضارب) | يضع كلمة مرور مؤقتة لمستخدم (A3)، ويجعل `profiles.must_change_password = true` (A18). السجل: `reset_password`. |
| `staff-reset-member-password` | المشرف | يضع كلمة مرور مؤقتة لعضو لجنة **آخر** (لا لنفسه)، ويجعل `staff.must_change_password = true` (A18). السجل: `reset_member_password`. |
| `send-push` | من الدوال والـ triggers فقط (عبر `pg_net` أو Database Webhook) | ترسل Web Push (مكتبة `web-push` مع VAPID). تحذف الاشتراكات التي ترجع 404/410. |

- كل Edge Function تتحقق من JWT المستدعي ومن دوره في `staff` قبل أي عمل.
- الأسرار (`SUPABASE_SERVICE_ROLE_KEY`، `VAPID_PUBLIC_KEY`، `VAPID_PRIVATE_KEY`، `VAPID_SUBJECT`، `PUSH_WEBHOOK_SECRET`) في Supabase Secrets فقط.

## 6. الإشعارات: متى تُرسل؟

| الحدث | لمن | النص (بلغة المستلم من `profiles.language`) |
|---|---|---|
| رسالة جديدة (ليست رسالة نظام) | الطرف الآخر في الصفقة | "{الاسم}: {النص}" أو "📷 صورة" أو "🎤 رسالة صوتية" |
| عرض جديد | **كل المستخدمين الموثَّقين** ما عدا صاحب العرض، ومن جعل `notify_new_offers = true` | "عرض جديد: {المبلغ} {العملة} بسعر {السعر}" |
| بدأ أحدهم صفقة على عرضي | صاحب العرض | "{الاسم} بدأ صفقة على عرضك" |
| تأكيد / رفض / إلغاء / اكتمال / انتهاء صفقة | الطرف الآخر (أو الطرفان عند الانتهاء) | نص مناسب |
| قبول أو رفض التوثيق | المستخدم | "تم توثيق حسابك ✔" / "طلب التوثيق مرفوض: {السبب}" |

- الضغط على الإشعار يفتح الصفحة المناسبة (المحادثة، أو العرض، أو الملف الشخصي)، فأرسل `url` داخل الإشعار.
- **عرض جديد** يُرسل لكثير من الناس، فأرسله على دفعات، ولا تنتظر حتى ينتهي الإرسال قبل الرد على المستخدم.

## 7. المهمة الدورية (pg_cron)

- **كل دقيقة**: كل صفقة `active` تجاوزت `expires_at`:
  - تصبح `expired`، و`closed_at = now()`.
  - العرض يعود `open` (إذا كان ما زال `locked` بهذه الصفقة).
  - تُدرج رسالة النظام `trade_expired` في المحادثة.
  - ترسل إشعاراً للطرفين.
  - المحادثة والبلاغ يبقيان متاحين.

## 8. RLS: سياسات الوصول

> فعّل RLS على **كل** الجداول. القاعدة العامة: القراءة بالسياسات، والكتابة عبر RPC فقط.

| الجدول | المستخدم العادي | عضو اللجنة |
|---|---|---|
| `profiles` | يقرأ الجميع. يعدّل **فقط** `language` و`notify_new_offers` في صفه (عبر RPC `update_my_settings`). | يقرأ الجميع. |
| `verification_requests` | يقرأ طلباته فقط، **لكن بدون عمود `whatsapp` و`passport_number`** (استخدم view `my_verification_status` يرجع الحالة وسبب الرفض فقط). | يقرأ الكل، **ما عدا طلبات المستخدم المرتبط به** (`linked_profile_id`). |
| `staff` | لا شيء. | الأعضاء يقرؤون الأسماء. المشرف يقرأ كل شيء. |
| `offers` | يقرأ الكل (`open` و`locked`)، وعروضه بكل حالاتها. | يقرأ الكل. |
| `trades` | يقرأ فقط الصفقات التي هو طرف فيها. | يقرأ بيانات الصفقات (المبلغ، الحالة، الأوقات) **بدون تضارب**. أما **المحادثة** فلا تُقرأ إلا عند وجود بلاغ (انظر `messages`). |
| `messages` | طرفا الصفقة فقط. INSERT مسموح لطرفي الصفقة ما دام المرسل **غير محظور**، و`sender_id = auth.uid()`، و`type <> 'system'`. | **فقط** رسائل صفقة عليها بلاغ، وبدون تضارب. **قراءة فقط.** |
| `ratings` | يقرأ الكل. | يقرأ الكل. |
| `reports` | يقرأ بلاغاته فقط. | يقرأ الكل **ما عدا** البلاغات التي هو طرف فيها (تضارب). |
| `banned_identities` | لا شيء. | يقرأ الكل. |
| `staff_logs` | لا شيء. | **العضو يرى سجلاته فقط. المشرف يرى الكل.** |
| `push_subscriptions` | يضيف ويحذف اشتراكاته فقط. | لا شيء. |

## 9. Realtime

- `offers`: الرئيسية تتحدث مباشرة (عرض جديد، قُفل، عاد مفتوحاً).
- `messages`: رسائل المحادثة.
- `trades`: حالة الصفقة (أكّد الطرف الآخر، انتهت...).
- **"يكتب الآن..."**: عبر **Broadcast** على قناة `trade:{trade_id}` (لا يُخزَّن في القاعدة).
- **"متصل الآن"** (اختياري): عبر Presence على نفس القناة.
- اللجنة: `verification_requests` و`reports` لتحديث العدّادات.

## 10. الاختبار: يجب أن تنجح كل هذه

- [ ] مستخدم غير موثَّق لا يستطيع `create_offer` أو `start_trade`.
- [ ] شخصان يضغطان على نفس العرض في نفس اللحظة، فينجح واحد فقط.
- [ ] عرض "دفعة واحدة فقط" يرفض مبلغاً أقل من الباقي.
- [ ] صفقة جزئية تكتمل، فيعود العرض `open` بالمبلغ الباقي الصحيح.
- [ ] صفقة لم يؤكدها الطرفان، فتنتهي بعد 30 دقيقة ويعود العرض مفتوحاً.
- [ ] لا أحد يستطيع حذف أو تعديل رسالة (جرّب بـ API مباشرة).
- [ ] لا أحد يستطيع حذف صورة جواز أو صورة محادثة (جرّب بـ API مباشرة).
- [ ] مستخدم عادي لا يرى رقم واتساب أي أحد (ولا رقمه هو عبر API).
- [ ] عضو اللجنة لا يرى رسائل صفقة ليس عليها بلاغ.
- [ ] عضو اللجنة لا يرى بلاغاً هو طرف فيه، ولا طلب توثيق حسابه المرتبط.
- [ ] رقم واتساب محظور لا يستطيع إرسال طلب توثيق جديد.
- [ ] رقم جواز محظور يمنع الموافقة على التوثيق.
- [ ] العضو العادي لا يرى سجلات غيره، والمشرف يرى الكل.
- [ ] كل عمليات اللجنة تظهر في `staff_logs`.
- [ ] مستخدم لا يستطيع إدراج رسالة `system` أو رسالة بدون `sender_id` (جرّب بـ API مباشرة).
- [ ] كل حدث في الصفقة يُنشئ رسالة النظام المناسبة.
- [ ] تأكيد صفقة بعد `expires_at` يفشل بـ `TRADE_EXPIRED` حتى قبل تشغيل pg_cron.
- [ ] `is_username_available` تعمل بدون دخول ولا تكشف أي بيانات أخرى.
- [ ] التسجيل ينشئ صف `profiles` تلقائياً، واسم مستخدم بصيغة خاطئة يُرفض.
- [ ] بعد إعادة تعيين كلمة المرور يصبح `must_change_password = true`.
