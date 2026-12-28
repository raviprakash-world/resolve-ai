import { z } from 'zod';
import { listSchema, type Page } from './organizations.js';
import { STATUS_LABELS, type TicketStatus } from './tickets.js';

/** email: in the app as well. */
const channelSchema = z.enum(['email', 'app', 'off']);
export type NotificationChannel = z.infer<typeof channelSchema>;

/** How a member hears about what. The defaults are for everyone who has not chosen. */
export const notificationSettingsSchema = z.object({
  ticket_assigned: channelSchema.default('email'),
  ticket_status: channelSchema.default('app'),
  ticket_created: channelSchema.default('app'),
  sla_warning: channelSchema.default('app'),
  sla_missed: channelSchema.default('email'),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
export type NotificationKind = keyof NotificationSettings;

export const listNotificationsSchema = listSchema.omit({ search: true });
export type ListNotifications = z.infer<typeof listNotificationsSchema>;

/** Without a ticket: all of them. */
export const readNotificationsSchema = z.object({ ticketId: z.uuid().optional() });
export type ReadNotifications = z.infer<typeof readNotificationsSchema>;

export interface Notification {
  id: string;
  kind: NotificationKind;
  ticket: { id: string; number: number; subject: string };
  /** Who did it: a member, or the customer. Without meaning for deadlines. */
  by: string;
  /** The new status, for ticket_status. */
  status: TicketStatus | null;
  at: string;
  isRead: boolean;
}

export interface NotificationPage extends Page<Notification> {
  meta: Page<Notification>['meta'] & { unread: number };
}

export function describeNotification({
  kind,
  by,
  status,
}: Pick<Notification, 'kind' | 'by' | 'status'>) {
  if (kind === 'ticket_assigned') return `${by} assigned a ticket to you`;
  if (kind === 'ticket_created') return `New ticket from ${by}`;
  if (kind === 'sla_warning') return 'A ticket is close to its deadline';
  if (kind === 'sla_missed') return 'A ticket has missed its deadline';
  return `${by} changed your ticket to ${STATUS_LABELS[status!]}`;
}
