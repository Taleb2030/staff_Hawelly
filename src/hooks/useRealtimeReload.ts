import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';

/** يعيد التحميل عند أي تغيير في الجداول (Realtime يحترم RLS) */
export function useRealtimeReload(tables: string[], reload: () => void, delay = 400) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const key = tables.join(',');

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => reloadRef.current(), delay);
    };
    let channel = supabase.channel(`reload-${key}-${Math.random().toString(36).slice(2)}`);
    for (const table of key.split(',')) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
    }
    channel.subscribe();
    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [key, delay]);
}
