import { Inject, Injectable } from '@nestjs/common';
import { JobQueue } from '../../common/job-queue.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import { Notifier } from '../notifications/notifier.js';
import { checkClock, loadPolicy } from './clock.js';

/** shortcut: 500 alerts a minute, the rest a minute later. Raise it when tickets wait longer. */
const BATCH = 500;

/** Warns before a deadline, and escalates when it is missed. Each alert comes once per ticket. */
@Injectable()
export class SlaMonitor extends JobQueue<object> {
  override repeatEvery: number | undefined = 60_000;

  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    redis: RedisService,
    private readonly notifier: Notifier,
  ) {
    super('sla', env.REDIS_URL, redis);
  }

  async run() {
    const now = new Date();
    // The only look across organizations: it returns IDs, and nothing else.
    const due = await this.prisma.$queryRaw<{ organizationId: string; ticketId: string }[]>`
      SELECT organization_id AS "organizationId", ticket_id AS "ticketId"
      FROM due_sla_checks(${now}, ${BATCH}::int)`;
    for (const { organizationId, ticketId } of due) {
      try {
        await this.check(organizationId, ticketId, now);
      } catch (err) {
        // The others must not wait for this one. It is tried again in a minute.
        this.logger.error(`Could not check ticket ${ticketId}: ${(err as Error).message}`);
      }
    }
  }

  private async check(organizationId: string, id: string, now: Date) {
    const news = await this.prisma.scoped('organization', organizationId, async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM tickets
        WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`;
      const ticket = await tx.ticket.findFirst({
        where: { id, organizationId, deletedAt: null, slaCheckAt: { lte: now } },
      });
      if (!ticket) return []; // changed, or checked by another run
      const { hours } = await loadPolicy(tx, organizationId);
      const { alerts, slaCheckAt } = checkClock(ticket, hours, now);
      await tx.ticket.update({ where: { id, organizationId }, data: { slaCheckAt } });

      const news = [];
      for (const { deadline, isMissed } of alerts) {
        const type = `${deadline}_${isMissed ? 'missed' : 'warning'}`;
        // A unique index stops a second alert of the same type.
        const { count } = await tx.ticketActivity.createMany({
          data: { organizationId, ticketId: id, type, changes: [] },
          skipDuplicates: true,
        });
        if (count === 0) continue;
        const managers = { roleKey: { in: ['org_admin', 'support_manager'] } };
        const assignee = ticket.assigneeId ? { id: ticket.assigneeId } : null;
        news.push(
          ...(await this.notifier.record(
            tx,
            { organizationId, memberId: null },
            isMissed ? 'sla_missed' : 'sla_warning',
            id,
            !assignee ? managers : isMissed ? { OR: [managers, assignee] } : assignee,
          )),
        );
      }
      return news;
    });
    await this.notifier.deliver(organizationId, news);
  }
}
