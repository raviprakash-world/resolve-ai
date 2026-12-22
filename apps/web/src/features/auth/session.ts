import type { Me, Session } from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { api, publicApi, setSession } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async ({ signal }) => (await api<{ data: Me }>('/me', { signal })).data,
  });
}

/** Waits for the new answer, also on pages that do not show "me": the next page decides with it. */
export function reloadMe() {
  return queryClient.invalidateQueries({ queryKey: ['me'], refetchType: 'all' });
}

/** Drops everything loaded for whoever used this tab before. */
export function signedIn({ data }: { data: Session }) {
  setSession(data);
  queryClient.clear();
}

export async function signOut() {
  await publicApi('/auth/logout');
  setSession(null);
  // A full page load, so nothing of this account stays in memory.
  location.assign('/login');
}

/** Only paths inside the app, so a crafted link cannot send people to another site. */
export function nextPath(params: URLSearchParams) {
  const next = params.get('next') ?? '/';
  return /^\/(?![/\\])/.test(next) ? next : '/';
}
