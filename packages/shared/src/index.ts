import { z } from 'zod';

export * from './access.js';
export * from './analytics.js';
export * from './auth.js';
export * from './chat.js';
export * from './conversations.js';
export * from './customers.js';
export * from './knowledge.js';
export * from './notifications.js';
export * from './organizations.js';
export * from './sla.js';
export * from './tickets.js';

/** Every failed API call returns this body. Successful calls return `{ data }`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.string()).optional(),
    requestId: z.string(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

const checkSchema = z.enum(['up', 'down']);

export const readinessSchema = z.object({
  /** degraded: the API still serves requests, but AI features are unavailable. */
  status: z.enum(['ok', 'degraded', 'unavailable']),
  checks: z.object({ database: checkSchema, redis: checkSchema, ai: checkSchema }),
});
export type Readiness = z.infer<typeof readinessSchema>;
