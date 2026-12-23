import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { FormError } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { MessageBox, TypingDots } from '@/components/message-box';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import { useChange } from '@/hooks/use-change';
import { useWorkspace } from '@/layouts/app-shell';
import { useTyping } from '@/lib/socket';
import { useConversation } from './conversations-api';
import { Messages } from './messages';

export function ConversationPage() {
  const { can, socket } = useWorkspace();
  const id = useParams().id!;
  const { data: chat, error, refetch } = useConversation(id);
  const [text, setText] = useState('');
  const change = useChange();
  const send = useChange(() => setText(''));
  const lastMessage = chat?.messages.at(-1)?.id;
  const { isTyping, sendTyping } = useTyping(socket, id, lastMessage);

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise, which React would take for a cleanup.
    end.current?.scrollIntoView({ block: 'end' });
  }, [lastMessage, isTyping]);

  // After a failed update what is on the screen is still worth more than an error.
  if (!chat) return error ? <QueryError error={error} retry={refetch} /> : <ListSkeleton />;

  const { agent, ticket, isOnline } = chat;
  const isMine = agent?.isMe ?? false;
  const act = (what: 'join' | 'leave') =>
    change.mutate({ method: 'POST', path: `/conversations/${id}/${what}` });
  return (
    <div className="flex h-[calc(100dvh-8rem)] max-w-3xl flex-col gap-4 md:h-[calc(100dvh-4rem)]">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words">
            {chat.customerName ?? 'Visitor'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isOnline ? 'Online' : 'Not in the chat now'} ·{' '}
            {isMine ? 'You answer' : agent ? `${agent.name} answers` : 'The AI answers'}
            {ticket && (
              <>
                {' · '}
                <Link to={`/tickets/${ticket.id}`} className="underline">
                  Ticket #{ticket.number}
                </Link>
              </>
            )}
          </p>
        </div>
        {can('tickets:manage') && (
          <Button
            variant={agent ? 'outline' : 'default'}
            disabled={change.isPending}
            onClick={() => act(agent ? 'leave' : 'join')}
          >
            {agent ? 'Hand back to the AI' : 'Join chat'}
          </Button>
        )}
      </div>
      <FormError error={change.error} />
      <div
        // Scrollable areas must be reachable by keyboard.
        tabIndex={0}
        className="flex-1 overflow-y-auto rounded-lg border bg-card p-4 text-sm"
      >
        {chat.request && (
          <p className="mb-4 border-b pb-4 break-words whitespace-pre-wrap">
            <span className="font-semibold">Asked for a person:</span> {chat.request}
          </p>
        )}
        <ol role="log" aria-label="Conversation" className="space-y-4">
          <Messages messages={chat.messages} />
        </ol>
        {isTyping && <TypingDots who="The customer" />}
        <div ref={end} />
      </div>
      {isMine && (
        <div className="space-y-2">
          {!isOnline && (
            <p className="text-sm text-warning">
              The customer sees your message only if they come back to this chat.{' '}
              {ticket
                ? 'To reach them by email, reply in the ticket.'
                : 'They have left no email address.'}
            </p>
          )}
          <MessageBox
            label="Your message"
            placeholder="Write to the customer"
            text={text}
            setText={(value) => {
              setText(value);
              sendTyping();
            }}
            disabled={send.isPending}
            send={(message) =>
              send.mutate({
                method: 'POST',
                path: `/conversations/${id}/messages`,
                body: { text: message },
              })
            }
          />
          <FormError error={send.error} />
        </div>
      )}
    </div>
  );
}
