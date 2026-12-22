import type { Invitation, Member, Page, Team } from '@resolveai/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

export function useMembers(search: string, page = 1) {
  const { organizationId } = useWorkspace();
  const query = new URLSearchParams({ page: String(page) });
  if (search) query.set('search', search);
  return useQuery({
    queryKey: ['team', organizationId, 'members', search, page],
    queryFn: ({ signal }) => api<Page<Member>>(`/members?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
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

export interface Change {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
}

/** Any change to members, invitations or teams. They show up in each other, so all are reloaded. */
export function useTeamChange(onSuccess?: () => void) {
  const { organizationId } = useWorkspace();
  return useMutation({
    mutationFn: ({ path, ...options }: Change) => api(path, { ...options, organizationId }),
    onSuccess: async () => {
      onSuccess?.();
      // "me" as well: people can change their own role.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['team', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
    },
  });
}
