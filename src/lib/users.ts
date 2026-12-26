import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { DownloadCount, UserRow, UsersStats } from './usersMath';

// The Users page (migration 20270103090000). The database decides who may
// ask: Administration gets the people, Marketing the totals only.
export const useUsersStats = () => useQuery({
  queryKey: ['users-stats'],
  queryFn: async () => { const { data, error } = await supabase.rpc('users_stats'); if (error) throw error; return data as UsersStats; },
});

export const useUsersList = (enabled: boolean) => useQuery({
  queryKey: ['users-list'], enabled,
  queryFn: async () => {
    // Answers come at most 1,000 at a time: ask until the last page.
    const all: UserRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.rpc('users_list').order('last_at', { ascending: false }).order('k').range(from, from + 999);
      if (error) throw error;
      all.push(...((data ?? []) as UserRow[]));
      if ((data ?? []).length < 1000) return all;
    }
  },
});

export const useDownloads = () => useQuery({
  queryKey: ['app-downloads'],
  queryFn: async () => { const { data, error } = await supabase.from('app_download_counts').select('store, day, total, note').order('day'); if (error) throw error; return (data ?? []) as DownloadCount[]; },
});
