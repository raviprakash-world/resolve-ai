import type { Readiness } from '@resolveai/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SystemStatusPage } from './system-status-page';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

const answer = (status: number, data: Readiness) => Response.json({ data }, { status });
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SystemStatusPage />
    </QueryClientProvider>,
  );

it('shows a loading state, then the healthy state', async () => {
  fetchMock.mockResolvedValue(
    answer(200, { status: 'ok', checks: { database: 'up', redis: 'up', ai: 'up' } }),
  );
  show();
  expect(screen.getByText('Checking services…')).toBeInTheDocument();
  expect(await screen.findByText('All systems running')).toBeInTheDocument();
  expect(screen.getAllByText('Up')).toHaveLength(3);
});

it('reads the checks from a 503 answer', async () => {
  fetchMock.mockResolvedValue(
    answer(503, { status: 'unavailable', checks: { database: 'down', redis: 'up', ai: 'up' } }),
  );
  show();
  expect(await screen.findByText('ResolveAI is unavailable')).toBeInTheDocument();
  expect(screen.getAllByText('Down')).toHaveLength(1);
});

it('reports a frozen API instead of waiting', async () => {
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  fetchMock.mockImplementation(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  show();
  expect(screen.getByText('Checking services…')).toBeInTheDocument();
  timeout.abort();
  expect(await screen.findByText('Can’t reach the API')).toBeInTheDocument();
});

it('explains an unreachable API and recovers on retry', async () => {
  fetchMock.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
  fetchMock.mockResolvedValue(
    answer(200, { status: 'degraded', checks: { database: 'up', redis: 'up', ai: 'down' } }),
  );
  show();
  expect(await screen.findByText('Can’t reach the API')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(await screen.findByText('AI service is down')).toBeInTheDocument();
});
