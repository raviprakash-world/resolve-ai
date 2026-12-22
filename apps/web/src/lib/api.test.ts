import { beforeEach, expect, it, vi } from 'vitest';

const fetchMock = vi.fn<typeof fetch>();
let api: typeof import('./api').api;

beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  // A new module each time: the access token lives inside it.
  vi.resetModules();
  ({ api } = await import('./api'));
});

const error = (status: number, code: string) =>
  Response.json({ error: { code, message: code, requestId: 'r' } }, { status });
const paths = () => fetchMock.mock.calls.map(([url]) => url as string);

/** A server that accepts only the newest access token. */
function server() {
  let current = 0;
  fetchMock.mockImplementation((url, init) => {
    if (url === '/api/v1/auth/refresh') {
      return Promise.resolve(Response.json({ data: { accessToken: `token-${++current}` } }));
    }
    const valid = new Headers(init?.headers).get('authorization') === `Bearer token-${current}`;
    return Promise.resolve(valid ? Response.json({ data: 'ok' }) : error(401, 'UNAUTHORIZED'));
  });
  return { expireToken: () => void current++ };
}

it('refreshes once for several calls at the same time', async () => {
  const { expireToken } = server();
  await Promise.all([api('/a'), api('/b'), api('/c')]);
  expect(paths().filter((p) => p.endsWith('/refresh'))).toHaveLength(1);

  expireToken();
  fetchMock.mockClear();
  await expect(Promise.all([api('/a'), api('/b')])).resolves.toEqual([
    { data: 'ok' },
    { data: 'ok' },
  ]);
  expect(paths().filter((p) => p.endsWith('/refresh'))).toHaveLength(1);
});

it('reports 401 once when there is no session, without looping', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(error(401, 'UNAUTHORIZED')));
  await expect(api('/a')).rejects.toMatchObject({ status: 401 });
  expect(paths()).toEqual(['/api/v1/auth/refresh']);
});

it('does not mistake an unreachable server for a missing session', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(api('/a')).rejects.toMatchObject({ status: 0 });
  fetchMock.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
  await expect(api('/a')).rejects.toMatchObject({ status: 0 });
});
