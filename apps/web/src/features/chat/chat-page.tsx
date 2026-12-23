import { chatMessageSchema } from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { FormError } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PublicLayout } from '@/layouts/public-layout';
import { publicApi, RequestError } from '@/lib/api';
import { ContactForm } from './contact-form';
import { CustomerBubble, Message } from './message';
import { useChat } from './use-chat';

export function ChatPage() {
  const organizationId = useParams().organizationId!;
  const { data, error, refetch } = useQuery({
    queryKey: ['chat-info', organizationId],
    queryFn: async ({ signal }) => {
      const options = { method: 'GET', signal } as const;
      return publicApi<{ data: { name: string } }>(`/chat/${organizationId}`, undefined, options);
    },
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
      {error ? (
        <div className="p-6">
          <QueryError error={error} retry={refetch} />
        </div>
      ) : data ? (
        <ChatWindow organizationId={organizationId} company={data.data.name} />
      ) : (
        <div className="p-6">
          <ListSkeleton />
        </div>
      )}
    </main>
  );
}

function ChatWindow({ organizationId, company }: { organizationId: string; company: string }) {
  const { chat, isLoading, loadError, reload, ask, askPerson, rate, restart } =
    useChat(organizationId);
  const [text, setText] = useState('');
  const [wantsPerson, setWantsPerson] = useState(false);
  const { messages, ticketNumber } = chat;
  const last = messages.at(-1);
  // Not stored yet: on its way, or it failed.
  const unsent = ask.isPending || ask.isError ? ask.variables : undefined;

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, unsent, ask.isError, ticketNumber, wantsPerson]);

  const canSend = !ask.isPending && !isLoading && chatMessageSchema.safeParse({ text }).success;
  const send = () => {
    if (!canSend) return;
    ask.mutate(text.trim());
    setText('');
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // While an input method is composing, Enter picks a word.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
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
          <p className="text-sm text-muted-foreground">AI assistant. It can make mistakes.</p>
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
              {ask.isPending && <Typing />}
            </ol>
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
        {last && unsent === undefined && (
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
            Your request is with our team. A person will answer you by email. Your ticket number is{' '}
            <strong>#{ticketNumber}</strong>.
          </p>
        )}
        <div ref={end} />
      </div>

      <footer className="border-t p-4">
        {wantsPerson && ticketNumber === null ? (
          <ContactForm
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
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <Textarea
                aria-label="Your question"
                placeholder="Ask a question"
                rows={1}
                maxLength={1_000}
                className="max-h-40 min-h-9"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
              />
              <Button type="submit" disabled={!canSend}>
                Send
              </Button>
            </form>
            {ticketNumber === null && (
              <button
                type="button"
                className="w-fit text-sm text-muted-foreground underline"
                onClick={() => setWantsPerson(true)}
              >
                Talk to a person
              </button>
            )}
          </div>
        )}
      </footer>
    </>
  );
}

function Typing() {
  return (
    <li className="flex gap-1 py-2">
      <span className="sr-only">The assistant is typing</span>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="size-2 animate-pulse rounded-full bg-muted-foreground"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </li>
  );
}
