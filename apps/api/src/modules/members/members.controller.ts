import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  availabilitySchema,
  type ListMembers,
  listMembersSchema,
  type UpdateMember,
  updateMemberSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { MembersService } from './members.service.js';

@ApiTags('members')
@ApiBearerAuth()
@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @Access('members:read')
  list(@CurrentActor() actor: Actor, @Query({ schema: listMembersSchema }) query: ListMembers) {
    return this.members.list(actor, query);
  }

  @Put('me/availability')
  @Access('tickets:manage')
  @HttpCode(204)
  async setAway(
    @CurrentActor() actor: Actor,
    @Body({ schema: availabilitySchema }) { isAway }: { isAway: boolean },
  ) {
    await this.members.setAway(actor, isAway);
  }

  @Patch(':id')
  @Access('members:manage')
  @HttpCode(204)
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateMemberSchema }) body: UpdateMember,
  ) {
    await this.members.update(actor, id, body);
  }
}
