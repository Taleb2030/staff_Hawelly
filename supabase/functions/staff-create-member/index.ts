// المشرف ينشئ عضو لجنة: auth user ({username}@staff.hawwili.app) + صف في staff
// Body: { username, full_name, password, linked_profile_id? }
// السجل: create_member

import { handle, HttpError, json, readBody, requireUuid, USERNAME_RE } from '../_shared/http.ts';
import { admin, logAction, requireStaff } from '../_shared/admin.ts';

type Body = {
  username?: string;
  full_name?: string;
  password?: string;
  linked_profile_id?: string | null;
};

Deno.serve(handle(async (req) => {
  const caller = await requireStaff(req, { supervisor: true });
  const body = await readBody<Body>(req);

  const username = (body.username ?? '').trim().toLowerCase();
  const fullName = (body.full_name ?? '').trim().replace(/\s+/g, ' ');
  const password = body.password ?? '';
  const linkedId = body.linked_profile_id ? requireUuid(body.linked_profile_id, 'INVALID_LINKED_PROFILE') : null;

  if (!USERNAME_RE.test(username)) throw new HttpError(400, 'INVALID_USERNAME');
  if (fullName.length < 2 || fullName.length > 100) throw new HttpError(400, 'INVALID_FULL_NAME');
  if (password.length < 8) throw new HttpError(400, 'PASSWORD_TOO_SHORT');

  const { data: taken } = await admin.from('staff').select('id').eq('username', username).maybeSingle();
  if (taken) throw new HttpError(409, 'USERNAME_TAKEN');

  if (linkedId) {
    const { data: profile } = await admin.from('profiles').select('id').eq('id', linkedId).maybeSingle();
    if (!profile) throw new HttpError(404, 'LINKED_PROFILE_NOT_FOUND');
    const { data: alreadyLinked } = await admin.from('staff').select('id').eq('linked_profile_id', linkedId).maybeSingle();
    if (alreadyLinked) throw new HttpError(409, 'PROFILE_ALREADY_LINKED');
  }

  // الصلاحية تأتي من صف staff الذي تنشئه هذه الدالة بعد createUser (migration 20261128001200).
  // app_metadata.hawwili_staff علامة توضيحية فقط.
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: `${username}@staff.hawwili.app`,
    password,
    email_confirm: true,
    app_metadata: { hawwili_staff: true },
  });
  if (createError || !created.user) {
    if (createError?.message?.toLowerCase().includes('already')) throw new HttpError(409, 'USERNAME_TAKEN');
    throw createError ?? new Error('createUser failed');
  }

  const newId = created.user.id;
  const { error: insertError } = await admin.from('staff').insert({
    id: newId,
    username,
    full_name: fullName,
    role: 'member',
    linked_profile_id: linkedId,
    created_by: caller.id,
  });
  if (insertError) {
    // تراجع: لا نترك حساب دخول بدون صف في staff
    await admin.auth.admin.deleteUser(newId);
    throw insertError;
  }

  await logAction(caller.id, 'create_member', linkedId, newId, username);
  return json({ id: newId });
}));
