import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RedisService } from '../../database/redis.service.js';
import type { AuthedRequest } from './access.js';

interface Limit {
  max: number;
  seconds: number;
}
const RATE_LIMIT = 'rate-limit';
const DEFAULT: Limit = { max: 300, seconds: 60 };

/** Replaces the default limit for one route, or turns it off. */
export const RateLimit = (limit: Limit | false) => SetMetadata(RATE_LIMIT, limit);

@Injectable()
export class RateLimiter {
  constructor(private readonly redis: RedisService) {}

  /** Counts one call in a fixed time window that all API instances share. */
  async hit(key: string, { max, seconds }: Limit) {
    const redisKey = `rate:${key}`;
    // One command, so a counter can never be left without an expiry.
    const count = await this.redis.client.eval(
      "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n",
      1,
      redisKey,
      seconds,
    );
    if (Number(count) > max) {
      throw new HttpException('Too many attempts. Try again later', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}

/** Runs after AccessGuard: signed-in people are counted per user, everyone else per IP address. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext) {
    const custom = this.reflector.getAllAndOverride<Limit | false | undefined>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (custom === false) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const who = req.userId ?? req.ip;
    const route = custom ? `${context.getClass().name}.${context.getHandler().name}` : 'all';
    await this.limiter.hit(`${route}:${who}`, custom ?? DEFAULT);
    return true;
  }
}
