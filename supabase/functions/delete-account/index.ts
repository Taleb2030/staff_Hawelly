// المستخدم يحذف حسابه بنفسه من التطبيق (شرط App Store، الإرشاد 5.1.1(v)).
// 1) service_delete_account: يرفض إذا كانت هناك صفقة جارية، يلغي العروض المفتوحة،
//    يحذف بيانات التوثيق وأجهزة الإشعارات، ويجعل الملف مجهولاً.
// 2) تُحذف صور الجواز من التخزين.
// 3) يُغيَّر بريد الدخول (فيصبح اسم المستخدم متاحاً من جديد) ويُمنع الدخول نهائياً.
// Body: لا شيء. الهوية من JWT المستدعي فقط.

import { HttpError, handle, json } from '../_shared/http.ts';
import { admin } from '../_shared/admin.ts';

Deno.serve(handle(async (req) => {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'NOT_AUTHENTICATED');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'NOT_AUTHENTICATED');
  const user = data.user;
  // حسابات اللجنة تُدار من موقع اللجنة فقط
  if (!user.email?.endsWith('@users.hawwili.app')) throw new HttpError(403, 'NOT_ALLOWED');

  const { data: paths, error: rpcError } = await admin.rpc('service_delete_account', { p_user_id: user.id });
  if (rpcError) {
    if (rpcError.message.includes('ACTIVE_TRADE')) throw new HttpError(409, 'ACTIVE_TRADE');
    if (rpcError.message.includes('NOT_FOUND')) throw new HttpError(404, 'NOT_FOUND');
    throw rpcError;
  }

  // صور الجواز: المسارات المسجلة + أي ملف آخر في مجلده (رفع لم يكتمل بطلب)
  const files = new Set<string>((paths as string[] | null) ?? []);
  const { data: listed } = await admin.storage.from('passports').list(user.id, { limit: 1000 });
  for (const f of listed ?? []) files.add(`${user.id}/${f.name}`);
  if (files.size) {
    const { error: rmError } = await admin.storage.from('passports').remove([...files]);
    if (rmError) console.error('passport cleanup failed', rmError.message);
  }

  const short = user.id.replace(/-/g, '').slice(0, 12);
  const { error: authError } = await admin.auth.admin.updateUserById(user.id, {
    email: `deleted_${short}@users.hawwili.app`,
    user_metadata: {},
    ban_duration: '876000h',
  });
  if (authError) throw authError;

  return json({ ok: true });
}));
