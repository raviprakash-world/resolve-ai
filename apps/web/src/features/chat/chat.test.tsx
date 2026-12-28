import type { ChatMessage } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { RequestError } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { ChatPage } from './chat-page';

const publicApi = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({ onChange: () => {} }));
vi.mock('@/lib/socket', () => ({
  useSocket: (_key: unknown, _auth: unknown, onChange: () => void) => {
    live.onChange = onChange;
    return null;
  },
  useTyping: () => ({ isTyping: false, sendTyping: vi.fn() }),
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), publicApi }));

const message = (more: Partial<ChatMessage>): ChatMessage => ({
  id: crypto.randomUUID(),
  role: 'assistant',
  by: null,
  text: 'x',
  at: new Date().toISOString(),
  sources: [],
  followUps: [],
  needsPerson: false,
  helpful: null,
  ...more,
});
/** Answers by the end of the path; an Error is thrown. */
let answers: Record<string, unknown>;
beforeEach(() => {
  queryClient.clear();
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  answers = {
    '/chat/org': { data: { name: 'Acme', isTeamAvailable: false } },
    '/chat/org/conversations': { data: { token: 'secret' } },
  };
  publicApi.mockReset().mockImplementation((path: string) => {
    const answer = answers[path];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
});
const open = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/chat/org']}>
        <Routes>
          <Route path="/chat/:organizationId" element={<ChatPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Acme' });
};
const ask = (text: string) =>
  userEvent.type(screen.getByLabelText('Your question'), `${text}{Enter}`);

it('shows a formatted answer with its source, but loads no pictures', async () => {
  answers['/chat/org/messages'] = {
    data: [
      message({ role: 'customer', text: 'How long?' }),
      message({
        text: '**30 days** ![x](https://evil.example/x.png) <script>bad()</script>',
        sources: [{ documentName: 'policy.pdf', heading: null, page: 2 }],
        followUps: ['And refunds?'],
      }),
    ],
  };
  await open();
  await ask('How long?');
  expect(await screen.findByText('30 days')).toHaveProperty('tagName', 'STRONG');
  expect(screen.getByText('Source: policy.pdf, page 2')).toBeVisible();
  expect(document.querySelector('img, script')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'And refunds?' }));
  expect(publicApi).toHaveBeenLastCalledWith(
    '/chat/org/messages',
    { text: 'And refunds?' },
    expect.objectContaining({ conversationToken: 'secret' }),
  );
});

it('keeps a question that failed, and passes it on to a person', async () => {
  answers['/chat/org/messages'] = new RequestError(503, 'CHAT_UNAVAILABLE', 'Not right now');
  answers['/chat/org/ticket'] = { data: { ticketNumber: 7 } };
  await open();
  await ask('Where is my parcel?');
  expect(await screen.findByText('Not right now')).toBeVisible();
  expect(screen.getByText('Where is my parcel?')).toBeVisible();
  await userEvent.click(screen.getAllByRole('button', { name: 'Talk to a person' })[0]!);
  expect(screen.getByLabelText('How can we help?')).toHaveValue('Where is my parcel?');
  await userEvent.type(screen.getByLabelText('Your name'), 'Noor');
  await userEvent.type(screen.getByLabelText('Email'), 'noor@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('status')).toHaveTextContent('#7');
  expect(screen.queryByRole('button', { name: 'Talk to a person' })).toBeNull();
});

it('starts a new conversation when the old one is gone', async () => {
  sessionStorage.setItem('/chat/org', 'old');
  answers['/chat/org/messages'] = new RequestError(404, 'CONVERSATION_NOT_FOUND', 'Ended');
  await open();
  expect(await screen.findByText(/Ask a question/)).toBeVisible();
  expect(sessionStorage.getItem('/chat/org')).toBeNull();
});

it('tells whether someone is there, and keeps the chat when that cannot be checked', async () => {
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, retry: false } });
  await open();
  await userEvent.click(screen.getByRole('button', { name: 'Talk to a person' }));
  await userEvent.type(screen.getByLabelText('Your name'), 'Noor');
  expect(screen.getByText(/^Nobody from our team is here right now/)).toBeVisible();
  answers['/chat/org'] = { data: { name: 'Acme', isTeamAvailable: true } };
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(/^Someone from our team is here now/)).toBeVisible();
  answers['/chat/org'] = new TypeError('No connection');
  await act(async () => {
    await queryClient.refetchQueries();
    // The page is drawn again a moment later.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  queryClient.setDefaultOptions(defaults);
  expect(queryClient.getQueryState(['chat-info', 'org'])?.status).toBe('error');
  expect(screen.getByLabelText('Your name')).toHaveValue('Noor');
});

it('says so when the chat is off', async () => {
  answers['/chat/org'] = new RequestError(404, 'NOT_FOUND', 'x');
  await expect(open()).rejects.toThrow();
  expect(screen.getByText('This chat is not available')).toBeVisible();
});

it('shows a person who joins, and what they write, once', async () => {
  sessionStorage.setItem('/chat/org', 'secret');
  const question = message({ role: 'customer', text: 'Hello?' });
  const chat = { messages: [question], ticketNumber: null, agentName: null };
  answers['/chat/org/messages'] = { data: chat };
  await open();
  expect(await screen.findByText('Hello?')).toBeVisible();

  const reply = message({ role: 'agent', by: 'Ann', text: '<b>Hi</b>', followUps: ['x'] });
  answers['/chat/org/messages'] = {
    data: { ...chat, messages: [question, reply], agentName: 'Ann' },
  };
  act(() => live.onChange());
  expect(await screen.findByText('You are talking to Ann.')).toBeVisible();
  expect(screen.getByText('<b>Hi</b>')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'x' })).toBeNull();

  // The answer to a message can arrive after an update that already has it.
  answers['/chat/org/messages'] = { data: [reply] };
  await ask('Thanks');
  expect(await screen.findAllByText('<b>Hi</b>')).toHaveLength(1);
});
