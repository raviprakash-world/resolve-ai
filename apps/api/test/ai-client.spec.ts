import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { requestId } from '../src/common/request-id.js';
import type { Env } from '../src/config/env.js';
import { AiClient } from '../src/modules/ai/ai.client.js';

describe('AiClient', () => {
  let server: Server;
  let received: IncomingHttpHeaders;
  let client: AiClient;

  beforeAll(async () => {
    server = createServer((req, res) => {
      received = req.headers;
      res.writeHead(req.headers['x-internal-key'] === 'right' ? 200 : 401).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  beforeEach(() => use('right'));
  afterAll(() => new Promise((done) => server.close(done)));

  function use(key: string) {
    const { port } = server.address() as AddressInfo;
    const env = { AI_SERVICE_URL: `http://127.0.0.1:${port}`, INTERNAL_API_KEY: key };
    client = new AiClient(env as Env);
  }

  it('sends the internal key and the ID of the current request', async () => {
    await new Promise<void>((resolve, reject) => {
      const req = { headers: { 'x-request-id': 'trace-me-123' } } as unknown as Request;
      const res = { setHeader: () => res } as unknown as Response;
      const next = (() => void client.ping().then(resolve, reject)) as NextFunction;
      requestId(req, res, next);
    });
    expect(received['x-request-id']).toBe('trace-me-123');
  });

  it('fails when the AI service refuses the key', async () => {
    use('wrong');
    await expect(client.ping()).rejects.toThrow('401');
  });
});
