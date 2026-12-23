import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ENV, type Env } from '../config/env.js';
import { type Prisma, PrismaClient } from '../generated/prisma/client.js';

export type Tx = Prisma.TransactionClient;

const SCOPES = {
  organization: 'app.organization_id',
  user: 'app.user_id',
  invitation: 'app.invitation_hash',
} as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({
      adapter: new PrismaPg({
        connectionString: env.DATABASE_URL,
        connectionTimeoutMillis: 5_000,
      }),
    });
  }

  /**
   * Runs `work` in one transaction that can only see the rows of the given organization, user or
   * invitation. Tenant tables return no rows outside of it.
   */
  scoped<T>(
    scope: keyof typeof SCOPES,
    value: string,
    work: (tx: Tx) => Promise<T>,
    timeout = 5_000,
  ): Promise<T> {
    return this.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config(${SCOPES[scope]}, ${value}, true)`;
        return work(tx);
      },
      { timeout },
    );
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}

export const isUniqueViolation = (err: unknown) => hasCode(err, 'P2002');
export const isNotFound = (err: unknown) => hasCode(err, 'P2025');

function hasCode(err: unknown, code: string) {
  return err instanceof Error && 'code' in err && err.code === code;
}
