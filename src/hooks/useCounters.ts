// عدّادات مباشرة لطلبات التوثيق والبلاغات الجديدة (Realtime، A12)
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

export type Counters = { verifications: number; reports: number };

export function useCounters(staffId: string): Counters {
  const [counts, setCounts] = useState<Counters>({ verifications: 0, reports: 0 });
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    const [v, r] = await Promise.all([
      supabase.from('verification_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    ]);
    setCounts({ verifications: v.count ?? 0, reports: r.count ?? 0 });
  }, []);

  useEffect(() => {
    load();
    // عدة أحداث متتالية → تحميل واحد
    const schedule = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(load, 400);
    };
    const channel = supabase
      .channel(`committee-counters-${staffId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'verification_requests' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, schedule)
      .subscribe();
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [staffId, load]);

  return counts;
}
