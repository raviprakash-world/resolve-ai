import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
  KnowledgeDocument,
  Me,
  Page,
  Member,
  Role,
  TicketClassification,
} from '@resolveai/shared';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { ENV, loadEnv } from '../../src/config/env.js';
import { configureApp } from '../../src/configure-app.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import { RedisService } from '../../src/database/redis.service.js';
import {
  AiClient,
  AiError,
  type AnswerRequest,
  type SuggestionRequest,
} from '../../src/modules/ai/ai.client.js';
import { Cleaner } from '../../src/modules/cleanup/cleaner.js';
import { DocumentIndexer } from '../../src/modules/knowledge/document-indexer.js';
import { MailService } from '../../src/modules/mail/mail.service.js';
import { Notifier } from '../../src/modules/notifications/notifier.js';
import { SlaMonitor } from '../../src/modules/sla/sla-monitor.js';
import { TicketClassifier } from '../../src/modules/tickets/ticket-classifier.js';

export const PASSWORD = 'correct horse battery';

interface Person {
  email: string;
  accessToken: string;
  cookie: string;
}

/** The real app on real PostgreSQL and Redis. Only outgoing mail and the AI service are replaced. */
export async function startApp() {
  // Test files run in parallel and clear the rate limits, so each worker gets its own Redis database.
  const redis = new URL(process.env.REDIS_URL!);
  redis.pathname = process.env.JEST_WORKER_ID!;
  const env = loadEnv({ ...process.env, NODE_ENV: 'test', REDIS_URL: redis.href });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue(env)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>();
  configureApp(app);
  // Test files share the database, so the tests of these jobs run them themselves.
  app.get(SlaMonitor).repeatEvery = undefined;
  app.get(Cleaner).repeatEvery = undefined;
  await app.init();
  return new TestApp(app);
}

export class TestApp {
  readonly mails: { to: string; subject: string; text: string }[] = [];
  mailServerIsUp = true;
  readonly prisma: PrismaService;
  /** The next calls to the AI service fail with these errors, one each. */
  readonly aiErrors: AiError[] = [];
  /** Runs once, while a document is being read. */
  whileReading?: () => Promise<unknown>;
  /** The tickets for which the AI had to write a reply. */
  readonly drafts: SuggestionRequest[] = [];
  /** What the AI finds in the next tickets, or how it fails. Without any, it is not set up. */
  readonly findings: (TicketClassification | AiError)[] = [];
  /** Runs once, while the AI looks at a ticket. */
  whileClassifying?: () => Promise<unknown>;
  /** What the AI was asked to classify. */
  readonly classified: Parameters<AiClient['classify']>[0][] = [];
  /** Runs once, while the AI writes an answer. */
  whileAnswering?: () => Promise<unknown>;
  /** What the AI was asked, newest last. */
  readonly questions: AnswerRequest[] = [];
  private count = 0;

  constructor(readonly app: NestExpressApplication) {
    this.prisma = app.get(PrismaService);
    app.get(MailService).deliver = (to, subject, lines) => {
      if (this.mailServerIsUp) this.mails.push({ to, subject, text: lines.join('\n') });
      return Promise.resolve(this.mailServerIsUp);
    };
    app.get(DocumentIndexer).retryDelay = 10;
    app.get(TicketClassifier).retryDelay = 10;
    app.get(Notifier).retryDelay = 10;
    const ai = app.get(AiClient);
    ai.chunks = async (content) => {
      const during = this.whileReading;
      this.whileReading = undefined;
      await during?.();
      const paragraphs = Buffer.from(content).toString().split('\n\n');
      return paragraphs.map((text, i) => ({ text, heading: null, page: i + 1 }));
    };
    ai.embed = (texts) => {
      const error = this.aiErrors.shift();
      if (error) return Promise.reject(error);
      return Promise.resolve({ model: 'words', vectors: texts.map(wordVector) });
    };
    ai.classify = async (request) => {
      this.classified.push(request);
      const finding = this.findings.shift() ?? new AiError('Not set up', true);
      const during = this.whileClassifying;
      this.whileClassifying = undefined;
      await during?.();
      if (finding instanceof AiError) throw finding;
      return finding;
    };
    ai.suggestReply = (request) => {
      this.drafts.push(request);
      return Promise.resolve({
        summary: 'A summary',
        reply: `Draft ${this.drafts.length}`,
        next_action: 'Send it',
        sources: request.passages.map((_, i) => i),
      });
    };
    ai.answer = async (request) => {
      this.questions.push(request);
      const during = this.whileAnswering;
      this.whileAnswering = undefined;
      await during?.();
      const [first] = request.passages;
      return {
        intent: request.question === 'hello' ? 'small_talk' : 'question',
        answered: first !== undefined,
        answer: first ?? 'I am not sure',
        sources: request.passages.map((_, i) => i),
        follow_ups: first ? ['What else?'] : [],
        summary: `They asked: ${request.question}`,
      };
    };
  }

