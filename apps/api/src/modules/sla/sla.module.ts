import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SlaController } from './sla.controller.js';
import { SlaMonitor } from './sla-monitor.js';
import { SlaService } from './sla.service.js';

/** Deadlines of tickets. Other modules move the clock with the functions in clock.ts. */
@Module({
  imports: [NotificationsModule],
  controllers: [SlaController],
  providers: [SlaService, SlaMonitor],
})
export class SlaModule {}
