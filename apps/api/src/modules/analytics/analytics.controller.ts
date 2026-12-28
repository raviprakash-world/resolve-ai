import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type AnalyticsQuery, analyticsQuerySchema } from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { AnalyticsService } from './analytics.service.js';

const Period = () => Query({ schema: analyticsQuerySchema });

@ApiTags('analytics')
@ApiBearerAuth()
@Access('tickets:read')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  async overview(@CurrentActor() actor: Actor, @Period() query: AnalyticsQuery) {
    return { data: await this.analytics.overview(actor, query) };
  }

  @Get('tickets')
  async tickets(@CurrentActor() actor: Actor, @Period() query: AnalyticsQuery) {
    return { data: await this.analytics.tickets(actor, query) };
  }

  @Get('sla')
  async sla(@CurrentActor() actor: Actor, @Period() query: AnalyticsQuery) {
    return { data: await this.analytics.sla(actor, query) };
  }

  /** What each person has done. Not for everyone in the team. */
  @Get('agents')
  @Access('analytics:agents')
  async agents(@CurrentActor() actor: Actor, @Period() query: AnalyticsQuery) {
    return { data: await this.analytics.agents(actor, query) };
  }
}
