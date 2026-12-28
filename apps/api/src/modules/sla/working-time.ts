import type { WorkingHours } from '@resolveai/shared';

/** Seconds of working time between two moments. Without hours every second counts. */
export function workingSeconds(hours: WorkingHours | null, from: Date, to: Date) {
  if (to <= from) return 0;
  if (!hours) return Math.floor((+to - +from) / 1000);
  let sum = 0;
  for (const [start, end] of openings(hours, from)) {
    if (start >= +to) break;
    sum += Math.max(0, Math.min(end, +to) - Math.max(start, +from));
  }
  return Math.floor(sum / 1000);
}

/** The moment when that much working time has passed. */
export function addWorkingSeconds(hours: WorkingHours | null, from: Date, seconds: number) {
  let left = seconds * 1000;
  if (!hours) return new Date(+from + left);
  for (const [start, end] of openings(hours, from)) {
    const begin = Math.max(start, +from);
    if (end <= begin) continue;
    if (begin + left <= end) return new Date(begin + left);
    left -= end - begin;
  }
  throw new Error('Unreachable: openings never end');
}

/** Translates between moments and what a clock on the wall shows in a time zone. */
export function wallClock(timeZone: string) {
  const format = new Intl.DateTimeFormat('en', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  /** What a clock on the wall shows, written as if it were UTC. */
  const wall = (at: number) => {
    const parts = Object.fromEntries(
      format.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
    );
    const { year, month, day, hour, minute, second } = parts as Record<string, number>;
    return Date.UTC(year!, month! - 1, day, hour, minute, second);
  };
  /** The reverse. The second step corrects days on which the clocks change. */
  const moment = (shown: number) => {
    const guess = shown - (wall(shown) - shown);
    return shown - (wall(guess) - guess);
  };
  return { wall, moment };
}

/** Start and end of each working day, from the day of `from` on. */
function* openings({ timeZone, days, from: opens, to: closes }: WorkingHours, from: Date) {
  const { wall, moment } = wallClock(timeZone);
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

  const first = new Date(wall(+from)).setUTCHours(0, 0, 0, 0);
  for (let day = first; ; day += 86_400_000) {
    if (!days.includes(new Date(day).getUTCDay() || 7)) continue;
    yield [moment(day + minutes(opens) * 60_000), moment(day + minutes(closes) * 60_000)] as const;
  }
}
