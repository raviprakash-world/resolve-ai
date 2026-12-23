import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  documentType,
  type DocumentType,
  type KnowledgeDocument,
  type ListMembers,
  type Page,
  type Passage,
} from '@resolveai/shared';
import { ENV, type Env } from '../../config/env.js';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';
import { AiClient } from '../ai/ai.client.js';
import { audit } from '../organizations/audit.js';
import { DocumentIndexer } from './document-indexer.js';

export interface UploadedDocument {
  originalname: string;
  buffer: Buffer<ArrayBuffer>;
}

// shortcut: files live in PostgreSQL, so their number is limited; use object storage for more.
const MAX_DOCUMENTS = 200;
const MAX_PASSAGES = 8;
/** Similarity from which a passage is very likely the right one. */
const HIGH_CONFIDENCE = 0.7;

@Injectable()
export class KnowledgeService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly ai: AiClient,
    private readonly indexer: DocumentIndexer,
  ) {}

  list(
    { organizationId }: Actor,
    { search, page, pageSize }: ListMembers,
  ): Promise<Page<KnowledgeDocument>> {
    const where = {
      organizationId,
      ...(search && { name: { contains: search, mode: 'insensitive' as const } }),
    };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.knowledgeDocument.count({ where });
      const documents = await tx.knowledgeDocument.findMany({
        where,
        omit: { content: true },
        include: { chunks: { select: { id: true }, take: 1 } },
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const data = documents.map((d) => ({
        id: d.id,
        name: d.name,
        type: d.type as DocumentType,
        size: d.size,
        version: d.version,
        status: d.status,
        error: d.error,
        isSearchable: d.chunks.length > 0,
        isPublic: d.isPublic,
        updatedAt: d.updatedAt.toISOString(),
      }));
      return { data, meta: { page, pageSize, total } };
    });
  }

  async upload(actor: Actor, file?: UploadedDocument) {
    const { organizationId } = actor;
    const data = checkFile(file);
    const id = await this.prisma
      .scoped('organization', organizationId, async (tx) => {
        if ((await tx.knowledgeDocument.count({ where: { organizationId } })) >= MAX_DOCUMENTS) {
          throw new ConflictException({
            code: 'TOO_MANY_DOCUMENTS',
            message: `An organization can have ${MAX_DOCUMENTS} documents. Delete one first`,
          });
        }
        const document = await tx.knowledgeDocument.create({ data: { ...data, organizationId } });
        await audit(tx, actor, 'document.uploaded', document.id, { name: data.name });
        return document.id;
      })
      .catch(nameTaken);
    await this.indexer.enqueue({ organizationId, documentId: id, version: 1 });
    return { id };
  }

  /** The old version stays searchable until the new one is ready. */
  async replace(actor: Actor, id: string, file?: UploadedDocument) {
    const data = checkFile(file);
    await this.process(actor, id, 'document.replaced', { ...data, version: { increment: 1 } });
  }

  async reindex(actor: Actor, id: string) {
    await this.process(actor, id, 'document.reindexed', {});
  }

  private async process(actor: Actor, id: string, action: string, changes: object) {
    const { organizationId } = actor;
    const version = await this.prisma
      .scoped('organization', organizationId, async (tx) => {
        const [document] = await tx.knowledgeDocument.updateManyAndReturn({
          where: { id, organizationId },
          data: { ...changes, status: 'processing', error: null },
          select: { version: true, name: true },
        });
        if (!document) throw new NotFoundException('Document not found');
        await audit(tx, actor, action, id, { name: document.name });
        return document.version;
      })
      .catch(nameTaken);
    await this.indexer.enqueue({ organizationId, documentId: id, version });
  }

  /** Decides whether the customer chat may quote the document. */
  share(actor: Actor, id: string, isPublic: boolean) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const [document] = await tx.knowledgeDocument.updateManyAndReturn({
        where: { id, organizationId },
        data: { isPublic },
        select: { name: true },
      });
      if (!document) throw new NotFoundException('Document not found');
      await audit(tx, actor, isPublic ? 'document.shared' : 'document.unshared', id, document);
    });
  }

  /** Really deletes the file and its text, so nothing can be answered from it any more. */
  remove(actor: Actor, id: string) {
    const { organizationId } = actor;
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const where = { id, organizationId };
      const document = await tx.knowledgeDocument.findFirst({ where, select: { name: true } });
      if (!document) throw new NotFoundException('Document not found');
      await tx.knowledgeDocument.deleteMany({ where });
      await audit(tx, actor, 'document.deleted', id, { name: document.name });
    });
  }

  /** The passages that fit any of the questions, best first. Empty when nothing is relevant. */
  async search(
    organizationId: string,
    questions: string[],
    { publicOnly = false } = {},
  ): Promise<Passage[]> {
    const { model, vectors } = await this.ai.embed(questions, 'query', 12_000);
    const distances = vectors.map((v) => Prisma.sql`c.embedding <=> ${JSON.stringify(v)}::vector`);
    const distance = Prisma.sql`LEAST(${Prisma.join(distances)})`;
    // shortcut: compares with every chunk of the organization, which never misses one. Add an HNSW
    // index with iterative scans when an organization has more chunks than this can handle.
    const rows = await this.prisma.scoped(
      'organization',
      organizationId,
      (tx) =>
        tx.$queryRaw<(Omit<Passage, 'confidence'> & { score: number })[]>`
          SELECT c.id, c.text, c.heading, c.page, d.id AS "documentId", d.name AS "documentName", d.is_public AS "isPublic",
            1 - ${distance} AS score
          FROM document_chunks c
          JOIN knowledge_documents d
            ON d.organization_id = c.organization_id AND d.id = c.document_id
          WHERE c.organization_id = ${organizationId}::uuid AND d.embedding_model = ${model}
            ${publicOnly ? Prisma.sql`AND d.is_public` : Prisma.empty}
          ORDER BY ${distance}
          LIMIT ${MAX_PASSAGES}`,
    );
    return rows
      .filter((row) => row.score >= this.env.KNOWLEDGE_MIN_SCORE)
      .map(({ score, ...passage }) => ({
        ...passage,
        confidence: score >= HIGH_CONFIDENCE ? 'high' : 'medium',
      }));
  }
}

/** The name decides the type; the first bytes must agree. The AI service checks the rest. */
function checkFile(file?: UploadedDocument) {
  if (!file?.buffer.length) throw invalidFile('Choose a file that is not empty');
  const { originalname, buffer } = file;
  const name = originalname.normalize('NFC').trim();
  const type = documentType(name);
  if (!type) throw invalidFile('Only PDF, Word (.docx), Markdown and text files work');
  if (name.length > 200) throw invalidFile('The file name is too long');
  const isType =
    type === 'pdf'
      ? buffer.subarray(0, 1024).includes('%PDF-')
      : type === 'docx'
        ? buffer.subarray(0, 2).equals(Buffer.from('PK'))
        : !buffer.includes(0) || /^(\xff\xfe|\xfe\xff)/.test(buffer.toString('latin1', 0, 2));
  if (!isType) throw invalidFile(`This is not a real .${type} file`);
  return { name, type, size: buffer.length, content: buffer };
}

const invalidFile = (message: string) => new BadRequestException({ code: 'INVALID_FILE', message });

function nameTaken(err: unknown): never {
  if (!isUniqueViolation(err)) throw err;
  throw new ConflictException({
    code: 'NAME_TAKEN',
    message: 'A document with this name exists. Upload the file as its new version',
  });
}
