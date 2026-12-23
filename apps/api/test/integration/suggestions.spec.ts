import type { ReplySuggestion } from '@resolveai/shared';
import { AiError } from '../../src/modules/ai/ai.client.js';
import { type Client, startApp, type TestApp } from './harness.js';

const contact = { name: 'Noor', email: 'noor@example.com', message: 'refund please' };
const id = (res: { body: unknown }) => (res.body as { data: { id: string } }).data.id;

describe('suggested replies', () => {
  let t: TestApp;
  let admin: Client;
  let ticket: string;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    t.drafts.length = 0;
    admin = await t.newOrganization();
    const customer = await admin.post('/customers', { name: 'Cleo', email: 'cleo@example.com' });
    const body = { customerId: id(customer), subject: 'refund', description: 'within thirty days' };
    ticket = `/tickets/${id(await admin.post('/tickets', body).expect(201))}`;
  });
  afterAll(() => t.app.close());

  const suggest = async (body = {}, who = admin) =>
    ((await who.post(`${ticket}/suggestion`, body).expect(200)).body as { data: ReplySuggestion })
      .data;

  it('drafts from the documents, and marks the internal ones', async () => {
    const text = 'refund within thirty days';
    const shared = await admin.upload('post', '/knowledge/documents', 'policy.txt', text);
    await admin.upload('post', '/knowledge/documents', 'internal.txt', `${text} margin`);
    await admin.indexed('policy.txt');
    await admin.indexed('internal.txt');
    await admin.patch(`/knowledge/documents/${id(shared)}`, { isPublic: true }).expect(204);

    const agent = await t.newMember(admin, 'support_agent');
    const source = { heading: null, page: 1 };
    expect(await suggest({}, agent)).toEqual({
      summary: 'A summary',
      reply: 'Draft 1',
      nextAction: 'Send it',
      sources: [
        { ...source, documentName: 'policy.txt', isPublic: true },
        { ...source, documentName: 'internal.txt', isPublic: false },
      ],
    });
    expect(t.drafts[0]).toMatchObject({ company: 'Acme', customer: 'Cleo', subject: 'refund' });
  });

  it('knows earlier replies, but never sees an internal note', async () => {
    await admin.post(`${ticket}/reply`, { body: 'Which order?', isInternal: false }).expect(204);
    await admin.post(`${ticket}/reply`, { body: 'Seems like fraud', isInternal: true }).expect(204);
    await suggest();
    expect(t.drafts[0]!.messages).toEqual([{ from: 'agent', text: 'Which order?' }]);
    expect(JSON.stringify(t.drafts)).not.toContain('fraud');
  });

  it('includes the customer chat, in order', async () => {
    await admin.patch('/organization', { chatEnabled: true }).expect(204);
    const visitor = await t.newConversation(admin.organizationId);
    await visitor.post('/messages', { text: 'first' }).expect(201);
    await visitor.post('/ticket', contact).expect(201);
    const list = (await admin.get('/tickets?sort=newest')).body as { data: { id: string }[] };
    ticket = `/tickets/${list.data[0]!.id}`;
    await admin.post(`${ticket}/reply`, { body: 'second', isInternal: false }).expect(204);
    await visitor.post('/messages', { text: 'third' }).expect(201);
    await suggest();
    expect(t.drafts[0]!.messages.map((m) => `${m.from}: ${m.text}`)).toEqual([
      'customer: first',
      'assistant: I am not sure',
      'agent: second',
      'customer: third',
      'assistant: I am not sure',
    ]);
  });

  it('writes another draft on request, and neither stores nor sends one', async () => {
    t.mails.length = 0; // the one from signing up
    const { reply } = await suggest();
    expect((await suggest({ previous: reply })).reply).toBe('Draft 2');
    expect(t.drafts[1]!.previous).toBe('Draft 1');
    expect(t.mails).toEqual([]);
    expect((await admin.get(ticket)).text).not.toContain('Draft');
  });

  it('refuses closed tickets, and tells the agent why the AI cannot help', async () => {
    t.aiErrors.push(new AiError('AI is not set up', true));
    const res = await admin.post(`${ticket}/suggestion`, {}).expect(503);
    expect(res.text).toContain('AI is not set up');
    await admin.patch(ticket, { status: 'resolved' }).expect(204);
    await admin.patch(ticket, { status: 'closed' }).expect(204);
    await admin.post(`${ticket}/suggestion`, {}).expect(409);
    expect(t.drafts).toEqual([]);
  });
});
