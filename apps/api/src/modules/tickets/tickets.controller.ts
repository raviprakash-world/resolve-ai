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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  type AssignTicket,
  assignTicketSchema,
  type CreateTicket,
  createTicketSchema,
  type ListAssignees,
  listAssigneesSchema,
  type ListTickets,
  listTicketsSchema,
  type Reply,
  replySchema,
  type SuggestReply,
  suggestReplySchema,
  type UpdateTicket,
  updateTicketSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { ReplySuggester } from './reply-suggester.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('tickets')
@ApiBearerAuth()
@Access('tickets:manage')
@Controller('tickets')
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly suggester: ReplySuggester,
  ) {}

  @Get()
  @Access('tickets:read')
  list(@CurrentActor() actor: Actor, @Query({ schema: listTicketsSchema }) query: ListTickets) {
    return this.tickets.list(actor, query);
  }

  /** People who can take a ticket, least busy first. */
  @Get('assignees')
  @Access('tickets:read')
  async assignees(
    @CurrentActor() actor: Actor,
    @Query({ schema: listAssigneesSchema }) query: ListAssignees,
  ) {
    return { data: await this.tickets.assignees(actor, query) };
  }

  @Get(':id')
  @Access('tickets:read')
  async get(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.tickets.get(actor, id) };
  }

  @Post()
  async create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createTicketSchema }) body: CreateTicket,
  ) {
    return { data: await this.tickets.create(actor, body) };
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateTicketSchema }) body: UpdateTicket,
  ) {
    await this.tickets.update(actor, id, body);
  }

  @Post(':id/resolve')
  @HttpCode(204)
  async resolve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.tickets.update(actor, id, { status: 'resolved' });
  }

  @Post(':id/assign')
  @HttpCode(204)
  async assign(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: assignTicketSchema }) body: AssignTicket,
  ) {
    await this.tickets.assign(actor, id, body);
  }

  // Replies go to any address an agent enters, so the limit also stops use as a spam server.
  @Post(':id/reply')
  @RateLimit({ max: 100, seconds: 3600 })
  @HttpCode(204)
  async reply(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: replySchema }) body: Reply,
  ) {
    await this.tickets.reply(actor, id, body);
  }

  /** Drafts a reply for the agent. Stores and sends nothing. */
  @Post(':id/suggestion')
  @RateLimit({ max: 60, seconds: 3600 })
  @HttpCode(200)
  async suggest(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: suggestReplySchema }) body: SuggestReply,
  ) {
    return { data: await this.suggester.suggest(actor, id, body) };
  }

  @Delete(':id')
  @Access('tickets:delete')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.tickets.remove(actor, id);
  }
}
