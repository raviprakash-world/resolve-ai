import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  type TicketActivityType,
  type TicketChange,
  type TimelineItem,
} from '@resolveai/shared';
import { formatDateTime } from '@/lib/dates';
import { cn } from '@/lib/utils';

export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol aria-label="History" className="space-y-4">
      {items.map((item) => (
        <li key={item.id}>
          {item.kind === 'comment' ? (
            <article
              className={cn('rounded-lg border p-4', item.isInternal ? 'bg-warning/10' : 'bg-card')}
            >
              <header className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold">{item.by}</span>
                <span className="text-muted-foreground">
                  {item.isInternal ? 'Internal note' : 'Reply to customer'} · <Time at={item.at} />
                </span>
              </header>
              <p className="break-words whitespace-pre-wrap">{item.body}</p>
            </article>
          ) : (
            <p className="px-4 text-sm break-words text-muted-foreground">
              {item.by} {describe(item)} · <Time at={item.at} />
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

const Time = ({ at }: { at: string }) => <time dateTime={at}>{formatDateTime(at)}</time>;

const ALERTS: Partial<Record<TicketActivityType, string>> = {
  response_warning: 'warned that the first response is due soon',
  response_missed: 'escalated the ticket: the first response is late',
  resolution_warning: 'warned that the solution is due soon',
  resolution_missed: 'escalated the ticket: the solution is late',
};

function describe({ type, changes }: Extract<TimelineItem, { kind: 'activity' }>) {
  if (type === 'created') return 'created the ticket';
  if (type === 'classified') return `set ${changes.map(describeResult).join(', ')}`;
  if (type in ALERTS) return ALERTS[type];
  const text = changes.map(describeChange).join(', ');
  return type === 'auto_assigned' ? `used automatic assignment: ${text}` : text;
}

const LABELS: Partial<Record<TicketChange['field'], Record<string, string>>> = {
  status: STATUS_LABELS,
  priority: PRIORITY_LABELS,
  category: CATEGORY_LABELS,
};

export function describeChange({ field, from, to }: TicketChange) {
  if (field === 'description') return 'changed the description';
  if (field === 'assignee') return to ? `assigned it to ${to}` : `took it away from ${from}`;
  if (field === 'team') return to ? `moved it to team ${to}` : `removed it from team ${from}`;
  return `changed ${field} from ${label(field, from)} to ${label(field, to)}`;
}

const label = (field: TicketChange['field'], value?: string | null) =>
  value ? (LABELS[field]?.[value] ?? value) : 'not set';

const describeResult = ({ field, to }: TicketChange) => `${field} to ${label(field, to)}`;

/** Whether the current value comes from the AI and not from a person. */
export const isSetByAi = (timeline: TimelineItem[], field: TicketChange['field']) =>
  timeline
    .filter((item) => item.kind === 'activity')
    .findLast(({ changes }) => changes.some((change) => change.field === field))?.type ===
  'classified';
