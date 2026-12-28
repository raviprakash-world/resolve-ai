import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // The AI service reads the same variable: keep both lists equal.
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  AI_SERVICE_URL: z.url({ protocol: /^https?$/ }),
  INTERNAL_API_KEY: z.string().min(32),
  /** Search results below this similarity (0 to 1) are not relevant. Depends on the embedding model. */
  KNOWLEDGE_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.6),
  JWT_SECRET: z.string().min(32),
  /** Where people open the web app. Used in emailed links; https also makes cookies Secure. */
  WEB_URL: z.url({ protocol: /^https?$/ }),
  /** closed: only invited people can join, and nobody can create an organization. */
  SIGN_UP: z.enum(['open', 'closed']).default('open'),
  SMTP_URL: z.url({ protocol: /^smtps?$/ }),
  MAIL_FROM: z.string().min(1).default('ResolveAI <no-reply@localhost>'),
  /** How many proxies stand in front of the API. Too high, and clients can fake their address. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  /** Comma-separated. Leave empty when the web app is served from the same origin. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
});

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

/** Reports variable names only: values may be secrets. */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `${i.path.join('.')} (${i.code})`).join(', ');
  throw new Error(`Invalid environment: ${problems}`);
}
