import { describeNotification, type NotificationPage } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

export function useNotifications(organizationId: string, page: number, socket: Socket | null) {
  return useQuery({
    queryKey: ['notifications', organizationId, page],
    queryFn: ({ signal }) =>
      api<NotificationPage>(`/notifications?page=${page}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
    refetchInterval: socket ? false : 30_000,
  });
}

/** Marks those about one ticket as read, or all. */
export async function readNotifications(organizationId: string, ticketId?: string) {
  await api('/notifications/read', { method: 'POST', body: { ticketId }, organizationId });
  await queryClient.invalidateQueries({ queryKey: ['notifications', organizationId] });
}

/** Shows new notifications as they come, on every page. Returns how many are unread. */
export function useNotifier(organizationId: string, socket: Socket | null) {
  const navigate = useNavigate();
  const { data } = useNotifications(organizationId, 1, socket);

  useEffect(() => {
    if (!socket) return;
    const load = () => {
      // Whatever it is about has changed as well.
      for (const key of ['notifications', 'tickets', 'ticket']) {
        void queryClient.invalidateQueries({ queryKey: [key, organizationId] });
      }
    };
    load(); // what came while there was no connection
    socket.on('notified', load);
    return () => void socket.off('notified', load);
  }, [socket, organizationId]);

  const newest = useRef<{ organizationId: string; at: string }>(undefined);
  const announce = useEffectEvent(({ data }: NotificationPage) => {
    const known = newest.current;
    newest.current = { organizationId, at: data[0]?.at ?? '' };
    // What was there when the app opened is not news.
    if (known?.organizationId !== organizationId) return;
    const news = data.filter((n) => n.at > known.at && !n.isRead);
    if (news.length > 1) {
      toast(`${news.length} new notifications`, {
        action: { label: 'Show', onClick: () => void navigate('/notifications') },
      });
    } else if (news[0]) {
      const { ticket } = news[0];
      toast(describeNotification(news[0]), {
        description: ticket.subject,
        action: { label: 'Open', onClick: () => void navigate(`/tickets/${ticket.id}`) },
      });
    }
  });
  useEffect(() => {
    if (data) announce(data);
  }, [data]);

  return data?.meta.unread ?? 0;
}
