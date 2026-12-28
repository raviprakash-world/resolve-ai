import type { Ticket } from '@resolveai/shared';
import { useNow } from '@/hooks/use-now';
import { formatDateTime, formatDistance } from '@/lib/dates';

/** One deadline that is still to be met. */
export function Due({ at }: { at: string }) {
  const now = useNow();
  const isLate = Date.parse(at) < now;
  return (
    <time
      dateTime={at}
      title={formatDateTime(at)}
      className={isLate ? 'font-medium text-destructive' : 'text-muted-foreground'}
    >
      {isLate ? 'Late, was due' : 'Due'} {formatDistance(at, now)}
    </time>
  );
}

export function Deadlines({
  ticket: { deadlines, firstResponseAt, resolvedAt },
}: {
  ticket: Pick<Ticket, 'deadlines' | 'firstResponseAt' | 'resolvedAt'>;
}) {
  if (!deadlines) return null;
  return (
    <dl className="space-y-1">
      <Row label="First response" dueAt={deadlines.responseDueAt} metAt={firstResponseAt} />
      <Row label="Solution" dueAt={deadlines.resolutionDueAt} metAt={resolvedAt} />
    </dl>
  );
}

function Row({
  label,
  dueAt,
  metAt,
}: {
  label: string;
  dueAt: string | null;
  metAt: string | null;
}) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt>{label}:</dt>
      <dd>
        {metAt ? (
          !dueAt || metAt <= dueAt ? (
            'In time'
          ) : (
            <span className="text-destructive">Too late</span>
          )
        ) : dueAt ? (
          <Due at={dueAt} />
        ) : (
          <span className="text-muted-foreground">Paused, waiting for the customer</span>
        )}
      </dd>
    </div>
  );
}
