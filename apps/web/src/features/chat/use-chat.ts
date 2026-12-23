import type { Chat, ChatMessage, Contact } from '@resolveai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { publicApi, RequestError } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useSocket } from '@/lib/socket';

const EMPTY: Chat = { messages: [], ticketNumber: null, agentName: null };

/** One visitor's conversation. It starts with the first message and ends when the tab closes. */
export function useChat(organizationId: string) {
  const path = `/chat/${organizationId}`;
  // The tab keeps the secret, so the next person at a shared computer cannot read along.
  const [token, setToken] = useState(() => sessionStorage.getItem(path));
  const key = (of: string | null) => ['chat', organizationId, of];

  const reset = () => {
    sessionStorage.removeItem(path);
    setToken(null);
  };

  const socket = useSocket(
    token,
    () => Promise.resolve({ organizationId, conversationToken: token }),
    () => void queryClient.invalidateQueries({ queryKey: key(token) }),
  );
  const history = useQuery({
    queryKey: key(token),
    enabled: token !== null,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const options = { method: 'GET', signal, conversationToken: token! } as const;
      return publicApi<{ data: Chat }>(`${path}/messages`, undefined, options).then(
        ({ data }) => data,
        (err: unknown) => {
          if (isOver(err)) reset();
          throw err;
        },
      );
    },
    // Only a person writes by itself, so without one there is nothing to wait for.
    refetchInterval: ({ state: { data } }) =>
      !socket && (data?.agentName || data?.ticketNumber) ? 5_000 : false,
  });

  /** Runs a call in the conversation, and starts one if there is none. */
  const inConversation = async <T>(call: (token: string) => Promise<T>) => {
    let current = token;
    if (!current) {
      const { data } = await publicApi<{ data: { token: string } }>(`${path}/conversations`);
      current = data.token;
      queryClient.setQueryData(key(current), EMPTY);
      sessionStorage.setItem(path, current);
      setToken(current);
    }
    try {
      return { result: await call(current), token: current };
    } catch (err) {
      if (isOver(err)) reset();
      throw err;
    }
  };
  const update = (of: string, change: (chat: Chat) => Partial<Chat>) =>
    queryClient.setQueryData<Chat>(key(of), (chat = EMPTY) => ({ ...chat, ...change(chat) }));

  const ask = useMutation({
    mutationFn: (text: string) =>
      inConversation((conversationToken) =>
        publicApi<{ data: ChatMessage[] }>(
          `${path}/messages`,
          { text },
          { conversationToken, timeout: 45_000 },
        ),
      ),
    onSuccess: async ({ result, token }) => {
      // An update that began before this message was stored would take it away again.
      const queryKey = key(token);
      const isLoading = queryClient.isFetching({ queryKey }) > 0;
      await queryClient.cancelQueries({ queryKey });
      update(token, ({ messages }) => ({
        messages: [
          ...messages.filter((m) => !result.data.some((stored) => stored.id === m.id)),
          ...result.data,
        ].sort((a, b) => a.at.localeCompare(b.at)),
      }));
      if (isLoading) void queryClient.invalidateQueries({ queryKey });
    },
  });

  const askPerson = useMutation({
    mutationFn: (contact: Contact) =>
      inConversation((conversationToken) =>
        publicApi<{ data: { ticketNumber: number } }>(`${path}/ticket`, contact, {
          conversationToken,
        }),
      ),
    onSuccess: ({ result, token }) => update(token, () => result.data),
  });

  const rate = useMutation({
    mutationFn: ({ id, helpful }: { id: string; helpful: boolean }) =>
      inConversation((conversationToken) =>
        publicApi(
          `${path}/messages/${id}/feedback`,
          { helpful },
          { method: 'PUT', conversationToken },
        ),
      ),
    onSuccess: ({ token }, { id, helpful }) =>
      update(token, ({ messages }) => ({
        messages: messages.map((m) => (m.id === id ? { ...m, helpful } : m)),
      })),
  });

  const restart = () => {
    reset();
    ask.reset();
    askPerson.reset();
  };

  return {
    chat: history.data ?? EMPTY,
    isLoading: history.isLoading,
    // After a failed update what is on the screen is still worth more than an error.
    loadError: history.data ? null : history.error,
    socket,
    reload: history.refetch,
    ask,
    askPerson,
    rate,
    restart,
  };
}

const isOver = (err: unknown) =>
  err instanceof RequestError && err.code === 'CONVERSATION_NOT_FOUND';
