import { Injectable } from '@nestjs/common';
import type {
  AgentAnalytics,
  AnalyticsOverview,
  AnalyticsQuery,
  SlaAnalytics,
  TicketAnalytics,
  TicketCategory,
} from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { toPeriod } from './period.js';

/** Counted from the tickets and chats themselves, each time. Deleted tickets never count. */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  overview({ organizationId }: Actor, query: AnalyticsQuery): Promise<AnalyticsOverview> {
    const { start, end } = toPeriod(query);
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const [tickets] = await tx.$queryRaw<Omit<AnalyticsOverview, 'ratings' | 'chats'>[]>`
        SELECT
          (count(*) FILTER (WHERE created_at >= ${start} AND created_at < ${end}))::int AS created,
          (count(*) FILTER (WHERE resolved_at >= ${start} AND resolved_at < ${end}))::int AS solved,
          (count(*) FILTER (WHERE status IN ('open', 'in_progress')))::int AS open,
          (count(*) FILTER (WHERE status IN ('pending_customer', 'pending_internal')))::int
            AS pending,
          (extract(epoch FROM avg(first_response_at - created_at)
            FILTER (WHERE first_response_at >= ${start} AND first_response_at < ${end})))::float8
            AS "firstResponseSeconds",
          (extract(epoch FROM avg(resolved_at - created_at)
            FILTER (WHERE resolved_at >= ${start} AND resolved_at < ${end})))::float8
            AS "resolutionSeconds"
        FROM tickets WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL`;
      const [ratings] = await tx.$queryRaw<AnalyticsOverview['ratings'][]>`
        SELECT (count(*) FILTER (WHERE helpful))::int AS helpful, count(helpful)::int AS total
        FROM chat_messages
        WHERE organization_id = ${organizationId}::uuid AND role = 'assistant'
          AND created_at >= ${start} AND created_at < ${end}`;
      const [chats] = await tx.$queryRaw<AnalyticsOverview['chats'][]>`
        SELECT (count(*) FILTER (WHERE by_person))::int AS person,
          (count(*) FILTER (WHERE NOT by_person AND needs_person))::int AS unanswered,
          (count(*) FILTER (WHERE NOT by_person AND NOT needs_person))::int AS ai
        FROM (
          SELECT c.ticket_id IS NOT NULL OR bool_or(m.role = 'agent') AS by_person,
            -- What the AI said last.
            coalesce((array_agg(m.needs_person ORDER BY m.created_at DESC)
              FILTER (WHERE m.role = 'assistant'))[1], true) AS needs_person
          FROM conversations c JOIN chat_messages m
            ON m.conversation_id = c.id AND m.organization_id = c.organization_id
          WHERE c.organization_id = ${organizationId}::uuid
            AND c.created_at >= ${start} AND c.created_at < ${end}
          GROUP BY c.id, c.ticket_id
        ) chats`;
      return { ...tickets!, ratings: ratings!, chats: chats! };
    });
  }

  tickets({ organizationId }: Actor, query: AnalyticsQuery): Promise<TicketAnalytics> {
    const { days, dates, starts, start, end } = toPeriod(query);
    const createdAt = { gte: start, lt: end };
    const where = { organizationId, deletedAt: null, createdAt };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const rows = await tx.$queryRaw<{ point: number; created: number; solved: number }[]>`
        SELECT width_bucket(at, ${starts}::timestamptz[]) AS point,
          sum(created)::int AS created, sum(solved)::int AS solved
        FROM (
          SELECT created_at AS at, 1 AS created, 0 AS solved FROM tickets
            WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
          UNION ALL
          SELECT resolved_at, 0, 1 FROM tickets
            WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
        ) events
        WHERE at >= ${start} AND at < ${end} GROUP BY 1`;
      const byCategory = await tx.ticket.groupBy({ by: ['category'], where, _count: true });
      const byPriority = await tx.ticket.groupBy({ by: ['priority'], where, _count: true });
      const byStatus = await tx.ticket.groupBy({ by: ['status'], where, _count: true });
      return {
        trend: { days, points: fill(dates, rows, { created: 0, solved: 0 }) },
        byCategory: byCategory.map((r) => ({
          key: r.category as TicketCategory | null,
          count: r._count,
        })),
        byPriority: byPriority.map((r) => ({ key: r.priority, count: r._count })),
        byStatus: byStatus.map((r) => ({ key: r.status, count: r._count })),
      };
    });
  }

  sla({ organizationId }: Actor, query: AnalyticsQuery): Promise<SlaAnalytics> {
    const { days, dates, starts, start, end } = toPeriod(query);
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const rows = await tx.$queryRaw<
        { point: number; kind: 'response' | 'resolution'; met: number; missed: number }[]
      >`
        SELECT width_bucket(at, ${starts}::timestamptz[]) AS point, kind,
          (count(*) FILTER (WHERE is_met))::int AS met,
          (count(*) FILTER (WHERE NOT is_met))::int AS missed
        FROM (
          -- least() ignores nulls: when it was met, or else when it passed.
          SELECT kind, least(met_at, due_at) AS at, met_at IS NOT NULL AND met_at <= due_at AS is_met
          FROM (
            SELECT 'response' AS kind, first_response_at AS met_at, response_due_at AS due_at
              FROM tickets WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
            UNION ALL
            SELECT 'resolution', resolved_at, resolution_due_at
              FROM tickets WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
          ) deadlines
          WHERE due_at IS NOT NULL AND (met_at IS NOT NULL OR due_at < now())
        ) outcomes
        WHERE at >= ${start} AND at < ${end} GROUP BY 1, 2`;
      const sum = (some: typeof rows) => ({
        met: some.reduce((n, r) => n + r.met, 0),
        missed: some.reduce((n, r) => n + r.missed, 0),
      });
      const points = dates.map((_, i) => ({
        point: i + 1,
        ...sum(rows.filter((r) => r.point === i + 1)),
      }));
      return {
        response: sum(rows.filter((r) => r.kind === 'response')),
        resolution: sum(rows.filter((r) => r.kind === 'resolution')),
        trend: { days, points: fill(dates, points, { met: 0, missed: 0 }) },
      };
    });
  }

  /** shortcut: the 100 with the most solved tickets. Add pages when a team is larger. */
  async agents({ organizationId }: Actor, query: AnalyticsQuery): Promise<AgentAnalytics[]> {
    const { start, end } = toPeriod(query);
    const rows = await this.prisma.scoped(
      'organization',
      organizationId,
      (tx) => tx.$queryRaw<(Omit<AgentAnalytics, 'deadlines'> & AgentAnalytics['deadlines'])[]>`
        WITH work AS (
          SELECT assignee_id AS id,
            count(*) FILTER (WHERE is_solved) AS solved,
            extract(epoch FROM avg(resolved_at - created_at) FILTER (WHERE is_solved)) AS seconds,
            count(*) FILTER (WHERE is_solved AND resolved_at <= resolution_due_at) AS met,
            count(*) FILTER (WHERE is_solved AND resolved_at > resolution_due_at) AS missed,
            count(*) FILTER (WHERE status NOT IN ('resolved', 'closed')) AS active
          FROM (
            SELECT *, coalesce(resolved_at >= ${start} AND resolved_at < ${end}, false) AS is_solved
            FROM tickets WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
          ) t GROUP BY assignee_id
        ), written AS (
          SELECT id, count(*) AS replies FROM (
            SELECT author_id AS id FROM ticket_comments
              WHERE organization_id = ${organizationId}::uuid AND NOT is_internal
              AND created_at >= ${start} AND created_at < ${end}
            UNION ALL
            SELECT author_id FROM chat_messages
              WHERE organization_id = ${organizationId}::uuid AND role = 'agent'
              AND created_at >= ${start} AND created_at < ${end}
          ) messages GROUP BY id
        )
        SELECT m.id, u.name, m.is_active AS "isActive", coalesce(solved, 0)::int AS solved,
          seconds::float8 AS "resolutionSeconds", coalesce(met, 0)::int AS met,
          coalesce(missed, 0)::int AS missed, coalesce(replies, 0)::int AS replies,
          coalesce(active, 0)::int AS "activeTickets"
        FROM organization_members m JOIN users u ON u.id = m.user_id
          LEFT JOIN work ON work.id = m.id LEFT JOIN written ON written.id = m.id
        WHERE m.organization_id = ${organizationId}::uuid
          AND (m.is_active OR solved > 0 OR replies > 0)
        ORDER BY solved DESC NULLS LAST, replies DESC NULLS LAST, u.name, m.id LIMIT 100`,
    );
    return rows.map(({ met, missed, ...row }) => ({ ...row, deadlines: { met, missed } }));
  }
}

/** Days on which nothing happened are missing in the rows, but not in a chart. */
function fill<T extends object>(dates: string[], rows: ({ point: number } & T)[], empty: T) {
  const found = new Map(rows.map(({ point, ...row }) => [point, row]));
  return dates.map((date, i) => ({ date, ...empty, ...found.get(i + 1) }));
}
