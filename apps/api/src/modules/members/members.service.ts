import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ListMembers, Member, Page, Role, UpdateMember } from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';
import { audit } from '../organizations/audit.js';
import { releaseTickets } from '../tickets/release-tickets.js';

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  list({ organizationId }: Actor, { search, page, pageSize }: ListMembers): Promise<Page<Member>> {
    const contains = { contains: search, mode: 'insensitive' as const };
    const where: Prisma.OrganizationMemberWhereInput = {
      organizationId,
      ...(search && { user: { OR: [{ name: contains }, { email: contains }] } }),
    };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.organizationMember.count({ where });
      const members = await tx.organizationMember.findMany({
        where,
        include: { user: { select: { name: true, email: true } } },
        orderBy: [{ isActive: 'desc' }, { user: { name: 'asc' } }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        data: members.map((m) => ({
          id: m.id,
          name: m.user.name,
          email: m.user.email,
          role: m.roleKey as Role,
          title: m.title,
          isActive: m.isActive,
        })),
        meta: { page, pageSize, total },
      };
    });
  }

  update(actor: Actor, id: string, { role, title, isActive }: UpdateMember) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      // Locks the organization, so two admins cannot remove each other at the same moment.
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`;
      const { count } = await tx.organizationMember.updateMany({
        where: { id, organizationId },
        data: { roleKey: role, title, isActive },
      });
      if (count === 0) throw new NotFoundException('Member not found');

      const admins = await tx.organizationMember.count({
        where: { organizationId, roleKey: 'org_admin', isActive: true },
      });
      if (admins === 0) {
        throw new ConflictException({
          code: 'LAST_ADMIN',
          message: 'An organization needs at least one active admin',
        });
      }
      if (isActive === false) {
        await tx.teamMember.deleteMany({ where: { organizationId, memberId: id } });
        await releaseTickets(tx, actor, { assigneeId: id });
      }
      await audit(tx, actor, 'member.updated', id, { role, title, isActive });
    });
  }
}
