// المشرف يعطّل أو يفعّل عضواً. المعطَّل يُمنع من الدخول (ban في Auth).
// Body: { member_id, active }
// السجل: deactivate_member أو activate_member

import { handle, HttpError, json, readBody, requireUuid } from '../_shared/http.ts';
import { admin, logAction, requireOtherMember, requireStaff, setAuthBanned } from '../_shared/admin.ts';

Deno.serve(handle(async (req) => {
  const caller = await requireStaff(req, { supervisor: true });
  const body = await readBody<{ member_id?: string; active?: boolean }>(req);
  const memberId = requireUuid(body.member_id);
  if (typeof body.active !== 'boolean') throw new HttpError(400, 'INVALID_ACTIVE');

  const member = await requireOtherMember(caller, memberId); // لا يستطيع المشرف تعطيل نفسه
  if (member.is_active === body.active) return json({ ok: true, unchanged: true });

  const { error } = await admin.from('staff').update({ is_active: body.active }).eq('id', memberId);
  if (error) throw error;
  await setAuthBanned(memberId, !body.active);

  await logAction(caller.id, body.active ? 'activate_member' : 'deactivate_member', null, memberId, member.username);
  return json({ ok: true });
}));
