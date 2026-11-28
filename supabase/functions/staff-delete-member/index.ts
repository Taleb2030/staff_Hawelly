// المشرف يحذف عضواً حذفاً ناعماً (A14): deleted_at + is_active=false + منع الدخول.
// لا يُمسح أي سجل. لا يستطيع المشرف حذف نفسه.
// Body: { member_id }
// السجل: delete_member

import { handle, json, readBody, requireUuid } from '../_shared/http.ts';
import { admin, logAction, requireOtherMember, requireStaff, setAuthBanned } from '../_shared/admin.ts';

Deno.serve(handle(async (req) => {
  const caller = await requireStaff(req, { supervisor: true });
  const body = await readBody<{ member_id?: string }>(req);
  const memberId = requireUuid(body.member_id);

  const member = await requireOtherMember(caller, memberId);

  const { error } = await admin
    .from('staff')
    .update({ deleted_at: new Date().toISOString(), is_active: false })
    .eq('id', memberId);
  if (error) throw error;
  await setAuthBanned(memberId, true);

  await logAction(caller.id, 'delete_member', null, memberId, member.username);
  return json({ ok: true });
}));
