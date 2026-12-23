import type { Ticket, TicketClassification } from '@resolveai/shared';
import { AiError } from '../../src/modules/ai/ai.client.js';
import { TicketClassifier } from '../../src/modules/tickets/ticket-classifier.js';
import { type Client, startApp, type TestApp } from './harness.js';

const FOUND: TicketClassification = {
  category: 'billing',
  subcategory: 'double charge',
  priority: 'high',
  team: 'Money',
  intent: 'Wants one payment back.',
  sentiment: 'negative',
};

describe('ticket classification', () => {
  let t: TestApp;
  let admin: Client;
  let customerId: string;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    t.classified.length = 0;
    t.findings.length = 0;
    admin = await t.newOrganization();
    const res = await admin.post('/customers', { name: 'Cleo' }).expect(201);
    customerId = (res.body as { data: { id: string } }).data.id;
  });
  afterAll(() => t.app.close());

  const create = async (body: object = {}) => {
    const ticket = { customerId, subject: 'Charged twice', description: 'My card', ...body };
    const res = await admin.post('/tickets', ticket).expect(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const get = async (id: string) =>
    ((await admin.get(`/tickets/${id}`).expect(200)).body as { data: Ticket }).data;
  const done = async (id: string) => {
    for (let tries = 0; tries < 100; tries++) {
      const ticket = await get(id);
      if (ticket.classification) return ticket;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error('The ticket was not classified in time');
  };
  const byAi = (ticket: Ticket) =>
    ticket.timeline.flatMap((item) =>
      item.kind === 'activity' && item.type === 'classified' ? [item] : [],
    );

  it('fills in what nobody chose, and says that it was the AI', async () => {
    await admin.post('/teams', { name: 'Money' }).expect(201);
    t.findings.push(FOUND);
    const ticket = await done(await create());
    expect(ticket).toMatchObject({
      category: 'billing',
      subcategory: 'double charge',
      priority: 'high',
      classification: FOUND,
      // Only suggested: people assign.
      team: null,
      assignee: null,
    });
    expect(byAi(ticket)).toMatchObject([
      {
        by: 'AI',
        changes: expect.arrayContaining([
          { field: 'priority', from: null, to: 'high' },
          { field: 'category', from: null, to: 'billing' },
          { field: 'subcategory', from: null, to: 'double charge' },
        ]) as object,
      },
    ]);
    expect(t.classified[0]).toMatchObject({ subject: 'Charged twice', teams: ['Money'] });
  });

  it('keeps what a person chose while creating the ticket', async () => {
    t.findings.push(FOUND);
    // The same value as the default, but chosen.
    const ticket = await done(await create({ priority: 'medium', category: 'account' }));
    expect(ticket).toMatchObject({ priority: 'medium', category: 'account', subcategory: '' });
    expect(byAi(ticket)).toEqual([]);
  });

  it('keeps what a person changes while the AI is thinking', async () => {
    t.findings.push(FOUND);
    let release!: () => void;
    const changed = new Promise<void>((resolve) => (release = resolve));
    t.whileClassifying = () => changed;
    const id = await create();
    await admin.patch(`/tickets/${id}`, { priority: 'low' }).expect(204);
    release();
    const ticket = await done(id);
    expect(ticket).toMatchObject({ priority: 'low', category: 'billing' });
  });

  it('leaves the defaults when the AI finds nothing that fits', async () => {
    t.findings.push({ ...FOUND, category: null, subcategory: 'x', priority: null, team: null });
    const ticket = await done(await create());
    expect(ticket).toMatchObject({ priority: 'medium', category: null, subcategory: '' });
    expect(byAi(ticket)).toEqual([]);
  });

  it('tries again after a passing failure, but not after a permanent one', async () => {
    t.findings.push(new AiError('Busy', false), new AiError('Busy', false), FOUND);
    expect((await done(await create())).priority).toBe('high');
    expect(t.classified).toHaveLength(3);

    t.findings.push(new AiError('Not set up', true), FOUND);
    const id = await create();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(t.classified).toHaveLength(4);
    expect(await get(id)).toMatchObject({ classification: null, priority: 'medium' });
  });

  it('does nothing when it runs a second time, or for a deleted ticket', async () => {
    t.findings.push(FOUND);
    const id = await create();
    await done(id);
    await admin.patch(`/tickets/${id}`, { category: 'other' }).expect(204);
    const deleted = await create();
    await admin.delete(`/tickets/${deleted}`).expect(204);
    t.classified.length = 0;
    const { organizationId } = admin;
    for (const ticketId of [id, deleted]) {
      await t.app.get(TicketClassifier).enqueue({ organizationId, ticketId, hasPriority: false });
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(t.classified).toEqual([]);
    expect((await get(id)).category).toBe('other');
  });

  it('sorts tickets from the customer chat, with what was said there', async () => {
    await admin.patch('/organization', { chatEnabled: true }).expect(204);
    const visitor = await t.newConversation(admin.organizationId);
    await visitor.post('/messages', { text: 'charged twice' }).expect(201);
    t.findings.push(FOUND);
    const contact = { name: 'Noor', email: 'noor@example.com', message: 'Help' };
    for (let i = 0; i < 2; i++) await visitor.post('/ticket', contact).expect(201);
    const list = (await admin.get('/tickets')).body as { data: { id: string }[] };
    expect(await done(list.data[0]!.id)).toMatchObject({ priority: 'high', category: 'billing' });
    expect(t.classified).toHaveLength(1);
    expect(t.classified[0]!.description).toContain('They asked: charged twice');
  });
});
