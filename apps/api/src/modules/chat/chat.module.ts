import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [AiModule, KnowledgeModule, TicketsModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
