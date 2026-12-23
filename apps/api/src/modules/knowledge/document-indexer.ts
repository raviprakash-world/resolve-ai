import { Inject, Injectable } from '@nestjs/common';
import type { DocumentType } from '@resolveai/shared';
import { UnrecoverableError } from 'bullmq';
import { JobQueue } from '../../common/job-queue.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import { AiClient, AiError, type Chunk } from '../ai/ai.client.js';

interface IndexJob {
  organizationId: string;
  documentId: string;
  version: number;
}

const BATCH = 100;

/**
 * Turns uploaded files into searchable chunks, in the background. A job can run twice or late
 * without harm: it replaces all chunks in one transaction, and only for the version it was made for.
 */
@Injectable()
export class DocumentIndexer extends JobQueue<IndexJob> {
  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    redis: RedisService,
    private readonly ai: AiClient,
  ) {
    super('documents', env.REDIS_URL, redis);
  }

  protected async run({ organizationId, documentId, version }: IndexJob) {
    const where = { id: documentId, organizationId, version };
    const document = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.knowledgeDocument.findFirst({ where, select: { content: true, type: true } }),
    );
    if (!document) return; // deleted, or a newer version has its own job

    const { chunks, vectors, model } = await this.read(
      document.content,
      document.type as DocumentType,
    );
    await this.prisma.scoped(
      'organization',
      organizationId,
      async (tx) => {
        // Also locks the document, so two jobs for it take turns here.
        const { count } = await tx.knowledgeDocument.updateMany({
          where,
          data: { status: 'ready', error: null, embeddingModel: model },
        });
        if (count === 0) return;
        await tx.documentChunk.deleteMany({ where: { organizationId, documentId } });
        for (let i = 0; i < chunks.length; i += BATCH) {
          const rows = chunks.slice(i, i + BATCH).map((chunk, j) => ({
            ...chunk,
            position: i + j,
            embedding: JSON.stringify(vectors[i + j]),
          }));
          await tx.$executeRaw`
            INSERT INTO document_chunks
              (organization_id, document_id, position, text, heading, page, embedding)
            SELECT ${organizationId}::uuid, ${documentId}::uuid, position, text, heading, page,
              embedding::vector
            FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
              AS r(position int, text text, heading text, page int, embedding text)`;
        }
      },
      60_000,
    );
  }

  private async read(content: Uint8Array<ArrayBuffer>, type: DocumentType) {
    const chunks = await this.ai.chunks(content, type);
    const vectors: number[][] = [];
    let model = '';
    for (let i = 0; i < chunks.length; i += BATCH) {
      const batch = await this.ai.embed(chunks.slice(i, i + BATCH).map(searchText), 'document');
      vectors.push(...batch.vectors);
      model = batch.model;
    }
    return { chunks, vectors, model };
  }

  protected override onFailed({ organizationId, documentId, version }: IndexJob, err: Error) {
    const forPeople = err instanceof AiError || err instanceof UnrecoverableError;
    const error = forPeople ? err.message : 'Indexing failed. Try again later';
    return this.prisma.scoped('organization', organizationId, (tx) =>
      tx.knowledgeDocument.updateMany({
        // Not if another job for the same version has finished in the meantime.
        where: { id: documentId, organizationId, version, status: 'processing' },
        data: { status: 'failed', error },
      }),
    );
  }
}

/** A heading often names the topic that its text only refers to. */
const searchText = ({ heading, text }: Chunk) => (heading ? `${heading}\n${text}` : text);
