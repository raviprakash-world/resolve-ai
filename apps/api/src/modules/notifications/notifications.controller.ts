import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ListNotifications,
  listNotificationsSchema,
  type NotificationSettings,
  notificationSettingsSchema,
  type ReadNotifications,
  readNotificationsSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { NotificationsService } from './notifications.service.js';

/** The caller's own notifications. */
@ApiTags('notifications')
@ApiBearerAuth()
@Access('tickets:read')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: listNotificationsSchema }) query: ListNotifications,
  ) {
    return this.notifications.list(actor, query);
  }

  @Post('read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Marks those about one ticket as read, or all' })
  async read(
    @CurrentActor() actor: Actor,
    @Body({ schema: readNotificationsSchema }) { ticketId }: ReadNotifications,
  ) {
    await this.notifications.read(actor, ticketId);
  }

  @Get('settings')
  async settings(@CurrentActor() actor: Actor) {
    return { data: await this.notifications.settings(actor) };
  }

  @Put('settings')
  @HttpCode(204)
  async changeSettings(
    @CurrentActor() actor: Actor,
    @Body({ schema: notificationSettingsSchema }) settings: NotificationSettings,
  ) {
    await this.notifications.changeSettings(actor, settings);
  }
}
