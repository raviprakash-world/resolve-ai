import { z } from 'zod';
import { type TicketPriority, ticketPrioritySchema } from './tickets.js';

const minutesSchema = z
  .number()
  .int()
  .min(1, 'Use at least 1 minute')
  .max(60 * 24 * 90, 'Use at most 2160 hours');
const targetSchema = z
  .object({ response: minutesSchema, resolution: minutesSchema })
  .refine((t) => t.response <= t.resolution, {
    message: 'Must not be shorter than the first response',
    path: ['resolution'],
  });

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time');
const workingHoursSchema = z
  .object({
    timeZone: z.string().refine(isTimeZone, 'Choose a time zone'),
    /** 1 is Monday, 7 is Sunday. */
    days: z.array(z.number().int().min(1).max(7)).min(1, 'Choose at least one day').max(7),
    from: timeSchema,
    to: timeSchema,
  })
  .refine((h) => h.from < h.to, { message: 'Must be after the start', path: ['to'] });
export type WorkingHours = z.infer<typeof workingHoursSchema>;

/** How fast an organization wants to answer and to solve tickets. Targets are in minutes. */
export const slaPolicySchema = z.object({
  isEnabled: z.boolean(),
  targets: z.record(ticketPrioritySchema, targetSchema),
  /** Time counts only inside them. Null: around the clock. */
  hours: workingHoursSchema.nullable(),
});
export type SlaPolicy = z.infer<typeof slaPolicySchema>;

export const DEFAULT_SLA_POLICY: SlaPolicy = {
  isEnabled: true,
  targets: {
    critical: { response: 15, resolution: 2 * 60 },
    high: { response: 30, resolution: 8 * 60 },
    medium: { response: 2 * 60, resolution: 24 * 60 },
    low: { response: 8 * 60, resolution: 72 * 60 },
  } satisfies Record<TicketPriority, { response: number; resolution: number }>,
  hours: null,
};

export function isTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}
