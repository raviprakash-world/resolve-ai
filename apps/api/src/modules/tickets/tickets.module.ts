import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { LiveModule } from '../live/live.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ReplySuggester } from './reply-suggester.js';
import { TicketClassifier } from './ticket-classifier.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [AiModule, KnowledgeModule, LiveModule, NotificationsModule],
  controllers: [TicketsController],
  providers: [TicketsService, TicketClassifier, ReplySuggester],
  exports: [TicketClassifier],
})
export class TicketsModule {}
