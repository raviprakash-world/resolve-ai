import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  invitationTokenSchema,
  type Invite,
  inviteSchema,
  type RegisterFromInvitation,
  registerFromInvitationSchema,
} from '@resolveai/shared';
import type { Response } from 'express';
import { Access, type Actor, CurrentActor, UserId } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { RefreshCookie } from '../auth/refresh-cookie.js';
import { SessionService } from '../auth/session.service.js';
import { InvitationsService } from './invitations.service.js';

const PER_IP = { max: 100, seconds: 900 };

@ApiTags('invitations')
@ApiBearerAuth()
@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly sessions: SessionService,
    private readonly cookie: RefreshCookie,
  ) {}

  @Get()
  @Access('members:manage')
  async list(@CurrentActor() actor: Actor) {
    return { data: await this.invitations.list(actor) };
  }

  @Post()
  @Access('members:manage')
  @RateLimit({ max: 100, seconds: 3600 })
  @HttpCode(204)
  @ApiOperation({ summary: 'Emails an invitation. Repeat it to send a new link' })
  async create(@CurrentActor() actor: Actor, @Body({ schema: inviteSchema }) body: Invite) {
    await this.invitations.create(actor, body);
  }

  @Delete(':id')
  @Access('members:manage')
  @HttpCode(204)
  async revoke(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.invitations.revoke(actor, id);
  }

  // POST although it only reads: a token in the URL would end up in logs.
  @Post('preview')
  @Access('public')
  @RateLimit(PER_IP)
  @HttpCode(200)
  async preview(@Body({ schema: invitationTokenSchema }) body: { token: string }) {
    return { data: await this.invitations.preview(body.token) };
  }

  @Post('accept')
  @Access('user')
  @HttpCode(200)
  async accept(
    @UserId() userId: string,
    @Body({ schema: invitationTokenSchema }) body: { token: string },
  ) {
    return { data: await this.invitations.accept(userId, body.token) };
  }

  @Post('register')
  @Access('public')
  @RateLimit(PER_IP)
  @HttpCode(200)
  @ApiOperation({ summary: 'Creates an account from an invitation and signs in' })
  async register(
    @Body({ schema: registerFromInvitationSchema }) body: RegisterFromInvitation,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userId = await this.invitations.register(body);
    return this.cookie.write(res, await this.sessions.start(userId));
  }
}
