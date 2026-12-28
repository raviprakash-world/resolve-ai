import type {
  AgentAnalytics,
  AnalyticsOverview,
  SlaAnalytics,
  TicketAnalytics,
} from '@resolveai/shared';
import { type Client, startApp, type TestApp } from './harness.js';

const RANGE = 'from=2026-03-02&to=2026-03-04';

describe('analytics', () => {
  let t: TestApp;
  let admin: Client;
  let agent: Client;
  let agentId: string;
  let customerId: string;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    admin = await t.newOrganization();
    agent = await t.newMember(admin, 'support_agent');
    agentId = await agent.memberId();
    const res = await admin.post('/customers', { name: 'Cleo', email: 'cleo@example.com' });
    customerId = (res.body as { data: { id: string } }).data.id;
  });
  afterAll(() => t.app.close());

  /** A ticket with the given history. */
  const ticket = async (data: object, by = admin) => {
    const customer = by === admin ? customerId : undefined;
    const own = customer ?? (await newCustomer(by));
    const body = { customerId: own, subject: 'x', description: 'x', priority: 'medium' };
    const res = await by.post('/tickets', body).expect(201);
    const { id } = (res.body as { data: { id: string } }).data;
    await t.prisma.scoped('organization', by.organizationId, (tx) =>
      tx.ticket.update({
        where: { id },
        data: { responseDueAt: null, resolutionDueAt: null, ...data },
      }),
    );
    return id;
  };
  const newCustomer = async (by: Client) =>
    ((await by.post('/customers', { name: 'Noor' })).body as { data: { id: string } }).data.id;
  const get = async <T>(report: string, query = RANGE, timeZone = 'UTC', by = admin) => {
    const path = `/analytics/${report}?${query}&timeZone=${encodeURIComponent(timeZone)}`;
    return ((await by.get(path).expect(200)).body as { data: T }).data;
  };

  it('counts what happened in the period, and what is open now', async () => {
    const solved = { status: 'resolved' };
    // Created before, solved in the period, after 26 hours.
    await ticket({
      ...solved,
      createdAt: '2026-03-01T22:00:00Z',
      firstResponseAt: '2026-03-02T00:00:00Z',
      resolvedAt: '2026-03-03T00:00:00Z',
    });
    // Created and answered in the period, after 4 hours; solved later.
    await ticket({
      ...solved,
      createdAt: '2026-03-04T19:59:59Z',
      firstResponseAt: '2026-03-04T23:59:59Z',
      resolvedAt: '2026-03-05T00:00:00Z',
    });
    await ticket({ status: 'pending_customer', createdAt: '2026-03-05T00:00:00Z' });
    await ticket({ status: 'in_progress', createdAt: '2026-01-01T00:00:00Z' });
    await ticket({ createdAt: '2026-03-03T00:00:00Z', deletedAt: '2026-03-03T00:00:00Z' });
    const other = await t.newOrganization('Other');
    await ticket({ createdAt: '2026-03-03T00:00:00Z' }, other);

    expect(await get<AnalyticsOverview>('overview')).toEqual({
      created: 1,
      solved: 1,
      open: 1,
      pending: 1,
      firstResponseSeconds: 3 * 3600,
      resolutionSeconds: 26 * 3600,
      ratings: { helpful: 0, total: 0 },
      chats: { ai: 0, person: 0, unanswered: 0 },
    });
    expect((await get<TicketAnalytics>('tickets')).trend).toEqual({
      days: 1,
      points: [
        { date: '2026-03-02', created: 0, solved: 0 },
        { date: '2026-03-03', created: 0, solved: 1 },
        { date: '2026-03-04', created: 1, solved: 0 },
      ],
    });
  });

  it('begins days where the viewer is, also under an old name of the time zone', async () => {
    await ticket({ createdAt: '2026-03-02T18:29:59Z' }); // 23:59:59 in India
    await ticket({ createdAt: '2026-03-02T18:30:00Z' });
    const created = async (timeZone: string) =>
      (await get<TicketAnalytics>('tickets', RANGE, timeZone)).trend.points.map((p) => p.created);
    expect(await created('UTC')).toEqual([2, 0, 0]);
    expect(await created('Asia/Calcutta')).toEqual([1, 1, 0]);
  });

  it('shows weeks in a long period, with a whole one at the end', async () => {
    await ticket({ createdAt: '2026-02-26T12:00:00Z' });
    const query = 'from=2026-01-01&to=2026-03-04';
    const { days, points } = (await get<TicketAnalytics>('tickets', query)).trend;
    expect([days, points.length]).toEqual([7, 9]);
    expect(points.at(-1)).toEqual({ date: '2026-02-26', created: 1, solved: 0 });
  });

  it('divides new tickets by what they are', async () => {
    const createdAt = '2026-03-02T12:00:00Z';
    await ticket({ createdAt, category: 'billing', priority: 'high' });
    await ticket({ createdAt, category: 'billing' });
    await ticket({ createdAt });
    const { byCategory, byPriority, byStatus } = await get<TicketAnalytics>('tickets');
    expect(byCategory).toHaveLength(2);
    expect(byCategory).toEqual(
      expect.arrayContaining([
        { key: 'billing', count: 2 },
        { key: null, count: 1 },
      ]),
    );
    expect(byPriority).toEqual(expect.arrayContaining([{ key: 'high', count: 1 }]));
    expect(byStatus).toEqual([{ key: 'open', count: 3 }]);
  });

  it('counts deadlines when they are met or have passed, also of tickets nobody solves', async () => {
    const createdAt = '2026-03-01T00:00:00Z';
    // The response met on the 2nd, before it was due after the period. The solution too late.
    await ticket({
      createdAt,
      status: 'resolved',
      firstResponseAt: '2026-03-02T10:00:00Z',
      responseDueAt: '2026-03-20T00:00:00Z',
      resolvedAt: '2026-03-10T00:00:00Z',
      resolutionDueAt: '2026-03-04T00:00:00Z',
    });
    // Never answered. The deadline for the solution is in the future.
    await ticket({
      createdAt,
      responseDueAt: '2026-03-04T10:00:00Z',
      resolutionDueAt: '2099-01-01T00:00:00Z',
    });
    await ticket({ createdAt });
    expect(await get<SlaAnalytics>('sla')).toEqual({
      response: { met: 1, missed: 1 },
      resolution: { met: 0, missed: 1 },
      trend: {
        days: 1,
        points: [
          { date: '2026-03-02', met: 1, missed: 0 },
          { date: '2026-03-03', met: 0, missed: 0 },
          { date: '2026-03-04', met: 0, missed: 2 },
        ],
      },
    });
  });

  it('tells who deals with chats, and how the AI is rated', async () => {
    await admin.patch('/organization', { chatEnabled: true }).expect(204);
    const upload = await admin
      .upload('post', '/knowledge/documents', 'Hours.txt', 'Open from nine')
      .expect(201);
    const { id } = (upload.body as { data: { id: string } }).data;
    await admin.indexed('Hours.txt');
    await admin.patch(`/knowledge/documents/${id}`, { isPublic: true }).expect(204);
    const today = new Date().toISOString().slice(0, 10);
    const query = `from=${today}&to=${today}`;
    const chat = async (text: string) => {
      const visitor = await t.newConversation(admin.organizationId);
      const res = await visitor.post('/messages', { text }).expect(201);
      return { visitor, answer: (res.body as { data: { id: string }[] }).data[1]!.id };
    };

    const solved = await chat('Open from nine');
    await solved.visitor.put(`/messages/${solved.answer}/feedback`, { helpful: true }).expect(204);
    const second = await chat('Open from nine');
    await second.visitor.put(`/messages/${second.answer}/feedback`, { helpful: false }).expect(204);
    // Opened, but nothing written.
    await t.newConversation(admin.organizationId);
    const contact = { name: 'Noor', email: 'noor@example.com', message: 'Help' };
    await (await chat('hello')).visitor.post('/ticket', contact).expect(201);
    // Without documents the AI has no answer.
    await admin.patch(`/knowledge/documents/${id}`, { isPublic: false }).expect(204);
    await chat('Something else');

    const { chats, ratings } = await get<AnalyticsOverview>('overview', query);
    expect(chats).toEqual({ ai: 2, person: 1, unanswered: 1 });
    expect(ratings).toEqual({ helpful: 1, total: 2 });
  });

  it('shows what each person did, but only to those who lead the team', async () => {
    await ticket({
      status: 'resolved',
      assigneeId: agentId,
      createdAt: '2026-03-02T00:00:00Z',
      resolvedAt: '2026-03-02T02:00:00Z',
      resolutionDueAt: '2026-03-02T01:00:00Z',
    });
    await ticket({
      status: 'closed',
      assigneeId: agentId,
      createdAt: '2026-03-02T00:00:00Z',
      resolvedAt: '2026-03-02T04:00:00Z',
      resolutionDueAt: '2026-03-02T04:00:00Z',
    });
    const active = await ticket({ assigneeId: agentId });
    for (const isInternal of [true, false]) {
      await agent.post(`/tickets/${active}/reply`, { body: 'x', isInternal }).expect(204);
    }
    await t.prisma.scoped('organization', admin.organizationId, async (tx) => {
      const comments = await tx.ticketComment.findMany({ where: { ticketId: active } });
      expect(comments).toHaveLength(2);
    });
    const today = new Date().toISOString().slice(0, 10);
    const [first, ...others] = await get<AgentAnalytics[]>('agents');
    expect(first).toEqual({
      id: agentId,
      name: 'New support_agent',
      isActive: true,
      solved: 2,
      resolutionSeconds: 3 * 3600,
      deadlines: { met: 1, missed: 1 },
      replies: 0,
      activeTickets: 1,
    });
    expect(others).toMatchObject([{ name: 'Test Person', solved: 0, resolutionSeconds: null }]);
    const now = await get<AgentAnalytics[]>('agents', `from=${today}&to=${today}`);
    expect(now.find((a) => a.id === agentId)).toMatchObject({ solved: 0, replies: 1 });

    const manager = await t.newMember(admin, 'support_manager');
    await get('agents', RANGE, 'UTC', manager);
    await agent.get(`/analytics/agents?${RANGE}&timeZone=UTC`).expect(403);
    await get('overview', RANGE, 'UTC', agent);
  });

  it.each([
    'from=2026-03-04&to=2026-03-02&timeZone=UTC',
    'from=2024-01-01&to=2026-03-02&timeZone=UTC',
    'from=2026-02-30&to=2026-03-02&timeZone=UTC',
    'from=2026-03-01&to=2026-03-02&timeZone=Mars/Base',
    'from=2026-03-01&to=2026-03-02',
  ])('refuses %s', async (query) => {
    await admin.get(`/analytics/overview?${query}`).expect(400);
  });
});
