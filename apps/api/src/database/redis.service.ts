import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ENV, type Env } from '../config/env.js';

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(@Inject(ENV) env: Env) {
    this.client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
    // Without a listener ioredis dumps raw errors to stderr; it reconnects by itself.
    this.client.on('error', (err: Error) => this.logger.error(`Redis: ${err.message}`));
  }

  onApplicationShutdown() {
    this.client.disconnect();
  }
}
