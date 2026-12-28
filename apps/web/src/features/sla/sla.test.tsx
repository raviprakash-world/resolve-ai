import { DEFAULT_SLA_POLICY } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/query-client';
import { Deadlines } from './deadline';
import { formatDuration, parseDuration } from './duration';
import { SlaSettings } from './sla-settings';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/layouts/app-shell', () => ({ useWorkspace: () => ({ organizationId: 'org' }) }));

beforeEach(() => {
  queryClient.clear();
  api.mockReset().mockResolvedValue({ data: DEFAULT_SLA_POLICY });
});

it.each([
  ['30m', 30],
  ['2h', 120],
  ['1h 30m', 90],
  ['', null],
  ['2', null],
  ['1.5h', null],
  ['30m 1h', null],
])('reads the duration "%s"', (text, minutes) => {
  expect(parseDuration(text)).toBe(minutes);
  if (minutes) expect(formatDuration(minutes)).toBe(text);
});

it('says which deadline is met, late or paused', () => {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const show = (response: number, firstResponseAt: string | null, resolution: number | null) =>
    render(
      <Deadlines
        ticket={{
          firstResponseAt,
          resolvedAt: null,
          deadlines: {
            responseDueAt: at(response),
            resolutionDueAt: resolution === null ? null : at(resolution),
          },
        }}
      />,
    );
  const { unmount } = show(-5, null, 180);
  expect(screen.getByText('Late, was due 5 minutes ago')).toBeVisible();
  expect(screen.getByText('Due in 3 hours')).toBeVisible();
  unmount();
  show(-5, at(-1), null);
  expect(screen.getByText('Too late')).toBeVisible();
  expect(screen.getByText(/^Paused/)).toBeVisible();
});

it('saves targets and working hours, and explains what is wrong', async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <SlaSettings />
    </QueryClientProvider>,
  );
  const field = await screen.findByLabelText('Critical: first response');
  expect(field).toHaveValue('15m');
  await userEvent.clear(field);
  await userEvent.type(field, 'soon');
  await userEvent.click(screen.getByRole('button', { name: 'Save deadlines' }));
  expect(await screen.findByText('Write it like 30m, 2h or 1h 30m')).toBeVisible();
  await userEvent.clear(field);
  await userEvent.type(field, '3h');
  expect(await screen.findByText('Must not be shorter than the first response')).toBeVisible();
  await userEvent.clear(field);
  await userEvent.type(field, '10m');
  await userEvent.click(screen.getByLabelText('Count only working hours'));
  await userEvent.click(screen.getByLabelText('Fri'));
  await userEvent.selectOptions(screen.getByLabelText('Time zone'), 'Europe/Berlin');
  await userEvent.click(screen.getByRole('button', { name: 'Save deadlines' }));
  const { targets } = DEFAULT_SLA_POLICY;
  await vi.waitFor(() =>
    expect(api).toHaveBeenCalledWith('/organization/sla', {
      method: 'PUT',
      organizationId: 'org',
      body: {
        isEnabled: true,
        targets: { ...targets, critical: { response: 10, resolution: 120 } },
        hours: { timeZone: 'Europe/Berlin', days: [1, 2, 3, 4], from: '09:00', to: '17:00' },
      },
    }),
  );
});
