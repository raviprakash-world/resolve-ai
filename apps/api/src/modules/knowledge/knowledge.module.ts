import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { DocumentIndexer } from './document-indexer.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';

@Module({
  imports: [AiModule],
  controllers: [KnowledgeController],
  providers: [KnowledgeService, DocumentIndexer],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
