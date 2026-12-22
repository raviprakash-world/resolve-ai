import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { teamSchema } from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { TeamsService } from './teams.service.js';

@ApiTags('teams')
@ApiBearerAuth()
@Access('teams:manage')
@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  @Access('teams:read')
  async list(@CurrentActor() actor: Actor) {
    return { data: await this.teams.list(actor) };
  }

  @Post()
  async create(@CurrentActor() actor: Actor, @Body({ schema: teamSchema }) body: { name: string }) {
    return { data: await this.teams.create(actor, body.name) };
  }

  @Patch(':id')
  @HttpCode(204)
  async rename(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: teamSchema }) body: { name: string },
  ) {
    await this.teams.rename(actor, id, body.name);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.teams.remove(actor, id);
  }

  @Put(':id/members/:memberId')
  @HttpCode(204)
  async addMember(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    await this.teams.addMember(actor, id, memberId);
  }

  @Delete(':id/members/:memberId')
  @HttpCode(204)
  async removeMember(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    await this.teams.removeMember(actor, id, memberId);
  }
}
