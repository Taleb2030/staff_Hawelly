// يرسل Web Push (المتصفح) و Expo Push (تطبيق الهاتف). تستدعيه دوال قاعدة البيانات فقط (private.notify عبر pg_net).
// Body: { event, recipients: uuid[], data }
// - new_offer: المستلمون = كل الموثَّقين ما عدا صاحب العرض، ومن جعل notify_new_offers = true.
// - يرد فوراً (202) ويكمل الإرسال في الخلفية على دفعات.
// - يحذف الاشتراكات التي ترجع 404/410، ورموز التطبيق التي يرجع لها DeviceNotRegistered.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_WEBHOOK_SECRET
// Secret اختياري: EXPO_ACCESS_TOKEN (فقط إذا فُعّل "Enhanced push security" في حساب Expo)

import webpush from 'npm:web-push@3.6.7';
import { HttpError, json, readBody } from '../_shared/http.ts';
import { admin } from '../_shared/admin.ts';
import { buildMessage, isPushEvent, type PushData, type PushEvent } from '../_shared/push-texts.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

const RECIPIENT_PAGE = 500;   // مستخدمون في كل دفعة
const SEND_CONCURRENCY = 50;  // إشعارات متزامنة

type Recipient = { id: string; language: string };
type Subscription = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
type ExpoToken = { id: string; user_id: string; token: string };
type ExpoTicket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH = 100; // الحد الأقصى لكل طلب في Expo

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// السر المشترك مع قاعدة البيانات (Vault: push_webhook_secret)
function requireServiceCaller(req: Request) {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const expected = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';
  if (!expected || !timingSafeEqual(token, expected)) throw new HttpError(401, 'NOT_AUTHORIZED');
}

async function sendToRecipients(event: PushEvent, recipients: Recipient[], data: PushData) {
  if (recipients.length === 0) return;
  // المتصفح والتطبيق معاً؛ فشل أحدهما لا يوقف الآخر
  const results = await Promise.allSettled([sendWeb(event, recipients, data), sendExpo(event, recipients, data)]);
  for (const r of results) if (r.status === 'rejected') console.error('push channel failed', r.reason);
}

/** إشعارات تطبيق الهاتف عبر خدمة Expo (تصل إلى APNs و FCM) */
async function sendExpo(event: PushEvent, recipients: Recipient[], data: PushData) {
  const langById = new Map(recipients.map((r) => [r.id, r.language]));
  const { data: rows, error } = await admin
    .from('expo_push_tokens')
    .select('id, user_id, token')
    .in('user_id', recipients.map((r) => r.id));
  if (error) throw error;
  const tokens = (rows ?? []) as ExpoToken[];
  if (tokens.length === 0) return;

  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;

  for (let i = 0; i < tokens.length; i += EXPO_BATCH) {
    const batch = tokens.slice(i, i + EXPO_BATCH);
    const messages = batch.map((t) => {
      const msg = buildMessage(event, langById.get(t.user_id) ?? 'ar', data);
      return {
        to: t.token,
        title: msg.title,
        body: msg.body,
        data: { url: msg.url, tag: msg.tag, event },
        sound: 'default',
        priority: event === 'new_offer' ? 'normal' : 'high',
        ttl: event === 'new_offer' ? 3600 : 86400,
        channelId: 'default',
        threadId: msg.tag, // iOS: تجميع إشعارات نفس المحادثة
      };
    });
    try {
      const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(messages) });
      if (!res.ok) {
        console.error('expo push http', res.status, (await res.text()).slice(0, 300));
        continue;
      }
      const tickets = ((await res.json()) as { data?: ExpoTicket[] }).data ?? [];
      // الجهاز حذف التطبيق أو ألغى الإشعارات: نحذف رمزه
      const dead = tickets
        .map((ticket, k) => (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered' ? batch[k]?.id : null))
        .filter((id): id is string => !!id);
      if (dead.length) await admin.from('expo_push_tokens').delete().in('id', dead);
      const other = tickets.filter((ticket) => ticket.status === 'error' && ticket.details?.error !== 'DeviceNotRegistered');
      if (other.length) console.error('expo push errors', JSON.stringify(other.slice(0, 5)));
    } catch (e) {
      console.error('expo push failed', (e as Error).message);
    }
  }
}

/** إشعارات المتصفح (Web Push) */
async function sendWeb(event: PushEvent, recipients: Recipient[], data: PushData) {
  const langById = new Map(recipients.map((r) => [r.id, r.language]));

  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', recipients.map((r) => r.id));
  if (error) throw error;

  const list = (subs ?? []) as Subscription[];
  for (let i = 0; i < list.length; i += SEND_CONCURRENCY) {
    await Promise.allSettled(list.slice(i, i + SEND_CONCURRENCY).map(async (s) => {
      const msg = buildMessage(event, langById.get(s.user_id) ?? 'ar', data);
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(msg),
          { TTL: event === 'new_offer' ? 3600 : 86400, urgency: event === 'new_offer' ? 'normal' : 'high' },
        );
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('id', s.id);
        } else {
          console.error('push failed', status, (e as Error).message);
        }
      }
    }));
  }
}

async function profilesByIds(ids: string[]): Promise<Recipient[]> {
  if (ids.length === 0) return [];
  const { data, error } = await admin.from('profiles').select('id, language').in('id', ids);
  if (error) throw error;
  return (data ?? []) as Recipient[];
}

async function deliverNewOffer(data: PushData) {
  const { data: offer, error } = await admin
    .from('offers')
    .select('id, owner_id, have_currency, remaining_amount, rate, status')
    .eq('id', data.offer_id!)
    .maybeSingle();
  if (error) throw error;
  if (!offer || offer.status !== 'open') return;

  const payload: PushData = {
    offer_id: offer.id,
    amount: Number(offer.remaining_amount),
    currency: offer.have_currency,
    rate: Number(offer.rate),
  };

  for (let from = 0; ; from += RECIPIENT_PAGE) {
    const { data: page, error: pageError } = await admin
      .from('profiles')
      .select('id, language')
      .eq('status', 'verified')
      .eq('notify_new_offers', true)
      .neq('id', offer.owner_id)
      .order('id')
      .range(from, from + RECIPIENT_PAGE - 1);
    if (pageError) throw pageError;
    await sendToRecipients('new_offer', (page ?? []) as Recipient[], payload);
    if (!page || page.length < RECIPIENT_PAGE) break;
  }
}

async function deliver(event: PushEvent, recipients: string[], data: PushData) {
  if (event === 'new_offer') return deliverNewOffer(data);
  await sendToRecipients(event, await profilesByIds(recipients), data);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    requireServiceCaller(req);
    const body = await readBody<{ event?: unknown; recipients?: unknown; data?: PushData }>(req);
    if (!isPushEvent(body.event)) throw new HttpError(400, 'INVALID_EVENT');
    const recipients = Array.isArray(body.recipients) ? body.recipients.filter((r): r is string => typeof r === 'string') : [];

    const work = deliver(body.event, recipients, body.data ?? {}).catch((e) => console.error('deliver failed', e));
    if (typeof EdgeRuntime !== 'undefined') {
      EdgeRuntime.waitUntil(work); // لا ننتظر انتهاء الإرسال
      return json({ accepted: true }, 202);
    }
    await work;
    return json({ ok: true });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: 'INTERNAL_ERROR' }, 500);
  }
});
