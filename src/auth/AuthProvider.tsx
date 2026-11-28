// الجلسة + صف العضو في staff.
// إذا لم يكن الشخص في staff، أو كان معطّلاً أو محذوفاً: خروج فوراً + "لا تملك صلاحية" (03 §2).
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { staffEmail, supabase } from '../lib/supabase';
import type { Staff } from '../lib/types';

type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; reason?: 'noPermission' }
  | { status: 'ready'; session: Session; staff: Staff };

type AuthContextValue = {
  state: AuthState;
  signIn: (username: string, password: string) => Promise<'ok' | 'invalid' | 'noPermission'>;
  signOut: () => Promise<void>;
  refreshStaff: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const STAFF_COLUMNS = 'id, username, full_name, role, linked_profile_id, is_active, must_change_password, deleted_at, created_by, created_at';

async function fetchStaff(userId: string): Promise<Staff | null> {
  const { data, error } = await supabase.from('staff').select(STAFF_COLUMNS).eq('id', userId).maybeSingle<Staff>();
  if (error) return null;
  if (!data || !data.is_active || data.deleted_at) return null;
  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const currentUserId = useRef<string | null>(null);

  const resolveSession = useCallback(async (session: Session | null) => {
    if (!session) {
      currentUserId.current = null;
      setState((s) => (s.status === 'signedOut' ? s : { status: 'signedOut' }));
      return;
    }
    const staff = await fetchStaff(session.user.id);
    if (!staff) {
      currentUserId.current = null;
      await supabase.auth.signOut();
      setState({ status: 'signedOut', reason: 'noPermission' });
      return;
    }
    currentUserId.current = session.user.id;
    // لا نعيد رسم التطبيق إذا لم يتغير شيء (الفحص الدوري)
    setState((prev) =>
      prev.status === 'ready'
        && prev.session.access_token === session.access_token
        && JSON.stringify(prev.staff) === JSON.stringify(staff)
        ? prev
        : { status: 'ready', session, staff },
    );
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => resolveSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // لا تستدعِ supabase داخل الـ callback مباشرة (قد يعلق)، لذلك setTimeout
      if (event === 'SIGNED_OUT') {
        setTimeout(() => resolveSession(null), 0);
      } else if (event === 'SIGNED_IN' && session && session.user.id !== currentUserId.current) {
        setTimeout(() => resolveSession(session), 0);
      } else if (event === 'TOKEN_REFRESHED' && session) {
        setState((s) => (s.status === 'ready' ? { ...s, session } : s));
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [resolveSession]);

  // عضو عُطّل أثناء الجلسة: نعيد الفحص عند العودة للنافذة وكل دقيقة
  useEffect(() => {
    if (state.status !== 'ready') return;
    const recheck = async () => {
      const { data } = await supabase.auth.getSession();
      await resolveSession(data.session);
    };
    const onVisible = () => document.visibilityState === 'visible' && recheck();
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(recheck, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [state.status, resolveSession]);

  const signIn = useCallback<AuthContextValue['signIn']>(async (username, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: staffEmail(username), password });
    if (error || !data.session) {
      // العضو المعطَّل ممنوع في Auth (ban)
      if (error && /banned/i.test(error.message)) {
        setState({ status: 'signedOut', reason: 'noPermission' });
        return 'noPermission';
      }
      return 'invalid';
    }
    const staff = await fetchStaff(data.session.user.id);
    if (!staff) {
      await supabase.auth.signOut();
      setState({ status: 'signedOut', reason: 'noPermission' });
      return 'noPermission';
    }
    currentUserId.current = data.session.user.id;
    setState({ status: 'ready', session: data.session, staff });
    return 'ok';
  }, []);

  const signOut = useCallback(async () => {
    currentUserId.current = null;
    await supabase.auth.signOut();
    setState({ status: 'signedOut' });
  }, []);

  const refreshStaff = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await resolveSession(data.session);
  }, [resolveSession]);

  return <AuthContext.Provider value={{ state, signIn, signOut, refreshStaff }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

/** للصفحات داخل التطبيق فقط (بعد الدخول) */
export function useStaff(): Staff {
  const { state } = useAuth();
  if (state.status !== 'ready') throw new Error('useStaff before sign-in');
  return state.staff;
}
