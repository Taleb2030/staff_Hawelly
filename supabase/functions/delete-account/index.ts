// المستخدم يحذف حسابه بنفسه من التطبيق (شرط App Store، الإرشاد 5.1.1(v)).
// 1) service_delete_account: يرفض أثناء صفقة جارية أو بلاغ مفتوح، يلغي العروض المفتوحة،
//    يحذف أجهزة الإشعارات، ويجعل الملف مجهولاً.
// 2) يُغيَّر بريد الدخول (فيصبح اسم المستخدم متاحاً من جديد) ويُمنع الدخول نهائياً.
// بيانات التوثيق (الواتساب وصور الجواز) تبقى مختومة 90 يوماً للجنة فقط لمنع الاحتيال،
// ثم تحذفها purge-deleted-accounts نهائياً.
// Body: لا شيء. الهوية من JWT المستدعي فقط.

import { HttpError, handle, json } from '../_shared/http.ts';
import { admin } from '../_shared/admin.ts';

const KNOWN = ['ACTIVE_TRADE', 'REPORT_OPEN', 'NOT_FOUND'];

Deno.serve(handle(async (req) => {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'NOT_AUTHENTICATED');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'NOT_AUTHENTICATED');
  const user = data.user;
  // حسابات اللجنة تُدار من موقع اللجنة فقط
  if (!user.email?.endsWith('@users.hawwili.app')) throw new HttpError(403, 'NOT_ALLOWED');

  const { error: rpcError } = await admin.rpc('service_delete_account', { p_user_id: user.id });
  if (rpcError) {
    const code = KNOWN.find((c) => rpcError.message.includes(c));
    if (code) throw new HttpError(code === 'NOT_FOUND' ? 404 : 409, code);
    throw rpcError;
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
