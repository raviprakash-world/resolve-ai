import {
  type AgentAnalytics,
  type AnalyticsOverview,
  CATEGORY_LABELS,
  type DeadlineCount,
  PRIORITY_LABELS,
  type SlaAnalytics,
  STATUS_LABELS,
  type TicketAnalytics,
} from '@resolveai/shared';
import type { ReactNode } from 'react';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDuration } from '@/features/sla/duration';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { localDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useReport } from './analytics-api';
import { Bar, BarList } from './bar-list';
import { TrendChart } from './trend-chart';

const PERIODS = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 365 days' };

export function AnalyticsPage() {
  const { can } = useWorkspace();
  const { params, setFilter } = useFilters();
  const period = params.get('period') ?? '30';
  const isCustom = period === 'custom';
  const to = (isCustom && params.get('to')) || localDay(0);
  const from =
    (isCustom && params.get('from')) || localDay(isCustom ? 29 : Number(period) - 1 || 0);
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const query = new URLSearchParams({ from, to, timeZone }).toString();

  return (
    <div className="max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Analytics</h1>
        <NativeSelect
          size="sm"
          aria-label="Period"
          value={period}
          onChange={(e) => setFilter('period', e.target.value)}
        >
          {Object.entries(PERIODS).map(([days, label]) => (
            <NativeSelectOption key={days} value={days}>
              {label}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="custom">Choose dates</NativeSelectOption>
        </NativeSelect>
        {isCustom && (
          <div className="flex items-center gap-2 text-sm">
            <Input
              type="date"
              aria-label="First day"
              value={from}
              max={to}
              onChange={(e) => setFilter('from', e.target.value)}
            />
            to
            <Input
              type="date"
              aria-label="Last day"
              value={to}
              min={from}
              onChange={(e) => setFilter('to', e.target.value)}
            />
          </div>
        )}
      </div>
      <Overview query={query} />
      <Tickets query={query} />
      <Deadlines query={query} />
      {can('analytics:agents') && <Agents query={query} />}
    </div>
  );
}

/** Loading, errors, and the old numbers while new ones are on their way. */
function Report<T>({
  report: { data, error, refetch, isPlaceholderData },
  children,
}: {
  report: {
    data: T | undefined;
    error: Error | null;
    refetch: () => unknown;
    isPlaceholderData: boolean;
  };
  children: (data: T) => ReactNode;
}) {
  if (error) return <QueryError error={error} retry={refetch} />;
  if (!data) return <ListSkeleton />;
  return <div className={cn(isPlaceholderData && 'opacity-60')}>{children(data)}</div>;
}

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);
const showPercent = (value: number | null) => (value === null ? 'None yet' : `${value}%`);
const showTime = (seconds: number | null) =>
  seconds === null ? 'None yet' : formatDuration(Math.round(seconds / 60)) || 'Under 1m';
const metShare = ({ met, missed }: DeadlineCount) => percent(met, met + missed);

function Overview({ query }: { query: string }) {
  const report = useReport('overview', query);
  return (
    <Report report={report}>
      {(data: AnalyticsOverview) => {
        const { ai, person, unanswered } = data.chats;
        const chats = ai + person + unanswered;
        return (
          <div className="grid gap-6">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
              <Tile label="New tickets" value={data.created.toLocaleString()} />
              <Tile label="Solved tickets" value={data.solved.toLocaleString()} />
              <Tile label="Open" value={data.open.toLocaleString()} note="Right now" />
              <Tile label="Pending" value={data.pending.toLocaleString()} note="Right now" />
              <Tile
                label="Time to first response"
                value={showTime(data.firstResponseSeconds)}
                note="On average"
              />
              <Tile
                label="Time to solve"
                value={showTime(data.resolutionSeconds)}
                note="On average, waiting included"
              />
              <Tile
                label="Chats solved by AI"
                value={showPercent(percent(ai, chats))}
                note="Without a person"
              />
              <Tile
                label="Helpful AI answers"
                value={showPercent(percent(data.ratings.helpful, data.ratings.total))}
                note={`Rated by customers: ${data.ratings.total.toLocaleString()}`}
              />
            </dl>
            <Panel title="Who deals with chats">
              {chats === 0 ? (
                <Empty>No chats in this period.</Empty>
              ) : (
                <BarList
                  label="Chats"
                  rows={[
                    { label: 'Solved by AI', count: ai },
                    { label: 'Taken by a person', count: person },
                    { label: 'Left without an answer', count: unanswered },
                  ]}
                />
              )}
            </Panel>
          </div>
        );
      }}
    </Report>
  );
}

function Tickets({ query }: { query: string }) {
  const report = useReport('tickets', query);
  /** In the order of the labels, with those that have no tickets. */
  const count = <K extends string>(labels: Record<K, string>, found: { key: K; count: number }[]) =>
    (Object.keys(labels) as K[]).map((key) => ({
      label: labels[key],
      count: found.find((f) => f.key === key)?.count ?? 0,
    }));
  return (
    <Report report={report}>
      {({ trend, byCategory, byPriority, byStatus }: TicketAnalytics) => {
        const created = byStatus.reduce((sum, s) => sum + s.count, 0);
        const categories = byCategory
          .map(({ key, count }) => ({ label: key ? CATEGORY_LABELS[key] : 'Not set', count }))
          .sort((a, b) => b.count - a.count);
        return (
          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title="New and solved tickets" className="lg:col-span-3">
              <TrendChart
                label="New and solved tickets over time"
                trend={trend}
                series={[
                  { label: 'New', value: (p) => p.created },
                  { label: 'Solved', value: (p) => p.solved },
                ]}
              />
            </Panel>
            {created === 0 ? (
              <Panel title="New tickets by kind" className="lg:col-span-3">
                <Empty>No new tickets in this period.</Empty>
              </Panel>
            ) : (
              <>
                <Panel title="New tickets by category">
                  <BarList label="By category" rows={categories} />
                </Panel>
                <Panel title="New tickets by priority">
                  <BarList
                    label="By priority"
                    rows={count(PRIORITY_LABELS, byPriority).toReversed()}
                  />
                </Panel>
                <Panel title="New tickets by status now">
                  <BarList label="By status" rows={count(STATUS_LABELS, byStatus)} />
                </Panel>
              </>
            )}
          </div>
        );
      }}
    </Report>
  );
}

function Deadlines({ query }: { query: string }) {
  const report = useReport('sla', query);
  return (
    <Panel title="Deadlines met">
      <Report report={report}>
        {({ response, resolution, trend }: SlaAnalytics) => {
          const all = {
            met: response.met + resolution.met,
            missed: response.missed + resolution.missed,
          };
          if (all.met + all.missed === 0) {
            return <Empty>No deadline was met or missed in this period.</Empty>;
          }
          return (
            <div className="space-y-6">
              <dl className="flex flex-wrap gap-x-10 gap-y-4">
                <Share label="All deadlines" of={all} />
                <Share label="First response" of={response} />
                <Share label="Solution" of={resolution} />
              </dl>
              <TrendChart
                label="Deadlines met over time"
                trend={trend}
                series={[{ label: 'Deadlines met', value: metShare }]}
                unit="%"
              />
            </div>
          );
        }}
      </Report>
    </Panel>
  );
}

function Agents({ query }: { query: string }) {
  const report = useReport('agents', query);
  return (
    <Panel title="People">
      <Report report={report}>
        {(people: AgentAnalytics[]) => {
          const most = Math.max(1, ...people.map((p) => p.solved));
          return (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="w-1/4">Solved</TableHead>
                  <TableHead>Time to solve</TableHead>
                  <TableHead>Solved in time</TableHead>
                  <TableHead>Replies</TableHead>
                  <TableHead>Active now</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {people.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.name} {!p.isActive && <Badge variant="secondary">Deactivated</Badge>}
                    </TableCell>
                    <TableCell>
                      {p.solved.toLocaleString()}
                      <Bar share={p.solved / most} />
                    </TableCell>
                    <TableCell>{showTime(p.resolutionSeconds)}</TableCell>
                    <TableCell>{showPercent(metShare(p.deadlines))}</TableCell>
                    <TableCell>{p.replies.toLocaleString()}</TableCell>
                    <TableCell>{p.activeTickets.toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          );
        }}
      </Report>
    </Panel>
  );
}

function Panel({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn('min-w-0 space-y-4 rounded-lg border bg-card p-5', className)}
    >
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: string }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

const Tile = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="bg-card p-5">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd>
      <span className="text-2xl font-semibold">{value}</span>
      {note && <span className="block text-xs text-muted-foreground">{note}</span>}
    </dd>
  </div>
);

const Share = ({ label, of }: { label: string; of: DeadlineCount }) => (
  <div>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd>
      <span className="text-2xl font-semibold">{showPercent(metShare(of))}</span>
      <span className="block text-xs text-muted-foreground">
        {of.met.toLocaleString()} met, {of.missed.toLocaleString()} missed
      </span>
    </dd>
  </div>
);
