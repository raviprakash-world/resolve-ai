import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  chatFeedbackSchema,
  chatMessageSchema,
  type Contact,
  contactSchema,
} from '@resolveai/shared';
import { Access } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { ChatService } from './chat.service.js';

const OrganizationId = () => Param('organizationId', ParseUUIDPipe);
/** The secret that a visitor gets with a new conversation. */
const Token = () => Headers('x-conversation-token');

/** For website visitors without an account. All limits count per IP address. */
@ApiTags('chat')
@Access('public')
@Controller('chat/:organizationId')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  async info(@OrganizationId() organizationId: string) {
    return { data: await this.chat.info(organizationId) };
  }

  @Post('conversations')
  @RateLimit({ max: 30, seconds: 3600 })
  async start(@OrganizationId() organizationId: string) {
    return { data: await this.chat.start(organizationId) };
  }

  @Get('messages')
  @ApiHeader({ name: 'x-conversation-token' })
  async history(@OrganizationId() organizationId: string, @Token() token?: string) {
    return { data: await this.chat.history(organizationId, token) };
  }

  @Post('messages')
  @RateLimit({ max: 300, seconds: 3600 })
  @ApiHeader({ name: 'x-conversation-token' })
  @ApiOperation({
    summary: 'Answers a question. Returns what was stored: only the question if a person answers',
  })
  async ask(
    @OrganizationId() organizationId: string,
    @Body({ schema: chatMessageSchema }) { text }: { text: string },
    @Ip() ip: string,
    @Token() token?: string,
  ) {
    return { data: await this.chat.ask(organizationId, token, text, ip) };
  }

  @Put('messages/:id/feedback')
  @HttpCode(204)
  @ApiHeader({ name: 'x-conversation-token' })
  async rate(
    @OrganizationId() organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: chatFeedbackSchema }) { helpful }: { helpful: boolean },
    @Token() token?: string,
  ) {
    await this.chat.rate(organizationId, token, id, helpful);
  }

  @Post('ticket')
  @RateLimit({ max: 10, seconds: 3600 })
  @ApiHeader({ name: 'x-conversation-token' })
  @ApiOperation({ summary: 'Asks a person for help. One ticket per conversation' })
  async askPerson(
    @OrganizationId() organizationId: string,
    @Body({ schema: contactSchema }) contact: Contact,
    @Token() token?: string,
  ) {
    return { data: await this.chat.askPerson(organizationId, token, contact) };
  }
}
