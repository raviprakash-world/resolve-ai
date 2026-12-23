import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { UpdateOrganization } from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { audit } from './audit.js';

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The creator becomes the first admin. */
  create(userId: string, name: string) {
    const id = randomUUID();
    return this.prisma.scoped('organization', id, async (tx) => {
      await tx.organization.create({ data: { id, name } });
      await tx.organizationMember.create({
        data: { organizationId: id, userId, roleKey: 'org_admin' },
      });
      await audit(tx, { organizationId: id, userId }, 'organization.created', id, { name });
      return { id, name };
    });
  }

  update(actor: Actor, changes: UpdateOrganization) {
    const id = actor.organizationId;
    return this.prisma.scoped('organization', id, async (tx) => {
      await tx.organization.update({ where: { id }, data: changes });
      await audit(tx, actor, 'organization.updated', id, changes);
    });
  }
}
