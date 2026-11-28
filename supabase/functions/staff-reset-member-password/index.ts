// المشرف يضع كلمة مرور مؤقتة لعضو لجنة آخر (لا لنفسه)، ويُجبَر العضو على تغييرها (A18).
// Body: { member_id }
// السجل: reset_member_password

import { handle, json, readBody, requireUuid } from '../_shared/http.ts';
import { admin, generatePassword, logAction, requireOtherMember, requireStaff, setPassword } from '../_shared/admin.ts';

Deno.serve(handle(async (req) => {
  const caller = await requireStaff(req, { supervisor: true });
  const body = await readBody<{ member_id?: string }>(req);
  const memberId = requireUuid(body.member_id);

  const member = await requireOtherMember(caller, memberId);

  const password = generatePassword();
  await setPassword(memberId, password);

  const { error } = await admin.from('staff').update({ must_change_password: true }).eq('id', memberId);
  if (error) throw error;

  await logAction(caller.id, 'reset_member_password', null, memberId, member.username);
  return json({ password });
}));
