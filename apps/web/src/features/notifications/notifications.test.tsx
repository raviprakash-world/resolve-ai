import type { Notification, NotificationPage } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { Toaster } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/query-client';
import { useNotifier } from './notifications-api';
import { NotificationSettings } from './notification-settings';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/layouts/app-shell', () => ({
  useWorkspace: () => ({
    organizationId: 'org',
    membership: { organization: { name: 'Acme' } },
  }),
}));
beforeEach(() => {
  queryClient.clear();
  api.mockReset();
});

const notification = (second: number, fields: Partial<Notification> = {}): Notification => ({
  id: String(second),
  kind: 'ticket_assigned',
  ticket: { id: 't1', number: 1, subject: `Subject ${second}` },
  by: 'Ann',
  status: null,
  at: new Date(second * 1_000).toISOString(),
  isRead: false,
  ...fields,
});

function Unread() {
  return <output>{useNotifier('org', null)}</output>;
}

it('announces only what is new, and unread', async () => {
  const load = async (...data: Notification[]) => {
    const meta = { page: 1, pageSize: 25, total: data.length, unread: data.length };
    api.mockResolvedValue({ data, meta } satisfies NotificationPage);
    await act(() => queryClient.invalidateQueries());
  };
  const drawn = (count: number) => screen.findByText(String(count), { selector: 'output' });
  await load(notification(1));
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Unread />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await drawn(1);
  expect(screen.queryByText('Subject 1')).toBeNull();

  const seen = notification(2, { isRead: true });
  await load(seen, notification(1));
  await drawn(2);
  expect(screen.queryByText('Subject 2')).toBeNull();
  await load(notification(3), seen, notification(1));
  await drawn(3);
  expect(await screen.findByText('Ann assigned a ticket to you')).toBeVisible();
  expect(screen.getByText('Subject 3')).toBeVisible();
  await load(notification(5), notification(4), notification(3), seen);
  await drawn(4);
  expect(await screen.findByText('2 new notifications')).toBeVisible();
});

it('saves a choice, and shows the old one again if that fails', async () => {
  const settings = { ticket_assigned: 'email', ticket_status: 'app', ticket_created: 'app' };
  api.mockImplementation((_path: string, { method }: { method?: string }) =>
    method ? Promise.reject(new Error('No connection')) : Promise.resolve({ data: settings }),
  );
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationSettings />
    </QueryClientProvider>,
  );
  const select = await screen.findByLabelText('A new ticket arrives');
  await userEvent.selectOptions(select, 'off');
  expect(api).toHaveBeenCalledWith(
    '/notifications/settings',
    expect.objectContaining({ method: 'PUT', body: { ...settings, ticket_created: 'off' } }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  expect(select).toHaveValue('app');
});
