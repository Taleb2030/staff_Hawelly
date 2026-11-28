// أي عضو نشط (بدون تضارب) يضع كلمة مرور مؤقتة لمستخدم (A3)، ويُجبَر المستخدم على تغييرها (A18).
// الكلمة تُرجع مرة واحدة ليرسلها العضو عبر واتساب.
// Body: { user_id }
// السجل: reset_password

import { handle, HttpError, json, readBody, requireUuid } from '../_shared/http.ts';
import { admin, generatePassword, logAction, requireStaff, setPassword } from '../_shared/admin.ts';

Deno.serve(handle(async (req) => {
  const caller = await requireStaff(req);
  const body = await readBody<{ user_id?: string }>(req);
  const userId = requireUuid(body.user_id);

  if (caller.linked_profile_id === userId) throw new HttpError(403, 'CONFLICT_OF_INTEREST');

  const { data: profile, error: profileError } = await admin
    .from('profiles').select('id, username').eq('id', userId).maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new HttpError(404, 'USER_NOT_FOUND');

  const password = generatePassword();
  await setPassword(userId, password);

  const { error } = await admin.from('profiles').update({ must_change_password: true }).eq('id', userId);
  if (error) throw error;

  await logAction(caller.id, 'reset_password', userId, userId, null);
  return json({ password });
}));
