import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { apiErrorSchema, type DocumentType, type TicketClassification } from '@resolveai/shared';
import { currentRequestId } from '../../common/request-id.js';
import { ENV, type Env } from '../../config/env.js';

export interface Chunk {
  text: string;
  heading: string | null;
  page: number | null;
}

export interface AnswerRequest {
  company: string;
  question: string;
  summary: string;
  history: { role: 'customer' | 'assistant'; text: string }[];
  passages: string[];
}

export interface AiAnswer {
  intent: 'question' | 'small_talk' | 'wants_person';
  /** False when no passage supports the answer. */
  answered: boolean;
  answer: string;
  /** Positions in the passages. */
  sources: number[];
  follow_ups: string[];
  /** The conversation so far, for the next request. */
  summary: string;
}

export interface SuggestionRequest {
  company: string;
  customer: string;
  subject: string;
  description: string;
  /** Oldest first. */
  messages: { from: 'customer' | 'assistant' | 'agent'; text: string }[];
  passages: string[];
  /** A draft that was not good enough. */
  previous?: string;
}

/** Its message is written for people. `isPermanent`: the same call cannot succeed later. */
export class AiError extends ServiceUnavailableException {
  constructor(
    message: string,
    readonly isPermanent: boolean,
  ) {
    super({ code: 'AI_UNAVAILABLE', message });
  }
}

/** The only place that talks to the Python AI service. */
@Injectable()
export class AiClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Uses an authenticated route, so a mismatched internal key shows up as "down". */
  async ping(): Promise<void> {
    await this.call('/ping', { method: 'GET' }, 2_000);
  }

  /** The text of a file, in pieces that fit a search index. */
  async chunks(content: Uint8Array<ArrayBuffer>, type: DocumentType): Promise<Chunk[]> {
    const path = `/documents/chunks?file_type=${type}`;
    return (await this.call<{ chunks: Chunk[] }>(path, { body: content }, 70_000)).chunks;
  }

  /** One vector per text, in the same order. At most 100 texts. */
  embed(texts: string[], kind: 'document' | 'query', timeout = 60_000) {
    const body = JSON.stringify({ texts, kind });
    return this.call<{ model: string; vectors: number[][] }>('/embeddings', { body }, timeout);
  }

  answer(request: AnswerRequest) {
    return this.call<AiAnswer>('/answers', { body: JSON.stringify(request) }, 25_000);
  }

  /** `sources` are positions in the passages. */
  suggestReply(request: SuggestionRequest) {
    return this.call<{ summary: string; reply: string; next_action: string; sources: number[] }>(
      '/suggestions',
      { body: JSON.stringify(request) },
      30_000,
    );
  }

  /** The AI service lets only the given values through. */
  classify(ticket: {
    subject: string;
    description: string;
    categories: string[];
    priorities: string[];
    teams: string[];
  }) {
    const body = JSON.stringify(ticket);
    return this.call<TicketClassification>('/classifications', { body }, 60_000);
  }

  private async call<T>(path: string, init: RequestInit, timeout: number): Promise<T> {
    let res: Response;
    let body: unknown;
    try {
      res = await fetch(new URL(`/internal/v1${path}`, this.env.AI_SERVICE_URL), {
        method: 'POST',
        ...init,
        headers: {
          'content-type':
            typeof init.body === 'string' ? 'application/json' : 'application/octet-stream',
          'x-internal-key': this.env.INTERNAL_API_KEY,
          'x-request-id': currentRequestId() ?? '',
        },
        signal: AbortSignal.timeout(timeout),
      });
      body = await res.json().catch(() => null);
    } catch {
      throw new AiError('The AI service does not answer', false);
    }
    if (res.ok) return body as T;
    // Other errors are for developers, for example a wrong internal key.
    const isForPeople = [413, 422, 501, 503].includes(res.status);
    const message = isForPeople ? apiErrorSchema.safeParse(body).data?.error.message : undefined;
    const isPermanent = res.status < 500 || res.status === 501;
    throw new AiError(message ?? `The AI service answered ${res.status}`, isPermanent);
  }
}
