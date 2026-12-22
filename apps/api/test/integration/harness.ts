import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Me, Page, Member, Role } from '@resolveai/shared';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { ENV, loadEnv } from '../../src/config/env.js';
import { configureApp } from '../../src/configure-app.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import { RedisService } from '../../src/database/redis.service.js';
import { MailService } from '../../src/modules/mail/mail.service.js';

export const PASSWORD = 'correct horse battery';

interface Person {
  email: string;
  accessToken: string;
  cookie: string;
}

/** The real app on real PostgreSQL and Redis. Only outgoing mail is captured. */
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
  await app.init();
  return new TestApp(app);
}

export class TestApp {
  readonly mails: { to: string; subject: string; text: string }[] = [];
  mailServerIsUp = true;
  readonly prisma: PrismaService;
  private count = 0;

  constructor(readonly app: NestExpressApplication) {
    this.prisma = app.get(PrismaService);
    app.get(MailService).deliver = (to, subject, lines) => {
      if (this.mailServerIsUp) this.mails.push({ to, subject, text: lines.join('\n') });
      return Promise.resolve(this.mailServerIsUp);
    };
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
  delete = (path: string) => this.call('delete', path);

  async me() {
    return ((await this.get('/me').expect(200)).body as { data: Me }).data;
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

export function session(res: request.Response) {
  const cookie = res.headers['set-cookie']?.[0] ?? '';
  return {
    accessToken: (res.body as { data: { accessToken: string } }).data.accessToken,
    cookie: cookie.split(';')[0]!,
  };
}
