import { Controller, Get, HttpStatus, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Readiness } from '@resolveai/shared';
import type { Response } from 'express';
import { Access } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Access('public')
@RateLimit(false) // must answer while Redis is down
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'The process is running' })
  live() {
    return { data: { status: 'ok' } };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Dependencies are reachable. 503 when the database or Redis is down' })
  async ready(@Res({ passthrough: true }) res: Response): Promise<{ data: Readiness }> {
    const data = await this.health.readiness();
    if (data.status === 'unavailable') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { data };
  }
}
