import { jest } from '@jest/globals';
import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { apiErrorSchema } from '@resolveai/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { ENV, loadEnv } from '../src/config/env.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { RedisService } from '../src/database/redis.service.js';
import { Access } from '../src/modules/access/access.js';
import { RateLimit } from '../src/modules/access/rate-limit.guard.js';
import { AiClient } from '../src/modules/ai/ai.client.js';

@Controller('boom')
@RateLimit(false)
class BoomController {
  @Get()
  @Access('public')
  boom() {
    throw new Error('password=hunter2');
  }

  @Get('no-rule')
  noRule() {
    return 'reached';
  }
}

describe('HTTP app', () => {
  const db = jest.fn<() => Promise<unknown>>();
  const redis = jest.fn<() => Promise<unknown>>();
  const ai = jest.fn<() => Promise<void>>();
  let app: NestExpressApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [BoomController],
    })
      .overrideProvider(ENV)
      .useValue(
        loadEnv({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://unused',
          REDIS_URL: 'redis://unused',
          AI_SERVICE_URL: 'http://unused',
          INTERNAL_API_KEY: 'k'.repeat(32),
          JWT_SECRET: 'j'.repeat(32),
          WEB_URL: 'http://unused',
          SMTP_URL: 'smtp://unused',
        }),
      )
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: db })
      .overrideProvider(RedisService)
      .useValue({ client: { ping: redis } })
      .overrideProvider(AiClient)
      .useValue({ ping: ai })
      .compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  beforeEach(() => {
    db.mockResolvedValue([]);
    redis.mockResolvedValue('PONG');
    ai.mockResolvedValue();
  });

  afterAll(() => app.close());

  const ready = () => request(app.getHttpServer()).get('/api/health/ready');

  it('is ok when every dependency answers', async () => {
    const res = await ready().expect(200);
    expect(res.body).toEqual({
      data: { status: 'ok', checks: { database: 'up', redis: 'up', ai: 'up' } },
    });
  });

  it('keeps serving, degraded, when only the AI service is down', async () => {
    ai.mockRejectedValue(new Error('refused'));
    const res = await ready().expect(200);
    expect(res.body).toMatchObject({ data: { status: 'degraded', checks: { ai: 'down' } } });
  });

  it.each([
    ['database', db],
    ['redis', redis],
  ])('returns 503 without the reason when %s is down', async (name, probe) => {
    probe.mockRejectedValue(new Error('secret-host refused'));
    const res = await ready().expect(503);
    expect(res.body).toMatchObject({ data: { status: 'unavailable', checks: { [name]: 'down' } } });
    expect(res.text).not.toContain('secret-host');
  });

  it('treats a hanging dependency as down', async () => {
    db.mockReturnValue(new Promise(() => {}));
    await ready().expect(503);
  });

  it('stays live when dependencies are down', async () => {
    db.mockRejectedValue(new Error('refused'));
    await request(app.getHttpServer()).get('/api/health/live').expect(200);
  });

  it('uses the shared error body and echoes a valid request id', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .set('x-request-id', 'test-request-1')
      .expect(404);
    expect(apiErrorSchema.parse(res.body).error).toMatchObject({
      code: 'NOT_FOUND',
      requestId: 'test-request-1',
    });
  });

  it.each([
    ['broken JSON', '{bad', 400],
    ['a body that is too large', JSON.stringify('a'.repeat(200_000)), 413],
  ])('gives %s the shared error body', async (_, body, status) => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/nope')
      .set('content-type', 'application/json')
      .send(body)
      .expect(status);
    expect(apiErrorSchema.parse(res.body).error.requestId).toBe(res.headers['x-request-id']);
  });

  it('replaces an unsafe request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope').set('x-request-id', '<x>');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a route that does not say who may call it', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/boom/no-rule').expect(500);
    expect(res.text).not.toContain('reached');
  });

  it('hides the message of unexpected errors', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/boom').expect(500);
    expect(apiErrorSchema.parse(res.body).error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.text).not.toContain('hunter2');
  });
});
