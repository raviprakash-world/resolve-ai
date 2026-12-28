import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ACTIVE_STATUSES,
  type Assignee,
  type AssignTicket,
  type CreateTicket,
  type ListAssignees,
  type ListTickets,
  nextStatuses,
  type Page,
  type Reply,
  STATUS_LABELS,
  type Ticket,
  type TicketActivityType,
  type TicketCategory,
  type TicketChange,
  type TicketClassification,
  type TicketSummary,
  type TimelineItem,
  type UpdateTicket,
} from '@resolveai/shared';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';
import { messagesInOrder, toChatMessage } from '../chat/chat-message.js';
import { Live } from '../live/live.js';
import { MailService } from '../mail/mail.service.js';
import { Notifier } from '../notifications/notifier.js';
import { audit } from '../organizations/audit.js';
import { loadPolicy, moveClock, recordResponse } from '../sla/clock.js';
import { openTicket } from './open-ticket.js';
import { recordActivity } from './release-tickets.js';
import { TicketClassifier } from './ticket-classifier.js';

const memberName = { select: { id: true, user: { select: { name: true } } } };
const summary = {
  customer: true,
  team: { select: { id: true, name: true } },
  assignee: memberName,
} satisfies Prisma.TicketInclude;
type TicketRow = Prisma.TicketGetPayload<{ include: typeof summary }>;

const ORDER = {
  updated: [{ updatedAt: 'desc' }, { id: 'desc' }],
  newest: [{ number: 'desc' }],
  oldest: [{ number: 'asc' }],
  priority: [{ priority: 'desc' }, { number: 'asc' }],
  due: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { number: 'asc' }],
} satisfies Record<ListTickets['sort'], Prisma.TicketOrderByWithRelationInput[]>;

