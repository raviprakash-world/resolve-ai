import type { Chat, ChatMessage, Page, Ticket, TicketSummary } from '@resolveai/shared';
import { RedisService } from '../../src/database/redis.service.js';
import { AiError } from '../../src/modules/ai/ai.client.js';
import { type Client, startApp, type TestApp } from './harness.js';

const REFUNDS = 'refund within thirty days';
type Visitor = Awaited<ReturnType<TestApp['newConversation']>>;

describe('customer chat', () => {
  let t: TestApp;
  let admin: Client;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    admin = await t.newOrganization();
    await admin.patch('/organization', { chatEnabled: true }).expect(204);
  });
  afterAll(() => t.app.close());

  const document = async (name: string, text: string, isPublic: boolean) => {
    const res = await admin.upload('post', '/knowledge/documents', name, text).expect(201);
    const { id } = (res.body as { data: { id: string } }).data;
    await admin.indexed(name);
    if (isPublic) await admin.patch(`/knowledge/documents/${id}`, { isPublic }).expect(204);
    return id;
  };
  const start = () => t.newConversation(admin.organizationId);
  const ask = async (visitor: Visitor, text: string) => {
    const res = await visitor.post('/messages', { text }).expect(201);
    return (res.body as { data: [ChatMessage, ChatMessage] }).data;
  };
  const history = async (visitor: Visitor) =>
    ((await visitor.get('/messages').expect(200)).body as { data: Chat }).data;
  const noor = { name: 'Noor', email: 'noor@example.com', message: 'Where is my refund?\nHelp' };
  const tickets = async () => ((await admin.get('/tickets')).body as Page<TicketSummary>).data;
  const ticket = async (id: string) =>
    ((await admin.get(`/tickets/${id}`).expect(200)).body as { data: Ticket }).data;

  it('is off until an admin turns it on, and can be turned off again', async () => {
    const other = await t.newOrganization('Quiet');
    const outside = t.visitor(other.organizationId);
    await outside.get('').expect(404);
    await outside.post('/conversations').expect(404);

    const visitor = await start();
    const agent = await t.newMember(admin, 'support_agent');
    await agent.patch('/organization', { chatEnabled: false }).expect(403);
    await admin.patch('/organization', { chatEnabled: false }).expect(204);
    await visitor.get('/messages').expect(404);
    await visitor.post('/messages', { text: 'x' }).expect(404);
    await visitor.post('/ticket', noor).expect(404);
  });

  it('answers with the source, and keeps the conversation', async () => {
    await document('policy.txt', REFUNDS, true);
    const visitor = await start();
    const [question, answer] = await ask(visitor, REFUNDS);
    expect(question).toMatchObject({ role: 'customer', text: REFUNDS, needsPerson: false });
    expect(answer).toMatchObject({
      role: 'assistant',
      text: REFUNDS,
      sources: [{ documentName: 'policy.txt', heading: null, page: 1 }],
      followUps: ['What else?'],
      needsPerson: false,
    });
    expect(question.at < answer.at).toBe(true);
    expect(await history(visitor)).toEqual({ messages: [question, answer], ticketNumber: null });
  });

  it('never uses a document that is not shared, also not after it is taken back', async () => {
    const id = await document('salaries.txt', REFUNDS, false);
    const visitor = await start();
    const refused = { text: 'I am not sure', sources: [], needsPerson: true };
    expect((await ask(visitor, REFUNDS))[1]).toMatchObject(refused);
    expect(t.questions.at(-1)!.passages).toEqual([]);

    await admin.patch(`/knowledge/documents/${id}`, { isPublic: true }).expect(204);
    expect((await ask(visitor, REFUNDS))[1].text).toBe(REFUNDS);
    // A new version of a shared document stays shared: it is the same document.
    await admin.patch(`/knowledge/documents/${id}`, { isPublic: false }).expect(204);
    expect((await ask(visitor, REFUNDS))[1]).toMatchObject(refused);

    const agent = await t.newMember(admin, 'support_agent');
    await agent.patch(`/knowledge/documents/${id}`, { isPublic: true }).expect(403);
  });

  it('searches a follow-up together with the question before it', async () => {
    await document('policy.txt', REFUNDS, true);
    const visitor = await start();
    await ask(visitor, REFUNDS);
    expect((await ask(visitor, 'really'))[1].text).toBe(REFUNDS);
    expect((await ask(await start(), 'really'))[1].needsPerson).toBe(true);
  });

  it('sends the AI a short history and a summary, however long the conversation is', async () => {
    const visitor = await start();
    for (let i = 1; i <= 5; i++) await ask(visitor, `question ${i}`);
    const { history: recent, summary, company } = t.questions.at(-1)!;
    expect(company).toBe('Acme');
    expect(recent.filter((m) => m.role === 'customer').map((m) => m.text)).toEqual([
      'question 2',
      'question 3',
      'question 4',
    ]);
    expect(summary).toBe('They asked: question 4');
  });

  it('does not push people to a person for small talk', async () => {
    expect((await ask(await start(), 'hello'))[1].needsPerson).toBe(false);
  });

  it('hides why the AI failed, stores nothing half, and still reaches a person', async () => {
    const visitor = await start();
    t.aiErrors.push(new AiError('GEMINI_API_KEY is missing', true));
    const res = await visitor.post('/messages', { text: 'x' }).expect(503);
    expect(res.text).toContain('CHAT_UNAVAILABLE');
    expect(res.text).not.toContain('GEMINI');
    expect((await history(visitor)).messages).toEqual([]);
    await visitor.post('/ticket', noor).expect(201);
    expect(await tickets()).toHaveLength(1);
  });

  it('opens a conversation only with its own token', async () => {
    const visitor = await start();
    const [, answer] = await ask(visitor, 'private');
    const { organizationId } = admin;
    const strangers = [t.visitor(organizationId), t.visitor(organizationId, 'guess')];
    for (const stranger of [...strangers, await start()]) {
      expect((await stranger.get('/messages')).text).not.toContain('private');
      await stranger.put(`/messages/${answer.id}/feedback`, { helpful: true }).expect(404);
    }
    for (const stranger of strangers) {
      await stranger.post('/messages', { text: 'x' }).expect(404);
      await stranger.post('/ticket', noor).expect(404);
    }
  });

  it('stores the rating of an answer, not of a question', async () => {
    const visitor = await start();
    const [question, answer] = await ask(visitor, 'x');
    await visitor.put(`/messages/${answer.id}/feedback`, { helpful: false }).expect(204);
    await visitor.put(`/messages/${question.id}/feedback`, { helpful: false }).expect(404);
    expect((await history(visitor)).messages.map((m) => m.helpful)).toEqual([null, false]);
  });

  it('turns the chat into one ticket, also after a double click', async () => {
    const visitor = await start();
    await ask(visitor, 'first question');
    const results = await Promise.all([1, 2, 3].map(() => visitor.post('/ticket', noor)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(results.map((r) => r.body as object)).toEqual(
      Array(3).fill({ data: { ticketNumber: 1 } }),
    );
    expect((await history(visitor)).ticketNumber).toBe(1);

    const all = await tickets();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ subject: 'Where is my refund?', customer: { name: 'Noor' } });
    await ask(visitor, 'later question');
    const full = await ticket(all[0]!.id);
    expect(full.description).toBe(noor.message);
    expect(full.timeline).toMatchObject([{ type: 'created', by: 'Noor' }]);
    expect(full.conversation!.map((m) => m.text)).toEqual([
      'first question',
      'I am not sure',
      'later question',
      'I am not sure',
    ]);
  });

  it('uses a known customer, but neither changes nor reveals them', async () => {
    const known = { name: 'Noor Haddad', email: noor.email, phone: '555-1234' };
    await admin.post('/customers', known).expect(201);
    const res = await (await start()).post('/ticket', noor).expect(201);
    expect(res.body).toEqual({ data: { ticketNumber: 1 } });
    expect(res.text).not.toContain('Haddad');
    const [first] = await tickets();
    expect((await ticket(first!.id)).customer).toMatchObject(known);
  });

  it('creates one customer when two chats use a new address at the same time', async () => {
    const visitors = await Promise.all([start(), start(), start()]);
    for (const res of await Promise.all(visitors.map((v) => v.post('/ticket', noor)))) {
      expect(res.status).toBe(201);
    }
    const customers = (await admin.get('/customers')).body as Page<object>;
    expect(customers.meta.total).toBe(1);
    expect((await tickets()).map((one) => one.number).sort()).toEqual([1, 2, 3]);
  });

  it('refuses bad input', async () => {
    const visitor = await start();
    await visitor.post('/messages', { text: ' ' }).expect(400);
    await visitor.post('/messages', { text: 'x'.repeat(1_001) }).expect(400);
    await visitor.post('/ticket', { ...noor, email: 'nope' }).expect(400);
    await t.visitor('not-a-uuid').get('').expect(400);
  });

  it('limits each visitor, and what all strangers together can cost', async () => {
    const visitor = await start();
    for (let i = 0; i < 60; i++) await visitor.post('/messages', { text: ' ' }).expect(400);
    // Guards run before validation, so those calls counted.
    await visitor.post('/messages', { text: 'x' }).expect(429);

    await t.clearRateLimits();
    await t.app.get(RedisService).client.set(`rate:chat:${admin.organizationId}`, 1_000);
    const asked = t.questions.length;
    await visitor.post('/messages', { text: 'x' }).expect(429);
    expect(t.questions).toHaveLength(asked);
    await visitor.post('/ticket', noor).expect(201);
  });
});
