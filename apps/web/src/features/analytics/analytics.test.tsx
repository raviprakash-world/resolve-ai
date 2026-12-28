import type { AnalyticsOverview, SlaAnalytics, TicketAnalytics } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/query-client';
import { localDay } from '@/lib/dates';
import { AnalyticsPage } from './analytics-page';

const api = vi.hoisted(() => vi.fn());
const can = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/layouts/app-shell', () => ({ useWorkspace: () => ({ organizationId: 'org', can }) }));

const overview: AnalyticsOverview = {
  created: 1200,
  solved: 0,
  open: 4,
  pending: 2,
  firstResponseSeconds: 5400,
  resolutionSeconds: null,
  ratings: { helpful: 0, total: 0 },
  chats: { ai: 3, person: 1, unanswered: 0 },
};
const tickets: TicketAnalytics = {
  trend: { days: 1, points: [{ date: '2026-03-02', created: 5, solved: 0 }] },
  byCategory: [
    { key: null, count: 1 },
    { key: 'billing', count: 4 },
  ],
  byPriority: [{ key: 'high', count: 5 }],
  byStatus: [{ key: 'open', count: 5 }],
};
const sla: SlaAnalytics = {
  response: { met: 2, missed: 1 },
  resolution: { met: 0, missed: 0 },
  trend: {
    days: 1,
    points: [
      { date: '2026-03-01', met: 0, missed: 0 },
      { date: '2026-03-02', met: 2, missed: 1 },
    ],
  },
};

beforeEach(() => {
  queryClient.clear();
  can.mockReturnValue(false);
  const reports: Record<string, unknown> = { overview, tickets, sla };
  api.mockReset().mockImplementation((path: string) => {
    const name = /^\/analytics\/(\w+)\?/.exec(path)![1]!;
    return Promise.resolve({ data: reports[name] });
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AnalyticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
});

const valueOf = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).nextElementSibling?.firstElementChild?.textContent;

it('never shows a missing number as zero', async () => {
  await screen.findByText('New tickets');
  expect(valueOf('Time to first response')).toBe('1h 30m');
  expect(valueOf('Time to solve')).toBe('None yet');
  expect(valueOf('Chats solved by AI')).toBe('75%');
  expect(valueOf('Helpful AI answers')).toBe('None yet');
  const panel = await screen.findByRole('region', { name: 'Deadlines met' });
  // All deadlines, and those for the first response.
  expect(await within(panel).findAllByText('2 met, 1 missed')).toHaveLength(2);
  const rows = within(panel).getAllByRole('row', { hidden: true });
  expect(rows.map((r) => r.lastElementChild!.textContent)).toEqual([
    'Deadlines met',
    'None',
    '67%',
  ]);
});

it('puts the largest category first, and lists priorities without tickets', async () => {
  const texts = (list: HTMLElement) =>
    within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
  expect(texts(await screen.findByRole('list', { name: 'By category' }))).toEqual([
    'Billing4',
    'Not set1',
  ]);
  expect(texts(screen.getByRole('list', { name: 'By priority' }))).toEqual([
    'Critical0',
    'High5',
    'Medium0',
    'Low0',
  ]);
});

it('asks for the chosen period, and for people only when that is allowed', async () => {
  const last = () => new URLSearchParams((api.mock.lastCall![0] as string).split('?')[1]);
  await screen.findByText('New tickets');
  expect([last().get('from'), last().get('to')]).toEqual([localDay(29), localDay(0)]);
  await userEvent.selectOptions(screen.getByLabelText('Period'), 'Last 7 days');
  await vi.waitFor(() => expect(last().get('from')).toBe(localDay(6)));
  expect(api.mock.calls.some(([path]) => (path as string).includes('agents'))).toBe(false);
  expect(screen.queryByRole('region', { name: 'People' })).toBeNull();
});
