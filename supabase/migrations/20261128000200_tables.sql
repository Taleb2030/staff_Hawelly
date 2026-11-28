-- حوّلي: الجداول
-- راجع 01-database-supabase.md §2
-- ملاحظة: لا يوجد ON DELETE CASCADE على البيانات المهمة، فلا شيء يُمسح بالخطأ.

-- ─────────────────────────────────────────────
-- profiles: المستخدمون العاديون (عام)
-- ⚠️ لا يوجد رقم واتساب هنا.
-- ─────────────────────────────────────────────
create table public.profiles (
  id                   uuid primary key references auth.users (id),
  username             text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  full_name            text not null check (char_length(btrim(full_name)) between 2 and 100),
  status               public.user_status not null default 'unverified',
  rating_avg           numeric(2,1) not null default 0,
  rating_count         int not null default 0,
  completed_trades     int not null default 0,
  language             text not null default 'ar' check (language in ('ar', 'en', 'fr')),
  notify_new_offers    boolean not null default true,      -- A11
  must_change_password boolean not null default false,     -- A18
  created_at           timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- staff: أعضاء اللجنة
-- ─────────────────────────────────────────────
create table public.staff (
  id                   uuid primary key references auth.users (id),
  username             text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  full_name            text not null check (char_length(btrim(full_name)) between 2 and 100),
  role                 public.staff_role not null,
  linked_profile_id    uuid unique references public.profiles (id),  -- A15
  is_active            boolean not null default true,
  must_change_password boolean not null default false,               -- A18
  deleted_at           timestamptz,                                  -- A14
  created_by           uuid references public.staff (id),
  created_at           timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- verification_requests: طلبات التوثيق (خاص)
-- ─────────────────────────────────────────────
create table public.verification_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id),
  whatsapp        text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  passport_paths  text[] not null check (cardinality(passport_paths) between 1 and 3),
  passport_number text,
  status          public.verif_status not null default 'pending',
  reviewed_by     uuid references public.staff (id),
  reviewed_at     timestamptz,
  reject_reason   text,
  created_at      timestamptz not null default now()
);
create index verification_requests_user_idx     on public.verification_requests (user_id, created_at desc);
create index verification_requests_status_idx   on public.verification_requests (status, created_at);
create index verification_requests_whatsapp_idx on public.verification_requests (whatsapp);
-- طلب واحد قيد المراجعة لكل مستخدم
create unique index verification_requests_one_pending on public.verification_requests (user_id) where status = 'pending';

-- ─────────────────────────────────────────────
-- offers: العروض
-- ⚠️ مفتاح دائري: locked_by_trade → trades يُضاف بعد إنشاء trades (أسفل الملف).
-- ─────────────────────────────────────────────
create table public.offers (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.profiles (id),
  have_currency    public.currency not null,
  want_currency    public.currency not null,
  rate             numeric(12,4) not null check (rate > 0),          -- أوقية قديمة مقابل 1 روبل (A1)
  total_amount     numeric(14,2) not null check (total_amount > 0),  -- بعملة have_currency
  remaining_amount numeric(14,2) not null,
  allow_partial    boolean not null,
  status           public.offer_status not null default 'open',
  locked_by_trade  uuid,
  note             text check (note is null or char_length(note) <= 200),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint offers_currencies_differ check (have_currency <> want_currency),
  constraint offers_remaining_range check (remaining_amount >= 0 and remaining_amount <= total_amount),
  constraint offers_lock_consistent check ((status = 'locked') = (locked_by_trade is not null))
);
create index offers_feed_idx  on public.offers (have_currency, status, rate);
create index offers_owner_idx on public.offers (owner_id, created_at desc);

-- ─────────────────────────────────────────────
-- trades: الصفقات
-- ─────────────────────────────────────────────
create table public.trades (
  id                 uuid primary key default gen_random_uuid(),
  offer_id           uuid not null references public.offers (id),
  owner_id           uuid not null references public.profiles (id),
  taker_id           uuid not null references public.profiles (id),
  amount             numeric(14,2) not null check (amount > 0),          -- بعملة have_currency للعرض
  rate               numeric(12,4) not null check (rate > 0),
  counter_amount     numeric(14,2) not null check (counter_amount > 0),  -- بالعملة الأخرى
  status             public.trade_status not null default 'active',
  owner_confirmed_at timestamptz,
  taker_confirmed_at timestamptz,
  started_at         timestamptz not null default now(),
  expires_at         timestamptz not null,
  closed_at          timestamptz,
  closed_by          uuid references public.profiles (id),
  constraint trades_parties_differ check (owner_id <> taker_id)
);
create index trades_owner_idx on public.trades (owner_id, started_at desc);
create index trades_taker_idx on public.trades (taker_id, started_at desc);
create index trades_active_expiry_idx on public.trades (expires_at) where status = 'active';
-- صفقة نشطة واحدة فقط لكل عرض (حماية إضافية فوق SELECT ... FOR UPDATE)
create unique index trades_one_active_per_offer on public.trades (offer_id) where status = 'active';

alter table public.offers
  add constraint offers_locked_by_trade_fkey foreign key (locked_by_trade) references public.trades (id);

