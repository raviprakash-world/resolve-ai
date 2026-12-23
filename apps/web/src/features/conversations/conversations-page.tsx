import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { formatDateTime } from '@/lib/dates';
import { conversationsQuery } from './conversations-api';

const EMPTY: Record<string, string> = {
  waiting: 'Nobody is waiting for a person. The AI answers all chats.',
  mine: 'You are not in a chat.',
  all: 'No chats yet. An admin can turn the customer chat on in the settings.',
};

export function ConversationsPage() {
  const { organizationId, socket } = useWorkspace();
  const { params, setFilter } = useFilters();
  const filter = params.get('filter') ?? 'waiting';
  const { data, error, refetch } = useQuery(
    conversationsQuery(organizationId, params.toString(), socket !== null),
  );
  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Chats</h1>
      <NativeSelect
        size="sm"
        aria-label="Show"
        value={filter}
        onChange={(e) => setFilter('filter', e.target.value === 'waiting' ? '' : e.target.value)}
      >
        <NativeSelectOption value="waiting">Waiting for a person</NativeSelectOption>
        <NativeSelectOption value="mine">My chats</NativeSelectOption>
        <NativeSelectOption value="all">All chats</NativeSelectOption>
      </NativeSelect>
      {error ? (
        <QueryError error={error} retry={refetch} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">{EMPTY[filter]}</p>
      ) : (
        <ul aria-label="Chats" className="divide-y rounded-lg border bg-card">
          {data.data.map((chat) => (
            <li key={chat.id} className="relative space-y-1 p-4 text-sm hover:bg-accent">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  to={`/chats/${chat.id}`}
                  // The link covers the whole row.
                  className="font-medium after:absolute after:inset-0"
                >
                  {chat.customerName ?? 'Visitor'}
                </Link>
                {chat.waitingSince && <Badge variant="secondary">Waiting</Badge>}
                <span className="text-muted-foreground">
                  {chat.agent ? chat.agent.name : 'AI assistant'}
                </span>
                <time dateTime={chat.lastMessageAt} className="ml-auto text-muted-foreground">
                  {formatDateTime(chat.lastMessageAt)}
                </time>
              </div>
              <p className="truncate text-muted-foreground">{chat.preview}</p>
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={data?.meta} setPage={(page) => setFilter('page', String(page))} />
    </div>
  );
}
