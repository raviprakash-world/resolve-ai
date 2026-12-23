import { ACTIVE_STATUSES, type TicketActivityType, type TicketChange } from '@resolveai/shared';
import type { Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';

export async function recordActivity(
  tx: Tx,
  { organizationId, memberId }: { organizationId: string; memberId: string | null },
  ticketIds: string[],
  type: TicketActivityType,
  changes: TicketChange[],
) {
  await tx.ticketActivity.createMany({
    data: ticketIds.map((ticketId) => ({
      organizationId,
      ticketId,
      actorId: memberId,
      type,
      changes: changes as unknown as Prisma.InputJsonArray,
    })),
  });
}

/** Takes tickets away from a member who is deactivated, or from a team that is deleted. */
export async function releaseTickets(
  tx: Tx,
  actor: Actor,
  from: { assigneeId: string } | { teamId: string },
) {
  const { organizationId } = actor;
  if ('teamId' in from) {
    const team = await tx.team.findUniqueOrThrow({ where: { id: from.teamId, organizationId } });
    const tickets = await tx.ticket.updateManyAndReturn({
      where: { ...from, organizationId },
      data: { teamId: null },
      select: { id: true },
    });
    const change: TicketChange = { field: 'team', from: team.name, to: null };
    await recordActivity(
      tx,
      actor,
      tickets.map(({ id }) => id),
      'updated',
      [change],
    );
  } else {
    const member = await tx.organizationMember.findUniqueOrThrow({
      where: { id: from.assigneeId, organizationId },
      include: { user: true },
    });
    // Finished tickets keep the person who solved them.
    const tickets = await tx.ticket.updateManyAndReturn({
      where: { ...from, organizationId, status: { in: [...ACTIVE_STATUSES] } },
      data: { assigneeId: null },
      select: { id: true },
    });
    const change: TicketChange = { field: 'assignee', from: member.user.name, to: null };
    await recordActivity(
      tx,
      actor,
      tickets.map(({ id }) => id),
      'updated',
      [change],
    );
  }
}
