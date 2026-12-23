import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

/**
 * A live connection for as long as `key` stays the same; null means none. It only tells that a
 * chat has changed: `onChange` loads it again, also after a gap, when it gets no ID.
 * Returns null while there is no connection, so that pages can ask regularly instead.
 */
export function useSocket(
  key: string | null,
  getAuth: (renew: boolean) => Promise<object>,
  onChange: (conversationId?: string) => void,
) {
  const [connected, setConnected] = useState<Socket | null>(null);
  const auth = useEffectEvent(getAuth);
  const changed = useEffectEvent(onChange);

  useEffect(() => {
    if (key === null) return;
    let renew = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const socket = io({
      path: '/api/socket.io',
      transports: ['websocket'],
      forceNew: true,
      auth: (send) =>
        void auth(renew)
          .catch(() => ({}))
          .then(send),
    });
    socket.on('connect', () => {
      renew = false;
      setConnected(socket);
      changed();
    });
    socket.on('disconnect', (reason) => {
      setConnected(null);
      // The access token has run out, or the server restarts. Other losses are repaired by itself.
      if (reason === 'io server disconnect') {
        renew = true;
        socket.connect();
      }
    });
    socket.on('connect_error', () => {
      if (socket.active) return; // it tries again by itself
      // Refused: once more with a new token, then only now and then.
      retry = setTimeout(() => socket.connect(), renew ? 30_000 : 0);
      renew = true;
    });
    socket.on('changed', ({ conversationId }: { conversationId: string }) =>
      changed(conversationId),
    );
    return () => {
      clearTimeout(retry);
      socket.disconnect();
    };
  }, [key]);

  return connected;
}

/** Whether the other side is typing. The next message ends it: pass the ID of the last one. */
export function useTyping(socket: Socket | null, conversationId?: string, lastMessage?: string) {
  const [isTyping, setTyping] = useState(false);
  const lastSent = useRef(0);

  useEffect(() => {
    if (!socket) return;
    let end: ReturnType<typeof setTimeout> | undefined;
    const onTyping = (from: { conversationId: string }) => {
      if (conversationId && from.conversationId !== conversationId) return;
      setTyping(true);
      clearTimeout(end);
      end = setTimeout(() => setTyping(false), 4_000);
    };
    socket.on('typing', onTyping);
    return () => {
      socket.off('typing', onTyping);
      clearTimeout(end);
      setTyping(false);
    };
  }, [socket, conversationId, lastMessage]);

  const sendTyping = () => {
    if (Date.now() - lastSent.current < 2_000) return;
    lastSent.current = Date.now();
    socket?.volatile.emit('typing', conversationId);
  };
  return { isTyping, sendTyping };
}
