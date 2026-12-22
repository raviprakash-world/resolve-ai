import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Team } from '@resolveai/shared';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { audit } from '../organizations/audit.js';
import { releaseTickets } from '../tickets/release-tickets.js';

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  list({ organizationId }: Actor): Promise<Team[]> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const teams = await tx.team.findMany({
        where: { organizationId },
        include: { members: { include: { member: { include: { user: true } } } } },
        orderBy: { name: 'asc' },
      });
      return teams.map((team) => ({
        id: team.id,
        name: team.name,
        members: team.members
          .map(({ member }) => ({ id: member.id, name: member.user.name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }));
    });
  }

  create(actor: Actor, name: string) {
    const { organizationId } = actor;
    return this.prisma
      .scoped('organization', organizationId, async (tx) => {
        const team = await tx.team.create({ data: { organizationId, name } });
        await audit(tx, actor, 'team.created', team.id, { name });
        return { id: team.id };
      })
      .catch(nameTaken);
  }

  rename(actor: Actor, id: string, name: string) {
    const { organizationId } = actor;
    return this.prisma
      .scoped('organization', organizationId, async (tx) => {
        const { count } = await tx.team.updateMany({
          where: { id, organizationId },
          data: { name },
        });
        if (count === 0) throw new NotFoundException('Team not found');
        await audit(tx, actor, 'team.renamed', id, { name });
      })
      .catch(nameTaken);
  }

  remove(actor: Actor, id: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      // The lock makes a simultaneous assignment to this team wait, and then not find it.
      const [team] = await tx.$queryRaw<unknown[]>`
        SELECT id FROM teams
        WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`;
      if (!team) throw new NotFoundException('Team not found');
      await releaseTickets(tx, actor, { teamId: id });
      await tx.team.delete({ where: { id, organizationId } });
      await audit(tx, actor, 'team.deleted', id);
    });
  }

  addMember(actor: Actor, teamId: string, memberId: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const team = await tx.team.findFirst({ where: { id: teamId, organizationId } });
      // The lock makes a simultaneous deactivation wait, so it also removes this new row.
      const [member] = await tx.$queryRaw<unknown[]>`
        SELECT id FROM organization_members
        WHERE id = ${memberId}::uuid AND organization_id = ${organizationId}::uuid AND is_active
        FOR UPDATE`;
      if (!team || !member) throw new NotFoundException('Team or active member not found');
      const { count } = await tx.teamMember.createMany({
        data: [{ organizationId, teamId, memberId }],
        skipDuplicates: true,
      });
      if (count) await audit(tx, actor, 'team.member_added', teamId, { memberId });
    });
  }

  removeMember(actor: Actor, teamId: string, memberId: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const { count } = await tx.teamMember.deleteMany({
        where: { organizationId, teamId, memberId },
      });
      if (count) await audit(tx, actor, 'team.member_removed', teamId, { memberId });
    });
  }
}

function nameTaken(err: unknown): never {
  if (!isUniqueViolation(err)) throw err;
  throw new ConflictException({ code: 'NAME_TAKEN', message: 'A team with this name exists' });
}
