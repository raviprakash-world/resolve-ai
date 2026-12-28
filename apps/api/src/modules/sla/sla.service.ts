import { Injectable } from '@nestjs/common';
import { ACTIVE_STATUSES, type SlaPolicy } from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { audit } from '../organizations/audit.js';
import { loadPolicy } from './clock.js';

@Injectable()
export class SlaService {
  constructor(private readonly prisma: PrismaService) {}

  get({ organizationId }: Actor) {
    return this.prisma.scoped('organization', organizationId, (tx) =>
      loadPolicy(tx, organizationId),
    );
  }

  /** For new tickets. Open ones keep their deadlines, or a stricter policy would make many late at once. */
  async update(actor: Actor, policy: SlaPolicy) {
    const { organizationId } = actor;
    await this.prisma.scoped('organization', organizationId, async (tx) => {
      await tx.organization.update({ where: { id: organizationId }, data: { slaPolicy: policy } });
      if (!policy.isEnabled) {
        await tx.ticket.updateMany({
          where: { organizationId, status: { in: [...ACTIVE_STATUSES] } },
          data: { responseDueAt: null, resolutionDueAt: null, dueAt: null, slaCheckAt: null },
        });
      }
      await audit(tx, actor, 'organization.sla_updated', organizationId, policy);
    });
  }
}
