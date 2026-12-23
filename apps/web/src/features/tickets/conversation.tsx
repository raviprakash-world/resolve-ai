import type { ChatMessage } from '@resolveai/shared';
import { Link } from 'react-router';
import { Messages } from '@/features/conversations/messages';

/** What the customer and the AI assistant said, for the person who takes over. */
export function Conversation({ id, messages }: { id: string; messages: ChatMessage[] }) {
  return (
    <section aria-labelledby="conversation" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <h2 id="conversation" className="font-semibold">
            Customer chat
          </h2>
          <Link to={`/chats/${id}`} className="text-sm underline">
            Open chat
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          The customer typed this name and email address in the chat. They are not confirmed, so
          check who it is before you share personal details.
        </p>
      </div>
      {messages.length > 0 && (
        <ol className="max-h-96 space-y-4 overflow-y-auto text-sm" tabIndex={0}>
          <Messages messages={messages} />
        </ol>
      )}
    </section>
  );
}
