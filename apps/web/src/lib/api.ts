import { type ApiError, apiErrorSchema, type Session } from '@resolveai/shared';

/** Any failed call. `status` is 0 when no usable answer arrived at all. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  organizationId?: string;
  signal?: AbortSignal;
  /** The secret of a visitor's chat. */
  conversationToken?: string;
  /** Milliseconds. */
  timeout?: number;
}

// Only in memory: anything in localStorage could be read by an injected script.
let accessToken: string | null = null;
let refreshing: Promise<string> | null = null;

// A sign-in or sign-out in one tab must not leave other tabs working with the old account.
const otherTabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('session') : null;
if (otherTabs) otherTabs.onmessage = () => location.reload();

export function setSession(session: Session | null) {
  accessToken = session?.accessToken ?? null;
  otherTabs?.postMessage('changed');
}

/** For calls that need no sign-in. Sends POST unless `options` say otherwise. */
export async function publicApi<T = void>(
  path: string,
  body?: unknown,
  options?: Options,
): Promise<T> {
  return read<T>(await send(path, { method: 'POST', body, ...options }));
}

/** For the live connection. An expired one is refused there: ask for a new one then. */
export const getAccessToken = async () => accessToken ?? (await refresh());

export function renewAccessToken() {
  accessToken = null;
  return refresh();
}

/** Signs the call, and gets a new access token first when there is none or it has expired. */
export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  const token = await getAccessToken();
  let res = await send(path, options, token);
  if (res.status === 401) {
    // Another call may already have replaced the expired token.
    if (accessToken === token) accessToken = null;
    res = await send(path, options, await getAccessToken());
  }
  return read<T>(res);
}

/**
 * Each refresh token works once, and using one twice ends the session. So calls in this tab share
 * one refresh, and the lock keeps other tabs waiting until the browser has the new cookie.
 */
function refresh() {
  const run = async () => {
    const session = await read<{ data: Session }>(await send('/auth/refresh', { method: 'POST' }));
    return (accessToken = session.data.accessToken);
  };
  // navigator.locks does not exist on plain http, except on localhost.
  const locks = navigator.locks as LockManager | undefined;
  refreshing ??= (locks ? locks.request('refresh-session', run) : run()).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function send(path: string, options: Options, token?: string) {
  const { method = 'GET', body, organizationId, conversationToken, signal } = options;
  const headers = new Headers();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (organizationId) headers.set('x-organization-id', organizationId);
  if (conversationToken) headers.set('x-conversation-token', conversationToken);
  const isFile = body instanceof FormData; // the browser sets its content type
  if (body !== undefined && !isFile) headers.set('content-type', 'application/json');
  const timeout = AbortSignal.timeout(options.timeout ?? (isFile ? 300_000 : 15_000));
  try {
    return await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined || isFile ? body : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw unreachable();
  }
}

async function read<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (res.ok && body) return body as T;
  const parsed = apiErrorSchema.safeParse(body);
  if (!parsed.success) throw unreachable();
  const { code, message }: ApiError['error'] = parsed.data.error;
  throw new RequestError(res.status, code, message);
}

const unreachable = () =>
  new RequestError(0, 'UNREACHABLE', 'Can’t reach ResolveAI. Check your connection and try again.');
