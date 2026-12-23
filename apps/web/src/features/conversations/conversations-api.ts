import type { Conversation, ConversationSummary, Page } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api, renewAccessToken, getAccessToken } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useSocket } from '@/lib/socket';

let listsAreDue = false;

/** Keeps every open page about chats up to date. */
export function useTeamSocket(organizationId: string, canRead: boolean) {
  return useSocket(
    canRead ? organizationId : null,
    async (renew) => ({
      organizationId,
      accessToken: await (renew ? renewAccessToken() : getAccessToken()),
    }),
    (id) => {
      void queryClient.invalidateQueries({
        queryKey: id ? ['conversation', organizationId, id] : ['conversation', organizationId],
      });
      // In a busy organization any chat changes the lists, so they are loaded once a second at most.
      if (listsAreDue) return;
      listsAreDue = true;
      setTimeout(() => {
        listsAreDue = false;
        void queryClient.invalidateQueries({ queryKey: ['conversations', organizationId] });
        void queryClient.invalidateQueries({ queryKey: ['ticket', organizationId] });
      }, 1_000);
    },
  );
}

/** `query` holds the values of listConversationsSchema. */
export function conversationsQuery(organizationId: string, query: string, isLive: boolean) {
  return {
    queryKey: ['conversations', organizationId, query],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api<Page<ConversationSummary>>(`/conversations?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData<Page<ConversationSummary>>,
    refetchInterval: isLive ? (false as const) : 15_000,
  };
}

export function useConversation(id: string) {
  const { organizationId, socket } = useWorkspace();
  return useQuery({
    queryKey: ['conversation', organizationId, id],
    queryFn: async ({ signal }) =>
      (await api<{ data: Conversation }>(`/conversations/${id}`, { organizationId, signal })).data,
    refetchInterval: socket ? false : 5_000,
  });
}
