const withTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export const formatDateTime = (iso: string) => withTime.format(new Date(iso));

/** "5 minutes ago", up to a week; after that the date. */
export function formatAgo(iso: string, now = Date.now()) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (minutes > -60) return relative.format(Math.min(minutes, 0), 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  if (minutes > -60 * 24 * 7) return relative.format(Math.round(minutes / 60 / 24), 'day');
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

/** "in 2 hours" or "5 minutes ago", for deadlines. */
export function formatDistance(iso: string, now: number) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  if (Math.abs(minutes) < 60 * 48) return relative.format(Math.round(minutes / 60), 'hour');
  return relative.format(Math.round(minutes / 60 / 24), 'day');
}

const dayOnly = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
/** A date without a time, such as "2026-12-28", which is the same day everywhere. */
export const formatDay = (date: string) => dayOnly.format(new Date(date));

/** That many days ago, as "2026-12-28", where the viewer is. */
export function localDay(daysAgo: number) {
  const now = new Date();
  // Swedish dates look like that.
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).toLocaleDateString(
    'sv-SE',
  );
}
