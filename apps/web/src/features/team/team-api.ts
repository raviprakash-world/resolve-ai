import type { Invitation, Member, Page, Team } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

export function useMembers(search: string, page = 1) {
  const { organizationId } = useWorkspace();
  const query = new URLSearchParams({ page: String(page) });
  if (search) query.set('search', search);
  return useQuery({
    queryKey: ['team', organizationId, 'members', search, page],
    queryFn: ({ signal }) => api<Page<Member>>(`/members?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
    // Who is available changes without anyone changing anything here.
    refetchInterval: 30_000,
  });
}

export function useInvitations() {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['team', organizationId, 'invitations'],
    queryFn: async ({ signal }) =>
      (await api<{ data: Invitation[] }>('/invitations', { organizationId, signal })).data,
  });
}

export function useTeams() {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['team', organizationId, 'teams'],
    queryFn: async ({ signal }) =>
      (await api<{ data: Team[] }>('/teams', { organizationId, signal })).data,
  });
}
