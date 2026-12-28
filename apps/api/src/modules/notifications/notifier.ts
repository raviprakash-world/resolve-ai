import { Inject, Injectable } from '@nestjs/common';
import {
  describeNotification,
  type NotificationKind,
  notificationSettingsSchema,
  type TicketStatus,
} from '@resolveai/shared';
import { JobQueue } from '../../common/job-queue.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { Live } from '../live/live.js';
import { MailService } from '../mail/mail.service.js';
import { notificationNames } from './notification-names.js';

interface EmailJob {
  organizationId: string;
  notificationId: string;
}

interface Recorded {
  id: string;
  memberId: string;
  byEmail: boolean;
}

/** Tells members what happened. `record` it with the change itself, and `deliver` after the commit. */
@Injectable()
export class Notifier extends JobQueue<EmailJob> {
  /** Longer than for other jobs: with five tries it survives 15 minutes without a mail server. */
  override retryDelay = 60_000;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    redis: RedisService,
    private readonly live: Live,
    private readonly mail: MailService,
  ) {
    super('notifications', env.REDIS_URL, redis);
  }

  /** `to` narrows down who hears of it: everyone who can see tickets. Nobody hears of their own doing. */
  async record(
    tx: Tx,
    { organizationId, memberId: actorId }: { organizationId: string; memberId: string | null },
    kind: NotificationKind,
    ticketId: string,
    to: Prisma.OrganizationMemberWhereInput,
    status?: TicketStatus,
  ): Promise<Recorded[]> {
    const members = await tx.organizationMember.findMany({
      where: {
        organizationId,
        isActive: true,
        role: { permissions: { some: { key: 'tickets:read' } } },
        AND: to,
        ...(actorId && { NOT: { id: actorId } }),
      },
      select: { id: true, notificationSettings: true },
    });
    const channels = new Map(
      members.map((m) => [m.id, notificationSettingsSchema.parse(m.notificationSettings)[kind]]),
    );
    const rows = await tx.notification.createManyAndReturn({
      data: members
        .filter((m) => channels.get(m.id) !== 'off')
        .map((m) => ({ organizationId, memberId: m.id, kind, ticketId, actorId, status })),
      select: { id: true, memberId: true },
    });
    return rows.map((row) => ({ ...row, byEmail: channels.get(row.memberId) === 'email' }));
  }

  async deliver(organizationId: string, recorded: Recorded[]) {
    this.live.notified(recorded.map((n) => n.memberId));
    await Promise.all(
      recorded
        .filter((n) => n.byEmail)
        .map((n) => this.enqueue({ organizationId, notificationId: n.id })),
    );
  }

  /**
   * Claims the email before sending it, so a job that runs twice sends once. If the process dies
   * in between, the email is lost, but the notification is still in the app.
   */
  protected async run({ organizationId, notificationId: id }: EmailJob) {
    const mark = (from: Date | null, emailedAt: Date | null) =>
      this.prisma.scoped('organization', organizationId, async (tx) => {
        const { count } = await tx.notification.updateMany({
          where: {
            id,
            organizationId,
            emailedAt: from,
            // Whoever has seen it in the app needs no email.
            readAt: null,
            member: { isActive: true },
            ticket: { deletedAt: null },
          },
          data: { emailedAt },
        });
        if (count === 0) return null;
        return tx.notification.findUniqueOrThrow({
          where: { id, organizationId },
          include: {
            ...notificationNames,
            member: { select: { user: { select: { email: true } }, organization: true } },
          },
        });
      });
    const now = new Date();
    const notification = await mark(null, now);
    if (!notification) return;
    const { ticket, member, actor, status } = notification;
    const text = describeNotification({
      kind: notification.kind as NotificationKind,
      by: actor?.user.name ?? ticket.customer.name,
      status,
    });
    const link = new URL(`/tickets/${ticket.id}?organization=${organizationId}`, this.env.WEB_URL);
    const isSent = await this.mail.deliver(
      member.user.email,
      `${text} [${member.organization.name} #${ticket.number}]`,
      [
        `${text}:`,
        ticket.subject,
        link.href,
        'You can choose which emails you get in your ResolveAI profile.',
      ],
    );
    if (!isSent) {
      await mark(now, null);
      throw new Error('The mail server did not accept the email');
    }
  }
}
