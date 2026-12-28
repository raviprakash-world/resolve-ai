import { z } from 'zod';
import { isTimeZone } from './sla.js';
import type { TicketCategory, TicketPriority, TicketStatus } from './tickets.js';

const MAX_DAYS = 366;
export const countDays = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

/** Both days are included. They begin and end in the time zone of the viewer. */
export const analyticsQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    timeZone: z.string().refine(isTimeZone, 'Unknown time zone'),
  })
  .refine((q) => q.from <= q.to, { message: 'The first day is after the last one', path: ['to'] })
  .refine((q) => countDays(q.from, q.to) <= MAX_DAYS, {
    message: `Choose at most ${MAX_DAYS} days`,
    path: ['to'],
  });
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export interface AnalyticsOverview {
  created: number;
  solved: number;
  /** Right now, whatever the dates are. */
  open: number;
  pending: number;
  /** Averages, waiting times included. Null without any. */
  firstResponseSeconds: number | null;
  resolutionSeconds: number | null;
  /** How customers rate answers of the AI. */
  ratings: { helpful: number; total: number };
  /** Chats that began in the period, by who dealt with them. */
  chats: {
    ai: number;
    person: number;
    /** The AI had no answer, and nobody else gave one. */
    unanswered: number;
  };
}

/** Each point covers so many days, from `date` on. Only the first one can be shorter. */
export interface Trend<T> {
  days: number;
  points: ({ date: string } & T)[];
}

export interface TicketAnalytics {
  trend: Trend<{ created: number; solved: number }>;
  /** The tickets created in the period, as they are now. Null: no category yet. */
  byCategory: { key: TicketCategory | null; count: number }[];
  byPriority: { key: TicketPriority; count: number }[];
  byStatus: { key: TicketStatus; count: number }[];
}

export interface DeadlineCount {
  met: number;
  missed: number;
}

/** A deadline counts when it is met, or when it passes. */
export interface SlaAnalytics {
  response: DeadlineCount;
  resolution: DeadlineCount;
  trend: Trend<DeadlineCount>;
}

export interface AgentAnalytics {
  id: string;
  name: string;
  isActive: boolean;
  /** Tickets that were assigned to them when solved. */
  solved: number;
  resolutionSeconds: number | null;
  /** The deadlines of these tickets for the solution. */
  deadlines: DeadlineCount;
  /** Emails and chat messages to customers. */
  replies: number;
  activeTickets: number;
}
