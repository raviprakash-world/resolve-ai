import type { Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { recordActivity } from './release-tickets.js';

/** `memberId` is null when the customer opens the ticket in the chat. */
export async function openTicket(
  tx: Tx,
  by: { organizationId: string; memberId: string | null },
  input: Omit<
    Prisma.TicketUncheckedCreateInput,
    'organizationId' | 'number' | 'createdById' | 'comments' | 'activities' | 'assignments'
  >,
) {
  const { organizationId, memberId } = by;
  // Raising the counter also locks it, so two tickets cannot get the same number.
  const { lastTicketNumber: number } = await tx.organization.update({
    where: { id: organizationId },
    data: { lastTicketNumber: { increment: 1 } },
  });
  const { id } = await tx.ticket.create({
    data: { ...input, organizationId, number, createdById: memberId },
  });
  await recordActivity(tx, by, [id], 'created', []);
  return { id, number };
}
