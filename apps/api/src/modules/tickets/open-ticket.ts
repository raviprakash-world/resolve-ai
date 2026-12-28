import type { TicketPriority } from '@resolveai/shared';
import type { Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { startClock, toPolicy } from '../sla/clock.js';
import { recordActivity } from './release-tickets.js';

/** `memberId` is null when the customer opens the ticket in the chat. */
export async function openTicket(
  tx: Tx,
  by: { organizationId: string; memberId: string | null },
  input: Omit<
    Prisma.TicketUncheckedCreateInput,
    | 'organizationId'
    | 'number'
    | 'createdById'
    | 'comments'
    | 'activities'
    | 'assignments'
    | 'priority'
    | 'firstResponseAt'
  > & { priority?: TicketPriority; firstResponseAt?: Date | null },
) {
  const { organizationId, memberId } = by;
  // Raising the counter also locks it, so two tickets cannot get the same number.
  const { lastTicketNumber: number, slaPolicy } = await tx.organization.update({
    where: { id: organizationId },
    data: { lastTicketNumber: { increment: 1 } },
  });
  const { priority = 'medium', firstResponseAt = null } = input;
  const clock = startClock(toPolicy(slaPolicy), { priority, firstResponseAt }, new Date());
  const { id } = await tx.ticket.create({
    data: { ...input, ...clock, organizationId, number, createdById: memberId },
  });
  await recordActivity(tx, by, [id], 'created', []);
  return { id, number };
}
