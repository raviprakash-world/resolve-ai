import { Link } from 'react-router';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Due } from '@/features/sla/deadline';
import { formatAgo, formatDateTime } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { PriorityLabel, StatusLabel } from './ticket-labels';
import { useTickets } from './tickets-api';

export function TicketList({
  query,
  setPage,
  empty,
}: {
  query: string;
  setPage: (page: number) => void;
  empty: string;
}) {
  const tickets = useTickets(query);
  if (tickets.isPending) return <ListSkeleton />;
  if (tickets.isError) return <QueryError error={tickets.error} retry={tickets.refetch} />;
  return (
    <div className="space-y-4">
      {tickets.data.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">{empty}</p>
      ) : (
        <Table className={cn(tickets.isPlaceholderData && 'opacity-60')}>
          <TableHeader>
            <TableRow>
              <TableHead>Ticket</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="max-md:hidden">Priority</TableHead>
              <TableHead className="max-lg:hidden">Assigned to</TableHead>
              <TableHead className="max-sm:hidden">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tickets.data.data.map((ticket) => (
              <TableRow key={ticket.id}>
                <TableCell className="whitespace-normal">
                  <Link
                    to={`/tickets/${ticket.id}`}
                    className="font-medium break-words hover:underline"
                  >
                    {ticket.subject}
                  </Link>
                  <div className="text-muted-foreground">
                    #{ticket.number} · {ticket.customer.name}
                  </div>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <StatusLabel status={ticket.status} />
                  {ticket.dueAt && (
                    <div>
                      <Due at={ticket.dueAt} />
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-md:hidden">
                  <PriorityLabel priority={ticket.priority} />
                </TableCell>
                <TableCell className="whitespace-normal max-lg:hidden">
                  {ticket.assignee?.name ?? <span className="text-muted-foreground">Nobody</span>}
                  {ticket.team && <div className="text-muted-foreground">{ticket.team.name}</div>}
                </TableCell>
                <TableCell className="max-sm:hidden">
                  <time dateTime={ticket.updatedAt} title={formatDateTime(ticket.updatedAt)}>
                    {formatAgo(ticket.updatedAt)}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination meta={tickets.data.meta} setPage={setPage} />
    </div>
  );
}
