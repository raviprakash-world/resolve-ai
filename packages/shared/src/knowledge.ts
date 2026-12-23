import { z } from 'zod';

export const MAX_DOCUMENT_MB = 10;

export const documentTypeSchema = z.enum(['pdf', 'docx', 'md', 'txt']);
export type DocumentType = z.infer<typeof documentTypeSchema>;

/** The type of a file by its name, or null when it is not supported. */
export function documentType(fileName: string): DocumentType | null {
  const extension = fileName.toLowerCase().match(/\.(\w+)$/)?.[1];
  return documentTypeSchema.safeParse(extension === 'markdown' ? 'md' : extension).data ?? null;
}

export type DocumentStatus = 'processing' | 'ready' | 'failed';

export interface KnowledgeDocument {
  id: string;
  name: string;
  type: DocumentType;
  /** Bytes. */
  size: number;
  version: number;
  status: DocumentStatus;
  /** Why the newest version could not be indexed. */
  error: string | null;
  /** An older version answers questions until the newest one is ready. */
  isSearchable: boolean;
  /** The customer chat may quote it to anyone. */
  isPublic: boolean;
  updatedAt: string;
}

export const updateDocumentSchema = z.object({ isPublic: z.boolean() });

export const searchKnowledgeSchema = z.object({ question: z.string().trim().min(1).max(500) });
export type SearchKnowledge = z.infer<typeof searchKnowledgeSchema>;

export interface Passage {
  id: string;
  text: string;
  heading: string | null;
  page: number | null;
  documentId: string;
  documentName: string;
  confidence: 'high' | 'medium';
  /** Whether the customer chat may use the document. */
  isPublic: boolean;
}
