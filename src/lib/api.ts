// وصول موحّد لقاعدة البيانات: كل خطأ يصبح AppError برمز واضح (مثل CONFLICT_OF_INTEREST)
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

export class AppError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const CODE_RE = /^[A-Z][A-Z_]+$/;

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const msg = (e as { message?: string })?.message ?? '';
  if (CODE_RE.test(msg)) return new AppError(msg);
  if (/fetch|network/i.test(msg)) return new AppError('NETWORK');
  console.error(e);
  return new AppError('UNKNOWN');
}

/** يرجع data أو يرمي AppError */
export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw toAppError(res.error);
  return res.data as T;
}

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  return must<T>(await supabase.rpc(fn, args));
}

/** استدعاء Edge Function مع JWT العضو. الدوال ترجع { error: CODE } عند الفشل. */
export async function invokeFn<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = await error.context.json();
        if (typeof payload?.error === 'string') throw new AppError(payload.error);
      } catch (e) {
        if (e instanceof AppError) throw e;
      }
    }
    throw toAppError(error);
  }
  return data as T;
}

/** روابط موقّعة صالحة 10 دقائق (03 §4) */
export async function signedUrls(bucket: string, paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, 600);
  if (error) throw toAppError(error);
  const out: Record<string, string> = {};
  for (const item of data ?? []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

/** يزيل الأحرف التي تكسر فلاتر PostgREST (or=...) */
export function sanitizeSearch(q: string): string {
  return q.replace(/[,()*%\\]/g, ' ').trim();
}
