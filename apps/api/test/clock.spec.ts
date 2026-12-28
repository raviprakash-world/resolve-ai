import { DEFAULT_SLA_POLICY, type SlaPolicy, type WorkingHours } from '@resolveai/shared';
import { checkClock, moveClock, startClock } from '../src/modules/sla/clock.js';
import { addWorkingSeconds, workingSeconds } from '../src/modules/sla/working-time.js';

const HOUR = 3600;
const berlin: WorkingHours = {
  timeZone: 'Europe/Berlin',
  days: [1, 2, 3, 4, 5],
  from: '09:00',
  to: '17:00',
};
const add = (hours: WorkingHours | null, from: string, seconds: number) =>
  addWorkingSeconds(hours, new Date(from), seconds).toISOString();

describe('working time', () => {
  it.each([
    ['around the clock', null, '2026-12-25T22:00:00Z', 4, '2026-12-26T02:00:00.000Z'],
    ['within a day', berlin, '2026-12-28T09:00:00Z', 2, '2026-12-28T11:00:00.000Z'],
    ['until closing time', berlin, '2026-12-28T08:00:00Z', 8, '2026-12-28T16:00:00.000Z'],
    ['over the night', berlin, '2026-12-28T15:00:00Z', 2, '2026-12-29T09:00:00.000Z'],
    ['from before opening', berlin, '2026-12-28T02:00:00Z', 1, '2026-12-28T09:00:00.000Z'],
    ['over a weekend', berlin, '2026-12-25T15:30:00Z', 1, '2026-12-28T08:30:00.000Z'],
    // On 2026-03-29 clocks in Berlin go from UTC+1 to UTC+2.
    ['over the clock change', berlin, '2026-03-27T15:00:00Z', 2, '2026-03-30T08:00:00.000Z'],
    [
      'on the day of the change',
      { ...berlin, days: [7], from: '01:00', to: '05:00' },
      '2026-03-28T12:00:00Z',
      3,
      '2026-03-29T03:00:00.000Z',
    ],
    [
      'far from UTC',
      { ...berlin, timeZone: 'Pacific/Auckland' },
      // Monday 08:00 there is still Sunday in UTC.
      '2026-06-28T20:00:00Z',
      1,
      '2026-06-28T22:00:00.000Z',
    ],
  ])('adds hours %s', (_, hours, from, count, expected) => {
    expect(add(hours, from, count * HOUR)).toBe(expected);
    expect(workingSeconds(hours, new Date(from), new Date(expected))).toBe(count * HOUR);
  });
});

describe('the clock of a ticket', () => {
  const start = new Date('2026-12-28T10:00:00Z');
  const after = (hours: number) => new Date(+start + hours * HOUR * 1000);
  const policy = DEFAULT_SLA_POLICY; // medium: 2 and 24 hours; high: 0.5 and 8 hours
  type Ticket = Parameters<typeof moveClock>[0];
  const open = (p: SlaPolicy = policy) =>
    ({
      status: 'open',
      priority: 'medium',
      resolvedAt: null,
      firstResponseAt: null,
      responseDueAt: null,
      ...startClock(p, { priority: 'medium', firstResponseAt: null }, start),
    }) as Ticket & { dueAt: Date | null; slaCheckAt: Date | null };
  const move = (
    ticket: Ticket,
    hours: number,
    change: Parameters<typeof moveClock>[1],
    p: SlaPolicy = policy,
  ) => {
    const status = change.status ?? ticket.status;
    return {
      ...ticket,
      ...moveClock(ticket, change, p, after(hours)),
      status,
      priority: change.priority ?? ticket.priority,
      resolvedAt: status === 'resolved' ? after(hours) : null,
    } as ReturnType<typeof open>;
  };

  it('starts with both deadlines, or without any', () => {
    expect(open()).toMatchObject({
      responseDueAt: after(2),
      resolutionDueAt: after(24),
      dueAt: after(2),
      slaCheckAt: after(1.5),
    });
    expect(startClock({ ...policy, isEnabled: false }, open(), start)).toEqual({
      createdAt: start,
    });
  });

  it('goes on to the solution after the first response', () => {
    const answered = move(open(), 1, { isAnswered: true });
    expect(answered).toMatchObject({
      firstResponseAt: after(1),
      dueAt: after(24),
      slaCheckAt: after(18),
    });
    expect(move(answered, 3, { isAnswered: true }).firstResponseAt).toEqual(after(1));
  });

  it('pauses only the solution while waiting for the customer', () => {
    const paused = move(open(), 1, { status: 'pending_customer' });
    expect(paused).toMatchObject({ resolutionDueAt: null, dueAt: after(2), clockUsed: HOUR });
    const running = move(paused, 11, { status: 'in_progress' });
    expect(running.resolutionDueAt).toEqual(after(34));
    expect(move(running, 12, { status: 'pending_internal' }).resolutionDueAt).toEqual(after(34));
    expect(move(paused, 11, { status: 'resolved' })).toMatchObject({
      clockUsed: HOUR,
      dueAt: null,
      slaCheckAt: null,
    });
  });

  it('never hides that a ticket is late', () => {
    const paused = move(open(), 30, { status: 'pending_customer' });
    expect(paused.resolutionDueAt).toEqual(after(24));
    expect(move(paused, 40, { status: 'open' }).resolutionDueAt).toEqual(after(24));
    const solved = move(paused, 40, { status: 'resolved' });
    expect(+solved.resolvedAt!).toBeGreaterThan(+solved.resolutionDueAt!);
    expect(move(solved, 50, { status: 'open' }).resolutionDueAt).toEqual(after(24));
  });

  it('goes on where it stopped when a solved ticket is opened again', () => {
    const solved = move(open(), 4, { status: 'resolved' });
    expect(solved).toMatchObject({ firstResponseAt: after(4), resolutionDueAt: after(24) });
    expect(move(solved, 100, { status: 'open' })).toMatchObject({
      resolutionDueAt: after(120),
      clockUsed: 4 * HOUR,
    });
  });

  it('counts from the start when the priority changes', () => {
    expect(move(open(), 1, { priority: 'high' })).toMatchObject({
      responseDueAt: after(0.5),
      resolutionDueAt: after(8),
    });
    expect(move(open(), 10, { priority: 'high' }).resolutionDueAt).toEqual(after(8));
    const paused = move(open(), 1, { status: 'pending_customer' });
    expect(move(paused, 5, { priority: 'high' })).toMatchObject({
      resolutionDueAt: null,
      clockUsed: HOUR,
    });
  });

  it('keeps its deadlines when the policy changes', () => {
    const strict = structuredClone(policy);
    strict.targets.medium = { response: 1, resolution: 1 };
    expect(move(open(), 4, { status: 'resolved' }, strict).resolutionDueAt).toEqual(after(24));
    const paused = move(open(), 4, { status: 'pending_customer' }, strict);
    expect(move(paused, 5, { status: 'open' }, strict).resolutionDueAt).toEqual(after(25));
  });

  it.each([
    [1, [], after(1.5)],
    [1.5, [{ deadline: 'response', isMissed: false }], after(2)],
    [2, [{ deadline: 'response', isMissed: true }], after(18)],
    [
      25,
      [
        { deadline: 'response', isMissed: true },
        { deadline: 'resolution', isMissed: true },
      ],
      null,
    ],
  ])('after %d hours it raises %j', (hours, alerts, slaCheckAt) => {
    expect(checkClock(open(), null, after(hours))).toEqual({ alerts, slaCheckAt });
  });
});
