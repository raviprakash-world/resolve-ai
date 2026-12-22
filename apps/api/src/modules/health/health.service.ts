import { Injectable, Logger } from '@nestjs/common';
import type { Readiness } from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import { AiClient } from '../ai/ai.client.js';

const CHECK_TIMEOUT_MS = 2_500;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ai: AiClient,
  ) {}

  async readiness(): Promise<Readiness> {
    const [database, redis, ai] = await Promise.all([
      this.check('database', () => this.prisma.$queryRaw`SELECT 1`),
      this.check('redis', () => this.redis.client.ping()),
      this.check('ai', () => this.ai.ping()),
    ]);
    const coreUp = database === 'up' && redis === 'up';
    const status = !coreUp ? 'unavailable' : ai === 'up' ? 'ok' : 'degraded';
    return { status, checks: { database, redis, ai } };
  }

  /** The endpoint is public, so the reason for a failure goes to the log, not the response. */
  private async check(name: string, probe: () => PromiseLike<unknown>): Promise<'up' | 'down'> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        probe(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS);
        }),
      ]);
      return 'up';
    } catch (err) {
      this.logger.warn(`${name} check failed: ${err instanceof Error ? err.message : String(err)}`);
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}
