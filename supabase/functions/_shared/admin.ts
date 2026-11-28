// عميل service_role + التحقق من المستدعي + السجل
// ⚠️ مفتاح service_role هنا فقط (Supabase Secrets)، ولا يوضع أبداً في كود الواجهة.

import { createClient } from 'jsr:@supabase/supabase-js@2.49.4';
import { HttpError } from './http.ts';

export const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export type Staff = {
  id: string;
  username: string;
  full_name: string;
  role: 'supervisor' | 'member';
  linked_profile_id: string | null;
  is_active: boolean;
  deleted_at: string | null;
};

/** يتحقق من JWT المستدعي ومن أنه عضو لجنة نشط (ومشرف إذا طُلب) */
export async function requireStaff(req: Request, opts: { supervisor?: boolean } = {}): Promise<Staff> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'NOT_AUTHENTICATED');

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'NOT_AUTHENTICATED');

  const { data: staff, error: staffError } = await admin
    .from('staff')
    .select('id, username, full_name, role, linked_profile_id, is_active, deleted_at')
    .eq('id', data.user.id)
    .maybeSingle<Staff>();
  if (staffError) throw staffError;
  if (!staff || !staff.is_active || staff.deleted_at) throw new HttpError(403, 'NOT_STAFF');
  if (opts.supervisor && staff.role !== 'supervisor') throw new HttpError(403, 'NOT_SUPERVISOR');
  return staff;
}

/** عضو لجنة آخر (غير محذوف) يستطيع المشرف التعامل معه */
export async function requireOtherMember(caller: Staff, memberId: string): Promise<Staff> {
  if (memberId === caller.id) throw new HttpError(400, 'CANNOT_TARGET_SELF');
  const { data, error } = await admin
    .from('staff')
    .select('id, username, full_name, role, linked_profile_id, is_active, deleted_at')
    .eq('id', memberId)
    .maybeSingle<Staff>();
  if (error) throw error;
  if (!data || data.deleted_at) throw new HttpError(404, 'MEMBER_NOT_FOUND');
  return data;
}

export type StaffAction =
  | 'create_member' | 'deactivate_member' | 'activate_member' | 'delete_member'
  | 'reset_password' | 'reset_member_password';

export async function logAction(
  staffId: string,
  action: StaffAction,
  targetUserId: string | null,
  targetId: string | null,
  note: string | null = null,
): Promise<void> {
  const { error } = await admin.rpc('service_log_staff_action', {
    p_staff_id: staffId,
    p_action: action,
    p_target_user_id: targetUserId,
    p_target_id: targetId,
    p_note: note,
  });
  if (error) throw error;
}

/** منع الدخول في Auth (للعضو المعطَّل أو المحذوف) أو رفعه */
export async function setAuthBanned(userId: string, banned: boolean): Promise<void> {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: banned ? '876000h' : 'none',
  });
  if (error) throw error;
}

/** كلمة مرور مؤقتة: 12 حرفاً بدون أحرف متشابهة (0/O، 1/l/I) */
export function generatePassword(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const limit = 256 - (256 % alphabet.length); // تجنّب انحياز القسمة
  const out: string[] = [];
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
    }
  }
  return out.join('');
}

export async function setPassword(userId: string, password: string): Promise<void> {
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw error;
}
