import { Inject, Injectable } from '@nestjs/common';
import {
  type TicketChange,
  type TicketClassification,
  ticketCategorySchema,
  ticketPrioritySchema,
} from '@resolveai/shared';
import { JobQueue } from '../../common/job-queue.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import { Prisma, type Ticket } from '../../generated/prisma/client.js';
import { AiClient } from '../ai/ai.client.js';
import { loadPolicy, moveClock } from '../sla/clock.js';
import { recordActivity } from './release-tickets.js';

interface ClassifyJob {
  organizationId: string;
  ticketId: string;
  /** Someone chose the priority while creating the ticket. */
  hasPriority: boolean;
}

/** Fills in what nobody has chosen. If the AI fails for good, the ticket just stays as it is. */
@Injectable()
export class TicketClassifier extends JobQueue<ClassifyJob> {
  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    redis: RedisService,
    private readonly ai: AiClient,
  ) {
    super('tickets', env.REDIS_URL, redis);
  }

  protected async run({ organizationId, ticketId, hasPriority }: ClassifyJob) {
    const where = {
      id: ticketId,
      organizationId,
      deletedAt: null,
      status: { not: 'closed' as const },
      classification: { equals: Prisma.DbNull },
    };
    const [ticket, teams] = await this.prisma.scoped('organization', organizationId, async (tx) => [
      await tx.ticket.findFirst({ where, include: { conversation: true } }),
      await tx.team.findMany({ where: { organizationId }, take: 200, orderBy: { name: 'asc' } }),
    ]);
    if (!ticket) return;

    const summary = ticket.conversation?.summary;
    const found: TicketClassification = await this.ai.classify({
      subject: ticket.subject,
      description: ticket.description + (summary ? `\n\nThe chat before: ${summary}` : ''),
      categories: ticketCategorySchema.options,
      priorities: ticketPrioritySchema.options,
      teams: teams.map((team) => team.name),
    });

    await this.prisma.scoped('organization', organizationId, async (tx) => {
      // Locks the ticket, and finds nothing if another run was faster.
      const [current] = await tx.ticket.updateManyAndReturn({
        where,
        data: { classification: found as unknown as Prisma.InputJsonObject },
      });
      if (!current) return;
      const updates = await tx.ticketActivity.findMany({
        where: { organizationId, ticketId, type: 'updated' },
      });
      const touched = new Set(
        updates.flatMap((u) => (u.changes as unknown as TicketChange[]).map((c) => c.field)),
      );

      const data: Partial<Pick<Ticket, 'category' | 'subcategory' | 'priority'>> = {};
      if (found.priority && !hasPriority && !touched.has('priority')) {
        data.priority = found.priority;
      }
      if (found.category && !current.category && !touched.has('category')) {
        data.category = found.category;
        if (found.subcategory && !current.subcategory && !touched.has('subcategory')) {
          data.subcategory = found.subcategory;
        }
      }
      const changes = Object.entries(data).map(
        // "from" is empty even for the priority: its first value was only a default.
        ([field, to]) => ({ field, from: null, to }) as TicketChange,
      );
      if (changes.length === 0) return;
      const { priority } = data;
      const policy = await loadPolicy(tx, organizationId);
      const clock = priority && moveClock(current, { priority }, policy, new Date());
      await tx.ticket.update({
        where: { id: ticketId, organizationId },
        data: { ...data, ...clock },
      });
      await recordActivity(
        tx,
        { organizationId, memberId: null },
        [ticketId],
        'classified',
        changes,
      );
    });
  }
}
