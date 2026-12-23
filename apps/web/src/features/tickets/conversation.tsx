import type { ChatMessage } from '@resolveai/shared';
import { formatDateTime } from '@/lib/dates';

/** What the customer and the AI assistant said, for the person who takes over. */
export function Conversation({ messages }: { messages: ChatMessage[] }) {
  return (
    <section aria-labelledby="conversation" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="space-y-1">
        <h2 id="conversation" className="font-semibold">
          Customer chat
        </h2>
        <p className="text-sm text-muted-foreground">
          The customer typed this name and email address in the chat. They are not confirmed, so
          check who it is before you share personal details.
        </p>
      </div>
      {messages.length > 0 && (
        <ol className="max-h-96 space-y-4 overflow-y-auto text-sm" tabIndex={0}>
          {messages.map((m) => (
            <li key={m.id}>
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {m.role === 'customer' ? 'Customer' : 'AI assistant'}
                </span>{' '}
                · <time dateTime={m.at}>{formatDateTime(m.at)}</time>
                {m.helpful !== null && (m.helpful ? ' · Rated helpful' : ' · Rated not helpful')}
              </p>
              <p className="break-words whitespace-pre-wrap">{m.text}</p>
              {m.sources.length > 0 && (
                <p className="text-muted-foreground">
                  From {[...new Set(m.sources.map((s) => s.documentName))].join(', ')}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
