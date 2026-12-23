import type { ReplySuggestion, Ticket, TimelineItem } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/query-client';
import { ReplyForm } from './reply-form';
import { describeChange, isSetByAi, Timeline } from './timeline';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/layouts/app-shell', () => ({ useWorkspace: () => ({ organizationId: 'org' }) }));

const show = (customer: Partial<Ticket['customer']>) => {
  const ticket = {
    id: 't1',
    customer: { email: 'cleo@example.com', isDeleted: false, ...customer },
  };
  render(
    <QueryClientProvider client={queryClient}>
      <ReplyForm ticket={ticket as Ticket} />
    </QueryClientProvider>,
  );
};
beforeEach(() => void api.mockReset().mockResolvedValue(undefined));

it('sends a note as internal, and says who can read each kind', async () => {
  show({});
  expect(screen.getByText('Goes to cleo@example.com by email.')).toBeVisible();
  await userEvent.click(screen.getByRole('radio', { name: 'Internal note' }));
  await userEvent.type(screen.getByLabelText('Note'), 'Careful');
  await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
  expect(api).toHaveBeenCalledWith(
    '/tickets/t1/reply',
    expect.objectContaining({ body: { body: 'Careful', isInternal: true } }),
  );
});

it('keeps the text when sending fails', async () => {
  api.mockRejectedValue(new Error('The reply was not sent'));
  show({});
  await userEvent.type(screen.getByLabelText('Reply'), 'Long answer');
  await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The reply was not sent');
  expect(screen.getByLabelText('Reply')).toHaveValue('Long answer');
});

it('offers only notes when the customer has no email address', () => {
  show({ email: null });
  expect(screen.getByRole('radio', { name: 'Reply to customer' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add note' })).toBeEnabled();
});

const suggestion: ReplySuggestion = {
  summary: 'Wants a refund.',
  reply: 'Hello Cleo, it takes 5 days.',
  nextAction: 'Check the payment.',
  sources: [
    { documentName: 'policy.pdf', heading: null, page: 2, isPublic: true },
    { documentName: 'margins.txt', heading: null, page: null, isPublic: false },
  ],
};

it('adds a draft to what is typed, and sends nothing by itself', async () => {
  api.mockResolvedValue({ data: suggestion });
  show({});
  await userEvent.type(screen.getByLabelText('Reply'), 'My words');
  await userEvent.click(screen.getByRole('button', { name: 'Suggest reply' }));
  expect(await screen.findByText('policy.pdf, page 2')).toBeVisible();
  expect(screen.getByText('(not shared with customers)')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Write another' }));
  expect(api).toHaveBeenLastCalledWith(
    '/tickets/t1/suggestion',
    expect.objectContaining({ body: { previous: suggestion.reply } }),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Use as draft' }));
  expect(screen.getByLabelText('Reply')).toHaveValue(`My words\n\n${suggestion.reply}`);
  expect(api).not.toHaveBeenCalledWith('/tickets/t1/reply', expect.anything());
});

it('warns when no document supports a draft, and offers none for notes', async () => {
  api.mockResolvedValue({ data: { ...suggestion, sources: [] } });
  show({});
  await userEvent.click(screen.getByRole('button', { name: 'Suggest reply' }));
  expect(await screen.findByText(/No document answers this/)).toBeVisible();
  await userEvent.click(screen.getByRole('radio', { name: 'Internal note' }));
  expect(screen.queryByRole('region', { name: 'Suggested reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Suggest reply' })).toBeNull();
});

it.each([
  [{ field: 'status', from: 'open', to: 'in_progress' }, 'changed status from Open to In progress'],
  [{ field: 'category', from: null, to: 'billing' }, 'changed category from not set to Billing'],
  [{ field: 'assignee', from: 'Ann', to: null }, 'took it away from Ann'],
  [{ field: 'assignee', from: 'Ann', to: 'Ben' }, 'assigned it to Ben'],
] as const)('describes %o', (change, text) => expect(describeChange(change)).toBe(text));

it('marks what the AI chose, until a person changes it', () => {
  const at = new Date().toISOString();
  const ai: TimelineItem = {
    kind: 'activity',
    id: '1',
    by: 'AI',
    at,
    type: 'classified',
    changes: [{ field: 'priority', from: null, to: 'high' }],
  };
  const person: TimelineItem = {
    ...ai,
    id: '2',
    by: 'Ann',
    type: 'updated',
    changes: [{ field: 'priority', from: 'high', to: 'low' }],
  };
  expect(isSetByAi([ai], 'priority')).toBe(true);
  expect(isSetByAi([ai], 'category')).toBe(false);
  expect(isSetByAi([ai, person], 'priority')).toBe(false);
  render(<Timeline items={[ai]} />);
  expect(screen.getByText(/AI set priority to High/)).toBeVisible();
});
