// أسماء أعضاء اللجنة (staff_directory) وأسماء المستخدمين، لعرضها بدل المعرّفات
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { StaffDirectoryRow } from '../lib/types';

let staffCache: Promise<Record<string, StaffDirectoryRow>> | null = null;

export function loadStaffDirectory(force = false): Promise<Record<string, StaffDirectoryRow>> {
  if (!staffCache || force) {
    staffCache = (async () => {
      const { data } = await supabase.from('staff_directory').select('id, username, full_name, role, is_active, deleted_at');
      const map: Record<string, StaffDirectoryRow> = {};
      for (const row of (data ?? []) as StaffDirectoryRow[]) map[row.id] = row;
      return map;
    })();
  }
  return staffCache;
}

export function useStaffNames(): Record<string, StaffDirectoryRow> {
  const [map, setMap] = useState<Record<string, StaffDirectoryRow>>({});
  useEffect(() => {
    let alive = true;
    loadStaffDirectory().then((m) => alive && setMap(m));
    return () => {
      alive = false;
    };
  }, []);
  return map;
}

export async function loadProfileNames(ids: (string | null | undefined)[]): Promise<Record<string, { full_name: string; username: string }>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return {};
  const { data } = await supabase.from('profiles').select('id, full_name, username').in('id', unique);
  const map: Record<string, { full_name: string; username: string }> = {};
  for (const p of data ?? []) map[p.id] = { full_name: p.full_name, username: p.username };
  return map;
}
