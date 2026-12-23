import type { ChatMessage } from '@resolveai/shared';
import { formatDateTime } from '@/lib/dates';

/** What was said in a customer chat, for the team. */
export const Messages = ({ messages }: { messages: ChatMessage[] }) =>
  messages.map((m) => (
    <li key={m.id}>
      <p className="text-muted-foreground">
        <span className="font-semibold text-foreground">
          {m.role === 'customer' ? 'Customer' : (m.by ?? 'AI assistant')}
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
  ));
