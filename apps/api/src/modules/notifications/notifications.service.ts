import { Injectable } from '@nestjs/common';
import {
  type ListNotifications,
  type NotificationKind,
  type NotificationPage,
  type NotificationSettings,
  notificationSettingsSchema,
} from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { Live } from '../live/live.js';
import { notificationNames } from './notification-names.js';

/** Everyone works only on their own notifications. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: Live,
  ) {}

  list(
    { organizationId, memberId }: Actor,
    { page, pageSize }: ListNotifications,
  ): Promise<NotificationPage> {
    const where = { organizationId, memberId, ticket: { deletedAt: null } };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.notification.count({ where });
      const unread = await tx.notification.count({ where: { ...where, readAt: null } });
      const rows = await tx.notification.findMany({
        where,
        include: notificationNames,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        data: rows.map(({ id, kind, ticket, actor, status, createdAt, readAt }) => ({
          id,
          kind: kind as NotificationKind,
          ticket: { id: ticket.id, number: ticket.number, subject: ticket.subject },
          by: actor?.user.name ?? ticket.customer.name,
          status,
          at: createdAt.toISOString(),
          isRead: readAt !== null,
        })),
        meta: { page, pageSize, total, unread },
      };
    });
  }

  async read({ organizationId, memberId }: Actor, ticketId?: string) {
    const { count } = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.notification.updateMany({
        where: { organizationId, memberId, ticketId, readAt: null },
        data: { readAt: new Date() },
      }),
    );
    // The person's other tabs and devices.
    if (count > 0) this.live.notified([memberId]);
  }

  settings({ organizationId, memberId }: Actor): Promise<NotificationSettings> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const member = await tx.organizationMember.findUniqueOrThrow({
        where: { id: memberId, organizationId },
      });
      return notificationSettingsSchema.parse(member.notificationSettings);
    });
  }

  async changeSettings({ organizationId, memberId }: Actor, settings: NotificationSettings) {
    await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.organizationMember.update({
        where: { id: memberId, organizationId },
        data: { notificationSettings: settings },
      }),
    );
  }
}
