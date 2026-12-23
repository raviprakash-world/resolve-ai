import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { TicketClassifier } from './ticket-classifier.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [AiModule],
  controllers: [TicketsController],
  providers: [TicketsService, TicketClassifier],
  exports: [TicketClassifier],
})
export class TicketsModule {}
