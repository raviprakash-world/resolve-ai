import type { Trend } from '@resolveai/shared';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDay } from '@/lib/dates';

interface Series<T> {
  label: string;
  /** Null: nothing to show for this point. */
  value: (point: T) => number | null;
}

const COLORS = ['var(--chart-1)', 'var(--chart-2)'];

/** Lines over time. The table below holds the same numbers, for those who cannot see the lines. */
export function TrendChart<T>({
  label,
  trend: { days, points },
  series,
  unit = '',
}: {
  label: string;
  trend: Trend<T>;
  series: Series<T>[];
  unit?: '%' | '';
}) {
  const show = (value: number | null) => (value === null ? 'None' : `${value}${unit}`);
  const name = (date: string) => (days === 1 ? formatDay(date) : `Week from ${formatDay(date)}`);
  return (
    <div className="space-y-3">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 text-sm">
          {series.map((s, i) => (
            <li key={s.label} className="flex items-center gap-2">
              <LineKey color={COLORS[i]!} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div role="group" aria-label={label} className="h-56 text-xs">
        <ResponsiveContainer>
          <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tickFormatter={formatDay}
              minTickGap={32}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <YAxis
              width={44}
              allowDecimals={false}
              domain={unit === '%' ? [0, 100] : [0, 'auto']}
              tickFormatter={show}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: 'var(--muted-foreground)' }}
              content={({ active, label: date }) => {
                const point = points.find((p) => p.date === date);
                if (!active || !point) return null;
                return (
                  <div className="space-y-1 rounded-md border bg-popover px-3 py-2 text-sm shadow-md">
                    <p className="text-muted-foreground">{name(point.date)}</p>
                    {series.map((s, i) => (
                      <p key={s.label} className="flex items-center gap-2">
                        <LineKey color={COLORS[i]!} />
                        <strong className="font-semibold">{show(s.value(point))}</strong>
                        <span className="text-muted-foreground">{s.label}</span>
                      </p>
                    ))}
                  </div>
                );
              }}
            />
            {series.map((s, i) => (
              <Line
                key={s.label}
                name={s.label}
                dataKey={s.value}
                stroke={COLORS[i]}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                connectNulls
                isAnimationActive={false}
                // A single point has no line.
                dot={
                  points.filter((p) => s.value(p) !== null).length === 1 && {
                    r: 4,
                    fill: COLORS[i],
                  }
                }
                activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">Show as table</summary>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{days === 1 ? 'Day' : 'Week from'}</TableHead>
              {series.map((s) => (
                <TableHead key={s.label}>{s.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {points.map((point) => (
              <TableRow key={point.date}>
                <TableCell>{formatDay(point.date)}</TableCell>
                {series.map((s) => (
                  <TableCell key={s.label} className="tabular-nums">
                    {show(s.value(point))}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </div>
  );
}

const LineKey = ({ color }: { color: string }) => (
  <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: color }} />
);
