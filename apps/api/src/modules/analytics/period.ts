import { type AnalyticsQuery, countDays } from '@resolveai/shared';
import { wallClock } from '../sla/working-time.js';

const DAY = 86_400_000;

/**
 * Cuts the period into days, or into weeks when it is long. The borders are computed here because
 * PostgreSQL does not know every name that browsers use for time zones, such as Asia/Calcutta.
 */
export function toPeriod({ from, to, timeZone }: AnalyticsQuery) {
  const { moment } = wallClock(timeZone);
  const count = countDays(from, to);
  const days = count <= 31 ? 1 : 7;
  const end = Date.parse(to) + DAY;
  // Counted from the end, so the newest point is never a part of a week that looks like a drop.
  const starts = Array.from({ length: Math.ceil(count / days) }, (_, i) =>
    Math.max(Date.parse(from), end - (i + 1) * days * DAY),
  ).reverse();
  return {
    days,
    dates: starts.map((start) => new Date(start).toISOString().slice(0, 10)),
    /** One per date, for width_bucket. */
    starts: starts.map((start) => new Date(moment(start)).toISOString()),
    start: new Date(moment(Date.parse(from))),
    end: new Date(moment(end)),
  };
}
