import { DEFAULT_SLA_POLICY, type SlaPolicy, type TicketStatus } from '@resolveai/shared';
import type { Tx } from '../../database/prisma.service.js';
import type { Ticket } from '../../generated/prisma/client.js';
import { addWorkingSeconds, workingSeconds } from './working-time.js';

type Hours = SlaPolicy['hours'];
type Deadlines = Pick<
  Ticket,
  | 'createdAt'
  | 'resolvedAt'
  | 'firstResponseAt'
  | 'responseDueAt'
  | 'resolutionTarget'
  | 'resolutionDueAt'
  | 'clockUsed'
  | 'clockSince'
>;
type Clock = Deadlines & Pick<Ticket, 'status' | 'priority'>;

/** The part of a target after which the team is warned. */
const WARN_AT = 0.75;

const isFinished = (status: TicketStatus) => status === 'resolved' || status === 'closed';
const isRunning = (status: TicketStatus) => !isFinished(status) && status !== 'pending_customer';

export const toPolicy = (stored: unknown) => (stored as SlaPolicy | null) ?? DEFAULT_SLA_POLICY;

export async function loadPolicy(tx: Tx, organizationId: string) {
  const { slaPolicy } = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
  return toPolicy(slaPolicy);
}

/** What to store with a new ticket. */
export function startClock(
  policy: SlaPolicy,
  { priority, firstResponseAt }: Pick<Ticket, 'priority' | 'firstResponseAt'>,
  createdAt: Date,
) {
  if (!policy.isEnabled) return { createdAt };
  const { response, resolution } = policy.targets[priority];
  const clock = {
    createdAt,
    resolvedAt: null,
    firstResponseAt,
    responseDueAt: addWorkingSeconds(policy.hours, createdAt, response * 60),
    resolutionTarget: resolution,
    resolutionDueAt: addWorkingSeconds(policy.hours, createdAt, resolution * 60),
    clockUsed: 0,
    clockSince: createdAt,
  };
  return { ...clock, ...summarize(clock, policy.hours) };
}

/**
 * What to store when a ticket gets another status or priority, or its first response. Finishing a
 * ticket counts as a response. The caller has locked the ticket.
 */
export function moveClock(
  ticket: Clock,
  change: { status?: TicketStatus; priority?: Ticket['priority']; isAnswered?: boolean },
  { targets, hours }: SlaPolicy,
  now: Date,
) {
  const { status = ticket.status, priority = ticket.priority, isAnswered = false } = change;
  const finishes = isFinished(status);
  const firstResponseAt = ticket.firstResponseAt ?? (isAnswered || finishes ? now : null);
  // Without a deadline from the start there is none later. What is finished stays as it was.
  if (!ticket.responseDueAt || (isFinished(ticket.status) && finishes)) return { firstResponseAt };

  const hasNewPriority = priority !== ticket.priority;
  const clock = { ...ticket, firstResponseAt, resolvedAt: finishes ? now : null };
  if (hasNewPriority) {
    clock.resolutionTarget = targets[priority].resolution;
    if (!firstResponseAt) {
      clock.responseDueAt = addWorkingSeconds(
        hours,
        ticket.createdAt,
        targets[priority].response * 60,
      );
    }
  }
  if (hasNewPriority || isRunning(status) !== isRunning(ticket.status) || finishes) {
    if (ticket.clockSince) clock.clockUsed += workingSeconds(hours, ticket.clockSince, now);
    clock.clockSince = isRunning(status) ? now : null;
    // Whoever is late stays late: a pause must not hide it.
    const { resolutionDueAt: due } = ticket;
    const isLate = due !== null && due < (ticket.resolvedAt ?? now);
    // Solving it in time leaves the deadline as it was.
    const isKept = isLate || (finishes && ticket.clockSince !== null);
    if (hasNewPriority || !isKept) {
      const left = clock.resolutionTarget! * 60 - clock.clockUsed;
      if (left < 0) clock.resolutionDueAt = new Date(+now + left * 1000);
      else if (status === 'pending_customer') clock.resolutionDueAt = null;
      else clock.resolutionDueAt = addWorkingSeconds(hours, now, left);
    }
  }
  const { responseDueAt, resolutionTarget, resolutionDueAt, clockUsed, clockSince } = clock;
  return {
    firstResponseAt,
    responseDueAt,
    resolutionTarget,
    resolutionDueAt,
    clockUsed,
    clockSince,
    ...summarize(clock, hours),
  };
}

/** The first response of a person to the customer. Locks the ticket. */
export async function recordResponse(tx: Tx, organizationId: string, id: string, now: Date) {
  await tx.$queryRaw`
    SELECT id FROM tickets
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`;
  const ticket = await tx.ticket.findUniqueOrThrow({ where: { id, organizationId } });
  if (ticket.firstResponseAt) return;
  const policy = await loadPolicy(tx, organizationId);
  await tx.ticket.update({
    where: { id, organizationId },
    data: moveClock(ticket, { isAnswered: true }, policy, now),
  });
}

const summarize = (clock: Deadlines, hours: Hours) => {
  const open = openDeadlines(clock, hours);
  return {
    dueAt: earliest(open.map((d) => d.dueAt)),
    slaCheckAt: earliest(open.flatMap((d) => [d.warnAt, d.dueAt])),
  };
};

/** Deadlines that somebody still has to meet. */
function openDeadlines(clock: Deadlines, hours: Hours) {
  const { responseDueAt, resolutionDueAt, resolutionTarget, clockSince, clockUsed } = clock;
  const open: { kind: 'response' | 'resolution'; warnAt: Date; dueAt: Date }[] = [];
  if (responseDueAt && !clock.firstResponseAt && !clock.resolvedAt) {
    const target = workingSeconds(hours, clock.createdAt, responseDueAt);
    const warnAt = addWorkingSeconds(hours, clock.createdAt, target * WARN_AT);
    open.push({ kind: 'response', warnAt, dueAt: responseDueAt });
  }
  if (resolutionDueAt && !clock.resolvedAt) {
    const left = Math.max(0, resolutionTarget! * 60 * WARN_AT - clockUsed);
    const warnAt = clockSince ? addWorkingSeconds(hours, clockSince, left) : resolutionDueAt;
    open.push({ kind: 'resolution', warnAt, dueAt: resolutionDueAt });
  }
  return open;
}

/** Which alerts have come due, and when to look again. */
export function checkClock(ticket: Deadlines, hours: Hours, now: Date) {
  const open = openDeadlines(ticket, hours);
  return {
    alerts: open
      .filter((d) => d.dueAt <= now || d.warnAt <= now)
      .map((d) => ({ deadline: d.kind, isMissed: d.dueAt <= now })),
    slaCheckAt: earliest(open.flatMap((d) => [d.warnAt, d.dueAt]).filter((at) => at > now)),
  };
}

const earliest = (dates: Date[]) =>
  dates.length ? new Date(Math.min(...dates.map(Number))) : null;