-- ─────────────────────────────────────────────
-- messages: الرسائل (كل صفقة = محادثة، A8)
-- ─────────────────────────────────────────────
create table public.messages (
  id           uuid primary key default gen_random_uuid(),  -- الواجهة ترسل id بنفسها لإعادة المحاولة بأمان
  trade_id     uuid not null references public.trades (id),
  sender_id    uuid references public.profiles (id),        -- فارغ فقط لرسائل النظام
  type         public.message_type not null,
  body         text,
  media_path   text,
  duration_sec int,
  reply_to_id  uuid references public.messages (id),
  system_event text,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint messages_system_shape check (
    (type = 'system') = (sender_id is null)
    and (type = 'system') = (system_event is not null)
  ),
  constraint messages_system_event_values check (
    system_event is null or system_event in (
      'trade_started', 'owner_confirmed', 'taker_confirmed', 'trade_completed',
      'trade_rejected', 'trade_cancelled', 'trade_expired'
    )
  ),
  constraint messages_text_shape check (
    type <> 'text' or (body is not null and char_length(btrim(body)) between 1 and 4000 and media_path is null)
  ),
  constraint messages_media_shape check (
    type not in ('image', 'voice') or (media_path is not null and split_part(media_path, '/', 1) = trade_id::text)
  ),
  constraint messages_voice_duration check (
    type <> 'voice' or (duration_sec is not null and duration_sec between 1 and 120)
  ),
  constraint messages_system_no_content check (
    type <> 'system' or (body is null and media_path is null and reply_to_id is null)
  )
);
create index messages_trade_idx  on public.messages (trade_id, created_at);
create index messages_unread_idx on public.messages (trade_id, sender_id) where read_at is null and sender_id is not null;

-- ─────────────────────────────────────────────
-- ratings: التقييمات (A5)
-- ─────────────────────────────────────────────
create table public.ratings (
  id         uuid primary key default gen_random_uuid(),
  trade_id   uuid not null references public.trades (id),
  rater_id   uuid not null references public.profiles (id),
  rated_id   uuid not null references public.profiles (id),
  stars      int not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  unique (trade_id, rater_id)
);
create index ratings_rated_idx on public.ratings (rated_id);

-- ─────────────────────────────────────────────
-- reports: البلاغات
-- ─────────────────────────────────────────────
create table public.reports (
  id              uuid primary key default gen_random_uuid(),
  trade_id        uuid not null references public.trades (id),
  reporter_id     uuid not null references public.profiles (id),
  reported_id     uuid not null references public.profiles (id),
  description     text not null check (char_length(btrim(description)) between 1 and 2000),
  status          public.report_status not null default 'open',
  handled_by      uuid references public.staff (id),
  handled_at      timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now()
);
create index reports_status_idx   on public.reports (status, created_at);
create index reports_trade_idx    on public.reports (trade_id);
create index reports_reported_idx on public.reports (reported_id);
-- بلاغ مفتوح واحد لكل مُبلِّغ في كل صفقة
create unique index reports_one_open_per_reporter on public.reports (trade_id, reporter_id) where status = 'open';

-- ─────────────────────────────────────────────
-- banned_identities: الهويات المحظورة
-- الحظر نشط عندما lifted_at IS NULL
-- ─────────────────────────────────────────────
create table public.banned_identities (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id),
  whatsapp        text,          -- قد يكون فارغاً إذا لم يرسل المستخدم طلب توثيق أبداً
  passport_number text,
  reason          text not null check (char_length(btrim(reason)) > 0),
  report_id       uuid references public.reports (id),
  banned_by       uuid not null references public.staff (id),
  created_at      timestamptz not null default now(),
  lifted_at       timestamptz,
  lifted_by       uuid references public.staff (id),
  lift_reason     text
);
create unique index banned_identities_one_active_per_user on public.banned_identities (user_id) where lifted_at is null;
create index banned_identities_whatsapp_idx on public.banned_identities (whatsapp) where lifted_at is null;
create index banned_identities_passport_idx on public.banned_identities (passport_number) where lifted_at is null;

-- ─────────────────────────────────────────────
-- staff_logs: سجل اللجنة (للإضافة فقط)
-- ─────────────────────────────────────────────
create table public.staff_logs (
  id             bigserial primary key,
  staff_id       uuid not null references public.staff (id),
  action         public.staff_action not null,
  target_user_id uuid,
  target_id      uuid,
  note           text,
  created_at     timestamptz not null default now()
);
create index staff_logs_staff_idx  on public.staff_logs (staff_id, created_at desc);
create index staff_logs_target_idx on public.staff_logs (target_id, action);

-- ─────────────────────────────────────────────
-- push_subscriptions: اشتراكات الإشعارات
-- ─────────────────────────────────────────────
create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ─────────────────────────────────────────────
-- private.staff_signup_allowlist: للمشرف الأول فقط (انظر seed_supervisor.sql)
-- ─────────────────────────────────────────────
create table private.staff_signup_allowlist (
  email     text primary key,
  username  text not null,
  full_name text not null,
  role      public.staff_role not null default 'supervisor'
);
