import { describeNotification } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FormError } from '@/components/form';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { formatDateTime } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { readNotifications, useNotifications } from './notifications-api';

export function NotificationsPage() {
  const { organizationId, socket } = useWorkspace();
  const { params, setFilter } = useFilters();
  const page = Number(params.get('page') ?? 1);
  const { data, error, refetch } = useNotifications(organizationId, page, socket);
  const readAll = useMutation({ mutationFn: () => readNotifications(organizationId) });
  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Notifications</h1>
        <Link to="/profile" className="text-sm underline">
          Choose what you get
        </Link>
        {!!data?.meta.unread && (
          <Button
            variant="outline"
            size="sm"
            disabled={readAll.isPending}
            onClick={() => readAll.mutate()}
          >
            Mark all as read
          </Button>
        )}
      </div>
      <FormError error={readAll.error} />
      {!data ? (
        error ? (
          <QueryError error={error} retry={refetch} />
        ) : (
          <ListSkeleton />
        )
      ) : data.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">
          Nothing yet. New tickets and changes to your tickets will show up here.
        </p>
      ) : (
        <ul aria-label="Notifications" className="divide-y rounded-lg border bg-card">
          {data.data.map((n) => (
            <li key={n.id} className="relative space-y-1 p-4 text-sm hover:bg-accent">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {!n.isRead && (
                  <span className="size-2 rounded-full bg-primary">
                    <span className="sr-only">Unread</span>
                  </span>
                )}
                <Link
                  to={`/tickets/${n.ticket.id}`}
                  // The link covers the whole row.
                  className={cn(
                    'break-words after:absolute after:inset-0',
                    !n.isRead && 'font-medium',
                  )}
                >
                  {describeNotification(n)}
                </Link>
                <time dateTime={n.at} className="ml-auto text-muted-foreground">
                  {formatDateTime(n.at)}
                </time>
              </div>
              <p className="truncate text-muted-foreground">
                #{n.ticket.number} {n.ticket.subject}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={data?.meta} setPage={(p) => setFilter('page', String(p))} />
    </div>
  );
}
