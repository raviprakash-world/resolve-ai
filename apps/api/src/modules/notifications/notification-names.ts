import type { Prisma } from '../../generated/prisma/client.js';

/** What a notification is about, and who caused it. */
export const notificationNames = {
  ticket: {
    select: { id: true, number: true, subject: true, customer: { select: { name: true } } },
  },
  actor: { select: { user: { select: { name: true } } } },
} satisfies Prisma.NotificationInclude;