  /** What a website visitor does, who has no account. */
  visitor(organizationId: string, token = '') {
    const http = this.http();
    const call = (method: 'get' | 'post' | 'put', path: string, body?: object) =>
      http[method](`/api/v1/chat/${organizationId}${path}`)
        .set('x-conversation-token', token)
        .send(body);
    return {
      token,
      get: (path: string) => call('get', path),
      post: (path: string, body?: object) => call('post', path, body),
      put: (path: string, body: object) => call('put', path, body),
    };
  }

  async newConversation(organizationId: string) {
    const res = await this.visitor(organizationId).post('/conversations').expect(201);
    return this.visitor(organizationId, (res.body as { data: { token: string } }).data.token);
  }

  http() {
    return request(this.app.getHttpServer());
  }

  clearRateLimits() {
    return this.app.get(RedisService).client.flushdb();
  }

  newEmail() {
    return `person${++this.count}-${Date.now()}@example.com`;
  }

  /** The token of the last link sent to an address. */
  linkToken(email: string) {
    const token = this.mails.findLast((m) => m.to === email)?.text.match(/#([\w-]+)/)?.[1];
    if (!token) throw new Error(`No link was sent to ${email}`);
    return token;
  }

  async signUp(): Promise<Person> {
    const email = this.newEmail();
    await this.http()
      .post('/api/v1/auth/register')
      .send({ email, name: 'Test Person' })
      .expect(204);
    const res = await this.http()
      .post('/api/v1/auth/set-password')
      .send({ token: this.linkToken(email), password: PASSWORD })
      .expect(200);
    return { email, ...session(res) };
  }

  /** A signed-in person with their own organization. */
  async newOrganization(name = 'Acme') {
    const person = await this.signUp();
    const res = await this.http()
      .post('/api/v1/organizations')
      .auth(person.accessToken, { type: 'bearer' })
      .send({ name })
      .expect(201);
    return this.as(person, (res.body as { data: { id: string } }).data.id);
  }

  /** Someone who joined the organization of `admin` through an invitation. */
  async newMember(admin: Client, role: Role) {
    const email = this.newEmail();
    await admin.post('/invitations', { email, role }).expect(204);
    const res = await this.http()
      .post('/api/v1/invitations/register')
      .send({ token: this.linkToken(email), name: `New ${role}`, password: PASSWORD })
      .expect(200);
    return this.as({ email, ...session(res) }, admin.organizationId);
  }

  as(person: Person, organizationId: string) {
    return new Client(this, person, organizationId);
  }
}

/** Calls the API as one person in one organization. */
export class Client {
  readonly email: string;

  constructor(
    private readonly t: TestApp,
    readonly person: Person,
    readonly organizationId: string,
  ) {
    this.email = person.email;
  }

  get = (path: string) => this.call('get', path);
  post = (path: string, body?: object) => this.call('post', path).send(body);
  patch = (path: string, body: object) => this.call('patch', path).send(body);
  put = (path: string, body?: object) => this.call('put', path).send(body);
  upload = (method: 'post' | 'put', path: string, name: string, content: string | Buffer) =>
    this.call(method, path).attach('file', Buffer.from(content), name);
  delete = (path: string) => this.call('delete', path);

  async me() {
    return ((await this.get('/me').expect(200)).body as { data: Me }).data;
  }

  /** Waits until a document is no longer being processed. */
  async indexed(name: string) {
    for (let tries = 0; tries < 100; tries++) {
      const res = await this.get('/knowledge/documents').expect(200);
      const document = (res.body as Page<KnowledgeDocument>).data.find((d) => d.name === name);
      if (document?.status !== 'processing') return document!;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`${name} was not indexed in time`);
  }

  async memberId() {
    const res = await this.get(`/members?search=${this.email}`).expect(200);
    return (res.body as Page<Member>).data[0]!.id;
  }

  private call(method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string) {
    const http = this.t.http();
    return http[method](`/api/v1${path}`)
      .auth(this.person.accessToken, { type: 'bearer' })
      .set('x-organization-id', this.organizationId);
  }
}

/** Texts with the same words get similar vectors. */
function wordVector(text: string) {
  const vector = new Array<number>(768).fill(0);
  for (const word of text.toLowerCase().match(/\w+/g) ?? []) {
    vector[[...word].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) % 768, 7)]! += 1;
  }
  return vector;
}

export function session(res: request.Response) {
  const cookie = res.headers['set-cookie']?.[0] ?? '';
  return {
    accessToken: (res.body as { data: { accessToken: string } }).data.accessToken,
    cookie: cookie.split(';')[0]!,
  };
}