/** What the system does without a person. */
const BY_ITSELF: Record<string, string | undefined> = {
  classified: 'AI',
  response_warning: 'ResolveAI',
  response_missed: 'ResolveAI',
  resolution_warning: 'ResolveAI',
  resolution_missed: 'ResolveAI',
};

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly classifier: TicketClassifier,
    private readonly notifier: Notifier,
    private readonly live: Live,
  ) {}

  list({ organizationId, memberId }: Actor, query: ListTickets): Promise<Page<TicketSummary>> {
    const { search, status, assignee, priority, category, teamId, customerId, sla } = query;
    const { page, pageSize } = query;
    const contains = { contains: search, mode: 'insensitive' as const };
    const number = search?.match(/^#?(\d{1,9})$/)?.[1];
    const { responseDueAt, resolutionDueAt } = this.prisma.ticket.fields;
    const missed: Prisma.TicketWhereInput[] = [
      { dueAt: { lt: new Date() } },
      { firstResponseAt: { gt: responseDueAt } },
      { resolvedAt: { gt: resolutionDueAt } },
    ];
    const where: Prisma.TicketWhereInput = {
      organizationId,
      deletedAt: null,
      priority,
      category,
      teamId,
      customerId,
      status: status === 'active' ? { in: [...ACTIVE_STATUSES] } : status,
      assigneeId: assignee === 'me' ? memberId : assignee === 'none' ? null : assignee,
      ...(sla === 'late' && { dueAt: { lt: new Date() } }),
      ...(sla === 'missed' && { AND: { OR: missed } }),
      ...(search && {
        OR: [
          { subject: contains },
          { description: contains },
          { customer: { OR: [{ name: contains }, { email: contains }] } },
          ...(number ? [{ number: Number(number) }] : []),
        ],
      }),
    };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.ticket.count({ where });
      const tickets = await tx.ticket.findMany({
        where,
        include: summary,
        orderBy: ORDER[query.sort],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { data: tickets.map(toSummary), meta: { page, pageSize, total } };
    });
  }

  get({ organizationId }: Actor, id: string): Promise<Ticket> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const ticket = await find(tx, organizationId, id);
      const where = { organizationId, ticketId: id };
      const comments = await tx.ticketComment.findMany({ where, include: { author: memberName } });
      const activities = await tx.ticketActivity.findMany({
        where,
        include: { actor: memberName },
      });
      const conversation = await tx.conversation.findFirst({
        where,
        include: { messages: messagesInOrder },
      });
      const timeline: TimelineItem[] = [
        ...comments.map((c) => ({
          kind: 'comment' as const,
          id: c.id,
          by: c.author.user.name,
          at: c.createdAt.toISOString(),
          body: c.body,
          isInternal: c.isInternal,
        })),
        ...activities.map((a) => ({
          kind: 'activity' as const,
          id: a.id,
          by: BY_ITSELF[a.type] ?? a.actor?.user.name ?? ticket.customer.name,
          at: a.createdAt.toISOString(),
          type: a.type as TicketActivityType,
          changes: a.changes as unknown as TicketChange[],
        })),
      ];
      const { name, email, phone, company, deletedAt } = ticket.customer;
      return {
        ...toSummary(ticket),
        description: ticket.description,
        resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
        firstResponseAt: ticket.firstResponseAt?.toISOString() ?? null,
        deadlines: ticket.responseDueAt && {
          responseDueAt: ticket.responseDueAt.toISOString(),
          resolutionDueAt: ticket.resolutionDueAt?.toISOString() ?? null,
        },
        customer: {
          id: ticket.customerId,
          name,
          email,
          phone,
          company,
          isDeleted: deletedAt !== null,
        },
        // IDs start with their time of creation, so they settle equal times.
        timeline: timeline.sort((a, b) => (a.at + a.id < b.at + b.id ? -1 : 1)),
        classification: ticket.classification as unknown as TicketClassification | null,
        conversation: conversation && conversation.messages.map(toChatMessage),
        conversationId: conversation?.id ?? null,
      };
    });
  }

  async create(actor: Actor, input: CreateTicket) {
    const { organizationId } = actor;
    const { ticket, news } = await this.prisma.scoped(
      'organization',
      organizationId,
      async (tx) => {
        const customer = await tx.customer.findFirst({
          where: { id: input.customerId, organizationId, deletedAt: null },
        });
        if (!customer) throw new NotFoundException('Customer not found');
        const ticket = await openTicket(tx, actor, input);
        const news = await this.notifier.record(tx, actor, 'ticket_created', ticket.id, {});
        return { ticket, news };
      },
    );
    await this.notifier.deliver(organizationId, news);
    const hasPriority = input.priority !== undefined;
    await this.classifier.enqueue({ organizationId, ticketId: ticket.id, hasPriority });
    return ticket;
  }

  async update(actor: Actor, id: string, input: UpdateTicket) {
    const { organizationId } = actor;
    const news = await this.prisma.scoped('organization', organizationId, async (tx) => {
      const ticket = await lockOpen(tx, organizationId, id);
      const { status } = input;
      const changesStatus = status !== undefined && status !== ticket.status;
      if (changesStatus && !nextStatuses(ticket.status).includes(status)) {
        throw new ConflictException({
          code: 'STATUS_NOT_ALLOWED',
          message: `A ticket cannot go from ${STATUS_LABELS[ticket.status]} to ${STATUS_LABELS[status]}`,
        });
      }

      const changes: TicketChange[] = [];
      for (const field of ['subject', 'status', 'priority', 'category', 'subcategory'] as const) {
        const to = input[field];
        if (to !== undefined && to !== ticket[field]) {
          changes.push({ field, from: ticket[field], to });
        }
      }
      if (input.description !== undefined && input.description !== ticket.description) {
        changes.push({ field: 'description' });
      }

      const data: Prisma.TicketUncheckedUpdateInput = { ...input };
      const now = new Date();
      if (changesStatus || (input.priority && input.priority !== ticket.priority)) {
        const policy = await loadPolicy(tx, organizationId);
        Object.assign(data, moveClock(ticket, input, policy, now));
      }
      if (changesStatus && status === 'resolved') data.resolvedAt = now;
      if (changesStatus && ticket.status === 'resolved' && status === 'open') {
        data.resolvedAt = null;
        // Whoever solved it may have been deactivated since.
        if (ticket.assignee && !ticket.assignee.isActive) {
          data.assigneeId = null;
          changes.push({ field: 'assignee', from: ticket.assignee.user.name, to: null });
        }
      }
      if (changes.length === 0) return [];
      await tx.ticket.update({ where: { id, organizationId }, data });
      await recordActivity(tx, actor, [id], 'updated', changes);
      const assigneeId = data.assigneeId === null ? null : ticket.assigneeId;
      if (!changesStatus || !assigneeId) return [];
      return this.notifier.record(tx, actor, 'ticket_status', id, { id: assigneeId }, status);
    });
    await this.notifier.deliver(organizationId, news);
  }

  /**
   * Locks in the order member, team, ticket, like deactivating a member and deleting a team, so
   * these never wait for each other in a circle.
   */
  async assign(actor: Actor, id: string, input: AssignTicket) {
    const { organizationId } = actor;
    const news = await this.prisma.scoped('organization', organizationId, async (tx) => {
      let { assigneeId } = input;
      if (input.auto) assigneeId = await this.leastBusy(tx, organizationId, id, input.teamId);
      const assignee = assigneeId ? await lockActiveMember(tx, organizationId, assigneeId) : null;

      const [team] = input.teamId
        ? await tx.$queryRaw<{ id: string; name: string }[]>`
            SELECT id, name FROM teams WHERE id = ${input.teamId}::uuid
            AND organization_id = ${organizationId}::uuid FOR KEY SHARE`
        : [];
      if (input.teamId && !team) throw new NotFoundException('Team not found');

      const ticket = await lockOpen(tx, organizationId, id);
      const changes: TicketChange[] = [];
      if (input.teamId !== undefined && input.teamId !== ticket.teamId) {
        changes.push({ field: 'team', from: ticket.team?.name ?? null, to: team?.name ?? null });
        // The old team's person does not keep a ticket that moves to another team.
        if (team && assigneeId === undefined && ticket.assigneeId) {
          const stays = await tx.teamMember.findFirst({
            where: { organizationId, teamId: team.id, memberId: ticket.assigneeId },
          });
          if (!stays) assigneeId = null;
        }
      }
      if (assigneeId !== undefined && assigneeId !== ticket.assigneeId) {
        const from = ticket.assignee?.user.name ?? null;
        changes.push({ field: 'assignee', from, to: assignee?.name ?? null });
        if (assigneeId) {
          await tx.ticketAssignment.create({ data: { organizationId, ticketId: id, assigneeId } });
        }
      }
      if (changes.length === 0) return [];
      await tx.ticket.update({
        where: { id, organizationId },
        data: { teamId: input.teamId, assigneeId },
      });
      await recordActivity(tx, actor, [id], input.auto ? 'auto_assigned' : 'updated', changes);
      if (!assigneeId || assigneeId === ticket.assigneeId) return [];
      return this.notifier.record(tx, actor, 'ticket_assigned', id, { id: assigneeId });
    });
    await this.notifier.deliver(organizationId, news);
  }

  async assignees({ organizationId }: Actor, query: ListAssignees): Promise<Assignee[]> {
    const people = await this.prisma.scoped('organization', organizationId, (tx) =>
      candidates(tx, organizationId, query, 20),
    );
    return people.map(({ isAway, ...person }) => ({
      ...person,
      availability: this.live.availability({ id: person.id, isAway }),
    }));
  }

  async reply(actor: Actor, id: string, { body, isInternal }: Reply) {
    const { organizationId, memberId } = actor;
    const { ticket, author, organization } = await this.prisma.scoped(
      'organization',
      organizationId,
      async (tx) => ({
        ticket: await lockOpen(tx, organizationId, id),
        author: await tx.organizationMember.findUniqueOrThrow({
          where: { id: memberId, organizationId },
          include: { user: true },
        }),
        organization: await tx.organization.findUniqueOrThrow({ where: { id: organizationId } }),
      }),
    );

    if (!isInternal) {
      const { email, deletedAt } = ticket.customer;
      if (!email || deletedAt) {
        throw new ConflictException({
          code: 'NO_EMAIL',
          message: 'This customer has no email address, so a reply cannot reach them',
        });
      }
      // Sent before it is stored: a stored reply that never left would mislead the whole team.
      const sent = await this.mail.deliver(
        email,
        `${ticket.subject} [${organization.name} #${ticket.number}]`,
        [
          body,
          `${author.user.name}\n${organization.name}`,
          'Please do not answer this email: we cannot receive answers here yet.',
        ],
      );
      if (!sent) {
        throw new BadGatewayException({
          code: 'MAIL_FAILED',
          message: 'The reply was not sent, because the mail server did not accept it. Try again',
        });
      }
    }

    await this.prisma.scoped('organization', organizationId, async (tx) => {
      if (!isInternal) await recordResponse(tx, organizationId, id, new Date());
      await tx.ticketComment.create({
        data: { organizationId, ticketId: id, authorId: memberId, body, isInternal },
      });
      await tx.ticket.update({ where: { id, organizationId }, data: { updatedAt: new Date() } });
    });
  }

  remove(actor: Actor, id: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const { count } = await tx.ticket.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Ticket not found');
      await audit(tx, actor, 'ticket.deleted', id);
    });
  }

  private async leastBusy(tx: Tx, organizationId: string, ticketId: string, team?: string | null) {
    const teamId = team ?? (await find(tx, organizationId, ticketId)).teamId;
    if (!teamId) {
      throw new ConflictException({
        code: 'NO_TEAM',
        message: 'Choose a team for the ticket first',
      });
    }
    // One at a time per team, or tickets that arrive together would all go to the same person.
    await tx.$queryRaw`
      SELECT id FROM teams WHERE id = ${teamId}::uuid
      AND organization_id = ${organizationId}::uuid FOR NO KEY UPDATE`;
    const [first] = await candidates(tx, organizationId, { search: '', teamId }, 1);
    if (!first) {
      throw new ConflictException({ code: 'NO_AGENT', message: 'This team has no active members' });
    }
    return first.id;
  }
}

