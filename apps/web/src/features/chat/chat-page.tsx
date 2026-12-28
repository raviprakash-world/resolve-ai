import type { ChatInfo } from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { FormError } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { MessageBox, TypingDots } from '@/components/message-box';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import { PublicLayout } from '@/layouts/public-layout';
import { publicApi, RequestError } from '@/lib/api';
import { useTyping } from '@/lib/socket';
import { ContactForm } from './contact-form';
import { CustomerBubble, Message } from './message';
import { useChat } from './use-chat';

export function ChatPage() {
  const organizationId = useParams().organizationId!;
  const { data, error, refetch } = useQuery({
    queryKey: ['chat-info', organizationId],
    queryFn: async ({ signal }) => {
      const options = { method: 'GET', signal } as const;
      return publicApi<{ data: ChatInfo }>(`/chat/${organizationId}`, undefined, options);
    },
    // People come and go.
    refetchInterval: 60_000,
  });
  if (error instanceof RequestError && error.status >= 400 && error.status < 500) {
    return (
      <PublicLayout
        title="This chat is not available"
        description="Check the link, or contact the company in another way."
      />
    );
  }
  return (
    <main className="mx-auto flex h-dvh max-w-2xl flex-col">
      {data ? (
        <ChatWindow organizationId={organizationId} info={data.data} />
      ) : error ? (
        <div className="p-6">
          <QueryError error={error} retry={refetch} />
        </div>
      ) : (
        <div className="p-6">
          <ListSkeleton />
        </div>
      )}
    </main>
  );
}

function ChatWindow({ organizationId, info }: { organizationId: string; info: ChatInfo }) {
  const { name: company, isTeamAvailable } = info;
  const { chat, isLoading, loadError, reload, ask, askPerson, rate, restart, socket } =
    useChat(organizationId);
  const [text, setText] = useState('');
  const [wantsPerson, setWantsPerson] = useState(false);
  const { messages, ticketNumber, agentName } = chat;
  const last = messages.at(-1);
  const { isTyping, sendTyping } = useTyping(socket, undefined, last?.id);
  // Not stored yet: on its way, or it failed.
  const unsent = ask.isPending || ask.isError ? ask.variables : undefined;

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, unsent, ask.isError, ticketNumber, wantsPerson, isTyping]);

  const send = (message: string) => {
    ask.mutate(message);
    setText('');
  };
  const talk = (
    <Button variant="outline" size="sm" onClick={() => setWantsPerson(true)}>
      Talk to a person
    </Button>
  );

  return (
    <>
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3">
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{company}</h1>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {agentName
              ? `You are talking to ${agentName}.`
              : 'AI assistant. It can make mistakes. Our team can read this chat.'}
          </p>
        </div>
        {(messages.length > 0 || ticketNumber !== null) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={ask.isPending || askPerson.isPending}
            onClick={() => {
              restart();
              setWantsPerson(false);
            }}
          >
            New chat
          </Button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        {loadError ? (
          <QueryError error={loadError} retry={reload} />
        ) : isLoading ? (
          <ListSkeleton />
        ) : (
          <>
            {messages.length === 0 && unsent === undefined && (
              <p>Hello! Ask a question, and I look for the answer in the documents of {company}.</p>
            )}
            <ol role="log" aria-label="Conversation" className="space-y-6">
              {messages.map((m) => (
                <Message
                  key={m.id}
                  message={m}
                  rate={(helpful) => rate.mutate({ id: m.id, helpful })}
                />
              ))}
              {unsent !== undefined && <CustomerBubble text={unsent} />}
            </ol>
            {isTyping ? (
              <TypingDots who={agentName ?? 'Our team'} />
            ) : (
              ask.isPending && !agentName && <TypingDots who="The assistant" />
            )}
          </>
        )}
        {ask.isError && (
          <div className="mt-4 grid justify-items-end gap-2">
            <FormError error={ask.error} />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => ask.mutate(ask.variables)}>
                Try again
              </Button>
              {ticketNumber === null && !wantsPerson && talk}
            </div>
          </div>
        )}
        {last && unsent === undefined && !agentName && (
          <div className="mt-4 flex flex-wrap gap-2">
            {last.followUps.map((question) => (
              <Button
                key={question}
                variant="outline"
                size="sm"
                className="h-auto min-h-8 max-w-full shrink py-1 text-left whitespace-normal"
                onClick={() => ask.mutate(question)}
              >
                {question}
              </Button>
            ))}
            {last.needsPerson && ticketNumber === null && !wantsPerson && talk}
          </div>
        )}
        <FormError error={rate.error} />
        {ticketNumber !== null && (
          <p role="status" className="mt-6 rounded-lg border bg-card p-4">
            {!agentName &&
              (isTeamAvailable
                ? 'Your request is with our team. A person will answer you here while this page is open, or by email. '
                : 'Your request is with our team. Nobody is here right now, so a person will answer you by email. ')}
            Your ticket number is <strong>#{ticketNumber}</strong>.
          </p>
        )}
        <div ref={end} />
      </div>

      <footer className="border-t p-4">
        {wantsPerson && ticketNumber === null ? (
          <ContactForm
            isTeamAvailable={isTeamAvailable}
            message={unsent ?? messages.findLast((m) => m.role === 'customer')?.text ?? text}
            send={(contact) =>
              askPerson.mutate(contact, {
                onSuccess: () => {
                  setWantsPerson(false);
                  // The question is in the ticket now.
                  if (ask.isError) ask.reset();
                },
              })
            }
            pending={askPerson.isPending}
            error={askPerson.error}
            cancel={() => setWantsPerson(false)}
          />
        ) : (
          <div className="grid gap-3">
            <MessageBox
              label="Your question"
              placeholder={agentName ? 'Write a message' : 'Ask a question'}
              text={text}
              setText={(value) => {
                setText(value);
                if (agentName) sendTyping();
              }}
              disabled={ask.isPending || isLoading}
              send={send}
            />
            {ticketNumber === null && (
              <button
                type="button"
                className="w-fit text-sm text-muted-foreground underline"
                onClick={() => setWantsPerson(true)}
              >
                {agentName ? 'Leave your contact details' : 'Talk to a person'}
              </button>
            )}
          </div>
        )}
      </footer>
    </>
  );
}
