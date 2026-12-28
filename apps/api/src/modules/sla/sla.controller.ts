import { Body, Controller, Get, HttpCode, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type SlaPolicy, slaPolicySchema } from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { SlaService } from './sla.service.js';

@ApiTags('organizations')
@ApiBearerAuth()
@Controller('organization/sla')
export class SlaController {
  constructor(private readonly sla: SlaService) {}

  @Get()
  @Access('organization:read')
  async get(@CurrentActor() actor: Actor) {
    return { data: await this.sla.get(actor) };
  }

  @Put()
  @Access('organization:update')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Body({ schema: slaPolicySchema }) policy: SlaPolicy) {
    await this.sla.update(actor, policy);
  }
}
