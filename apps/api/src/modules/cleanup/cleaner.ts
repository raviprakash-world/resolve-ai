import { Inject, Injectable } from '@nestjs/common';
import { JobQueue } from '../../common/job-queue.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';

/** Deletes once a day what nobody can use any more: expired links and sessions, old notifications. */
@Injectable()
export class Cleaner extends JobQueue<object> {
  override repeatEvery: number | undefined = 86_400_000;

  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    redis: RedisService,
  ) {
    super('cleanup', env.REDIS_URL, redis);
  }

  async run() {
    const where = { expiresAt: { lt: new Date() } };
    await this.prisma.refreshToken.deleteMany({ where });
    await this.prisma.passwordToken.deleteMany({ where });
    await this.prisma.$executeRaw`SELECT delete_old_notifications()`;
  }
}
