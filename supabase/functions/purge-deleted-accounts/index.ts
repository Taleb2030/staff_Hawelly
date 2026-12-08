// تنظيف يومي (pg_cron ← private.request_identity_purge): بعد 90 يوماً من حذف الحساب
// تُحذف صور الجواز من التخزين، ثم طلبات التوثيق (الواتساب ورقم الجواز) من قاعدة البيانات.
// الحسابات التي عليها أو منها بلاغ مفتوح تُترك حتى يُغلق البلاغ.
// المستدعي: قاعدة البيانات فقط، بالسر المشترك PUSH_WEBHOOK_SECRET (نفس سر send-push).

import { HttpError, handle, json } from '../_shared/http.ts';
import { admin } from '../_shared/admin.ts';

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(handle(async (req) => {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const expected = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';
  if (!expected || !timingSafeEqual(token, expected)) throw new HttpError(401, 'NOT_AUTHORIZED');

  const { data, error } = await admin.rpc('service_identity_purge_candidates');
  if (error) throw error;
  const candidates = (data ?? []) as { user_id: string; passport_paths: string[] }[];

  let purged = 0;
  for (const c of candidates) {
    // الصور أولاً: إذا فشل حذفها لا نحذف السجل، فتُعاد المحاولة غداً
    const files = new Set(c.passport_paths);
    const { data: listed } = await admin.storage.from('passports').list(c.user_id, { limit: 1000 });
    for (const f of listed ?? []) files.add(`${c.user_id}/${f.name}`);
    if (files.size) {
      const { error: rmError } = await admin.storage.from('passports').remove([...files]);
      if (rmError) { console.error('passport removal failed', c.user_id, rmError.message); continue; }
    }
    const { error: purgeError } = await admin.rpc('service_purge_identity', { p_user_id: c.user_id });
    if (purgeError) { console.error('identity purge failed', c.user_id, purgeError.message); continue; }
    purged++;
  }
  return json({ ok: true, candidates: candidates.length, purged });
}));
