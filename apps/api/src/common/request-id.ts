import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SAFE_REQUEST_ID = /^[\w-]{8,64}$/;
const storage = new AsyncLocalStorage<string>();

/** The ID of the request being handled, for logs, error bodies and calls to other services. */
export const currentRequestId = () => storage.getStore();

/** Must be the first middleware: reading the body can already fail. */
export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader('x-request-id', id);
  storage.run(id, next);
}
