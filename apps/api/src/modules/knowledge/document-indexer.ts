import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { DocumentType } from '@resolveai/shared';
import { type Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisService } from '../../database/redis.service.js';
import { AiClient, AiError, type Chunk } from '../ai/ai.client.js';

interface IndexJob {
  organizationId: string;
  documentId: string;
  version: number;
}

const QUEUE = 'documents';
const BATCH = 100;

/**
 * Turns uploaded files into searchable chunks, in the background. A job can run twice or late
 * without harm: it replaces all chunks in one transaction, and only for the version it was made for.
 */
@Injectable()
export class DocumentIndexer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(DocumentIndexer.name);
  private readonly queue: Queue<IndexJob>;
  private worker?: Worker<IndexJob>;
  /** Milliseconds before the second try; it doubles each time. */
  retryDelay = 5_000;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ai: AiClient,
  ) {
    // Without Redis an upload must fail at once, not wait.
    this.queue = new Queue(QUEUE, {
      connection: { url: env.REDIS_URL, maxRetriesPerRequest: 1, enableOfflineQueue: false },
    });
    this.queue.on('error', (err) => this.logger.error(`Queue: ${err.message}`));
  }

  onApplicationBootstrap() {
    this.worker = new Worker<IndexJob>(QUEUE, (job) => this.index(job.data), {
      connection: { url: this.env.REDIS_URL },
      concurrency: 2,
    });
    this.worker.on('error', (err) => this.logger.error(`Worker: ${err.message}`));
    this.worker.on('failed', (job, err) => {
      if (job) {
        this.afterFailure(job, err).catch((e: Error) =>
          this.logger.error(`Could not record a failed job: ${e.message}`),
        );
      }
    });
  }

  /** Waits for running jobs. One that is cut off runs again after the restart. */
  async beforeApplicationShutdown() {
    // Without Redis there is nothing to wait for, and a normal close would never end.
    const isOffline = this.redis.client.status !== 'ready';
    await this.worker?.close(isOffline);
    await this.queue.close();
  }

  /** Call it after the commit, or the job can start before the document exists. */
  async enqueue(job: IndexJob) {
    try {
      await this.queue.add('index', job, {
        attempts: 5,
        backoff: { type: 'exponential', delay: this.retryDelay },
        removeOnComplete: true,
        removeOnFail: { count: 1_000 },
      });
    } catch (err) {
      this.logger.error(`Could not queue a document: ${(err as Error).message}`);
      await this.markFailed(job, 'Indexing could not start. Try again later');
    }
  }

  private async index({ organizationId, documentId, version }: IndexJob) {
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
    try {
      const chunks = await this.ai.chunks(content, type);
      const vectors: number[][] = [];
      let model = '';
      for (let i = 0; i < chunks.length; i += BATCH) {
        const batch = await this.ai.embed(chunks.slice(i, i + BATCH).map(searchText), 'document');
        vectors.push(...batch.vectors);
        model = batch.model;
      }
      return { chunks, vectors, model };
    } catch (err) {
      if (err instanceof AiError && err.isPermanent) throw new UnrecoverableError(err.message);
      throw err;
    }
  }

  private async afterFailure(job: Job<IndexJob>, err: Error) {
    this.logger.warn(`Indexing ${job.data.documentId} failed: ${err.message}`);
    if (!(await job.isFailed())) return; // it will be tried again
    const forPeople = err instanceof AiError || err instanceof UnrecoverableError;
    await this.markFailed(job.data, forPeople ? err.message : 'Indexing failed. Try again later');
  }

  private markFailed({ organizationId, documentId, version }: IndexJob, error: string) {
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
