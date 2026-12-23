import type { Assignee, Page, Ticket, TicketSummary } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

/** `query` holds the filters of listTicketsSchema. */
export function useTickets(query: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['tickets', organizationId, query],
    queryFn: ({ signal }) =>
      api<Page<TicketSummary>>(`/tickets?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useTicket(id: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['ticket', organizationId, id],
    queryFn: async ({ signal }) =>
      (await api<{ data: Ticket }>(`/tickets/${id}`, { organizationId, signal })).data,
    // The AI fills in a new ticket after a few seconds, or gives up after about two minutes.
    refetchInterval: ({ state: { data } }) =>
      data?.classification === null && Date.now() - Date.parse(data.createdAt) < 120_000
        ? 3_000
        : false,
  });
}

export function useAssignees(search: string, teamId?: string) {
  const { organizationId } = useWorkspace();
  const query = new URLSearchParams({ search, ...(teamId && { teamId }) }).toString();
  return useQuery({
    queryKey: ['assignees', organizationId, query],
    queryFn: async ({ signal }) =>
      (await api<{ data: Assignee[] }>(`/tickets/assignees?${query}`, { organizationId, signal }))
        .data,
    placeholderData: keepPreviousData,
  });
}
