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
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  type ListMembers,
  listSchema,
  MAX_DOCUMENT_MB,
  type SearchKnowledge,
  searchKnowledgeSchema,
  updateDocumentSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { KnowledgeService, type UploadedDocument } from './knowledge.service.js';

/** Guards run first, so nobody without permission can make the server read a file. */
const DocumentUpload = () => (target: object, key: string, descriptor: PropertyDescriptor) => {
  UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_MB * 1024 * 1024, files: 1, fields: 0 },
      defParamCharset: 'utf8',
    }),
  )(target, key, descriptor);
  ApiConsumes('multipart/form-data')(target, key, descriptor);
  ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })(target, key, descriptor);
};

// Every indexing costs money at the AI provider.
const PROCESSING = { max: 100, seconds: 3600 };

@ApiTags('knowledge')
@ApiBearerAuth()
@Access('knowledge:read')
@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get('documents')
  list(@CurrentActor() actor: Actor, @Query({ schema: listSchema }) query: ListMembers) {
    return this.knowledge.list(actor, query);
  }

  @Post('documents')
  @Access('knowledge:manage')
  @RateLimit(PROCESSING)
  @DocumentUpload()
  async upload(@CurrentActor() actor: Actor, @UploadedFile() file?: UploadedDocument) {
    return { data: await this.knowledge.upload(actor, file) };
  }

  @Put('documents/:id/file')
  @Access('knowledge:manage')
  @RateLimit(PROCESSING)
  @DocumentUpload()
  @HttpCode(204)
  async replace(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file?: UploadedDocument,
  ) {
    await this.knowledge.replace(actor, id, file);
  }

  @Post('documents/:id/reindex')
  @Access('knowledge:manage')
  @RateLimit(PROCESSING)
  @HttpCode(204)
  async reindex(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.knowledge.reindex(actor, id);
  }

  @Patch('documents/:id')
  @Access('knowledge:manage')
  @HttpCode(204)
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateDocumentSchema }) body: { isPublic: boolean },
  ) {
    await this.knowledge.share(actor, id, body.isPublic);
  }

  @Delete('documents/:id')
  @Access('knowledge:manage')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.knowledge.remove(actor, id);
  }

  @Get('search')
  @RateLimit({ max: 60, seconds: 60 })
  async search(
    @CurrentActor() { organizationId }: Actor,
    @Query({ schema: searchKnowledgeSchema }) { question }: SearchKnowledge,
  ) {
    return { data: await this.knowledge.search(organizationId, [question]) };
  }
}