/** Active members, those who are away last, then least busy first. Among equals, whoever has waited longest for a ticket. */
function candidates(
  tx: Tx,
  organizationId: string,
  { search, teamId }: ListAssignees,
  limit: number,
) {
  const inTeam = teamId
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM team_members tm WHERE tm.member_id = m.id
        AND tm.organization_id = m.organization_id AND tm.team_id = ${teamId}::uuid)`
    : Prisma.empty;
  return tx.$queryRaw<(Omit<Assignee, 'availability'> & { isAway: boolean })[]>`
    SELECT m.id, u.name, m.is_away AS "isAway",
      (SELECT count(*)::int FROM tickets t
        WHERE t.organization_id = m.organization_id AND t.assignee_id = m.id
        AND t.deleted_at IS NULL AND t.status NOT IN ('resolved', 'closed')) AS "activeTickets"
    FROM organization_members m JOIN users u ON u.id = m.user_id
    WHERE m.organization_id = ${organizationId}::uuid AND m.is_active
      AND strpos(lower(u.name), lower(${search})) > 0 ${inTeam}
    ORDER BY m.is_away, "activeTickets",
      (SELECT max(a.created_at) FROM ticket_assignments a
        WHERE a.organization_id = m.organization_id AND a.assignee_id = m.id) NULLS FIRST,
      u.name, m.id
    LIMIT ${limit}`;
}

/** The lock makes a simultaneous deactivation wait, so it also releases this ticket. */
async function lockActiveMember(tx: Tx, organizationId: string, id: string) {
  const [member] = await tx.$queryRaw<{ name: string }[]>`
    SELECT u.name FROM organization_members m JOIN users u ON u.id = m.user_id
    WHERE m.id = ${id}::uuid AND m.organization_id = ${organizationId}::uuid AND m.is_active
    FOR SHARE OF m`;
  if (!member) throw new NotFoundException('Active member not found');
  return member;
}

async function find(tx: Tx, organizationId: string, id: string) {
  const ticket = await tx.ticket.findFirst({
    where: { id, organizationId, deletedAt: null },
    include: { ...summary, assignee: { select: { ...memberName.select, isActive: true } } },
  });
  if (!ticket) throw new NotFoundException('Ticket not found');
  return ticket;
}

/** Locks the ticket, so the change that is recorded is the change that happened. */
async function lockOpen(tx: Tx, organizationId: string, id: string) {
  await tx.$queryRaw`
    SELECT id FROM tickets
    WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`;
  const ticket = await find(tx, organizationId, id);
  if (ticket.status === 'closed') {
    throw new ConflictException({
      code: 'TICKET_CLOSED',
      message: 'This ticket is closed. Create a new one instead',
    });
  }
  return ticket;
}

const toSummary = (t: TicketRow): TicketSummary => ({
  id: t.id,
  number: t.number,
  subject: t.subject,
  status: t.status,
  priority: t.priority,
  category: t.category as TicketCategory | null,
  subcategory: t.subcategory,
  customer: { id: t.customerId, name: t.customer.name },
  assignee: t.assignee && { id: t.assignee.id, name: t.assignee.user.name },
  team: t.team,
  dueAt: t.dueAt?.toISOString() ?? null,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});
