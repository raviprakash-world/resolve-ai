import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  chatMessageSchema,
  type ListConversations,
  listConversationsSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { ConversationsService } from './conversations.service.js';

const Id = () => Param('id', ParseUUIDPipe);

/** The team's side of the customer chat. */
@ApiTags('conversations')
@ApiBearerAuth()
@Access('tickets:manage')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @Access('tickets:read')
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: listConversationsSchema }) query: ListConversations,
  ) {
    return this.conversations.list(actor, query);
  }

  @Get(':id')
  @Access('tickets:read')
  async get(@CurrentActor() actor: Actor, @Id() id: string) {
    return { data: await this.conversations.get(actor, id) };
  }

  @Post(':id/join')
  @HttpCode(204)
  @ApiOperation({ summary: 'Answers in place of the AI' })
  async join(@CurrentActor() actor: Actor, @Id() id: string) {
    await this.conversations.join(actor, id);
  }

  @Post(':id/leave')
  @HttpCode(204)
  @ApiOperation({ summary: 'Lets the AI answer again, whoever has joined' })
  async leave(@CurrentActor() actor: Actor, @Id() id: string) {
    await this.conversations.leave(actor, id);
  }

  @Post(':id/messages')
  @HttpCode(204)
  async send(
    @CurrentActor() actor: Actor,
    @Id() id: string,
    @Body({ schema: chatMessageSchema }) { text }: { text: string },
  ) {
    await this.conversations.send(actor, id, text);
  }
}
