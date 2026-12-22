import type { Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

/** Call it in the transaction of the change itself, so neither can exist without the other. */
export async function audit(
  tx: Tx,
  actor: { organizationId: string; userId: string },
  action: string,
  targetId?: string,
  data?: Prisma.InputJsonObject,
) {
  const { organizationId, userId } = actor;
  await tx.auditLog.create({
    data: { organizationId, actorUserId: userId, action, targetId, data },
  });
}
