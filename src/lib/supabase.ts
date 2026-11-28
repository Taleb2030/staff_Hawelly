import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** إذا كانت متغيرات البيئة ناقصة، يعرض التطبيق رسالة بدل صفحة بيضاء */
export const missingConfig = !url || !anonKey;

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storageKey: 'hawwili-committee-auth',
  },
});

/** البريد الداخلي لعضو اللجنة (A2). يقبل "admin" أو "admin@staff.hawwili.app". */
export const staffEmail = (username: string) => `${username.trim().toLowerCase().split('@')[0]}@staff.hawwili.app`;
