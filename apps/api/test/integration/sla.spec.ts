import {
  DEFAULT_SLA_POLICY,
  type NotificationPage,
  type Page,
  type SlaPolicy,
  type Ticket,
  type TicketSummary,
} from '@resolveai/shared';
import { SlaMonitor } from '../../src/modules/sla/sla-monitor.js';
import { type Client, startApp, type TestApp } from './harness.js';

const MINUTE = 60_000;

describe('deadlines', () => {
  let t: TestApp;
  let admin: Client;
  let manager: Client;
  let agent: Client;
  let agentId: string;
  let customerId: string;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    admin = await t.newOrganization();
    manager = await t.newMember(admin, 'support_manager');
    agent = await t.newMember(admin, 'support_agent');
    agentId = await agent.memberId();
    const res = await admin.post('/customers', { name: 'Cleo', email: 'cleo@example.com' });
    customerId = (res.body as { data: { id: string } }).data.id;
  });
  afterAll(() => t.app.close());

  const newTicket = async (more: object = {}) => {
    const body = { customerId, subject: 'Help', description: 'x', priority: 'medium', ...more };
    const res = await admin.post('/tickets', body).expect(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const get = async (id: string) =>
    ((await admin.get(`/tickets/${id}`).expect(200)).body as { data: Ticket }).data;
  const list = async (query: string) =>
    ((await admin.get(`/tickets?${query}`).expect(200)).body as Page<TicketSummary>).data.map(
      (ticket) => ticket.id,
    );
  /** As if everything about the ticket had happened that much earlier. */
  const age = (id: string, minutes: number) =>
    t.prisma.scoped(
      'organization',
      admin.organizationId,
      (tx) => tx.$executeRaw`
        UPDATE tickets SET created_at = created_at - d, response_due_at = response_due_at - d,
          resolution_due_at = resolution_due_at - d, clock_since = clock_since - d,
          first_response_at = first_response_at - d, due_at = due_at - d,
          sla_check_at = sla_check_at - d
        FROM (SELECT make_interval(mins => ${minutes}::int) AS d) x WHERE id = ${id}::uuid`,
    );
  const sweep = () => t.app.get(SlaMonitor).run();
  const heard = async (who: Client) =>
    ((await who.get('/notifications').expect(200)).body as NotificationPage).data
      .map((n) => n.kind)
      .filter((kind) => kind.startsWith('sla_'));
  const alerts = async (id: string) =>
    (await get(id)).timeline
      .filter((x) => x.kind === 'activity' && /_(warning|missed)$/.test(x.type))
      .map((x) => x.kind === 'activity' && `${x.by}: ${x.type}`);
  const between = (from: string, to: string | null) =>
    Math.round((Date.parse(to!) - Date.parse(from)) / MINUTE);
  const save = (policy: Partial<SlaPolicy>, who = admin) =>
    who.put('/organization/sla', { ...DEFAULT_SLA_POLICY, ...policy });

  it('gives a new ticket deadlines by its priority', async () => {
    const ticket = await get(await newTicket());
    expect(between(ticket.createdAt, ticket.deadlines!.responseDueAt)).toBe(120);
    expect(between(ticket.createdAt, ticket.deadlines!.resolutionDueAt)).toBe(24 * 60);
    expect(ticket.dueAt).toBe(ticket.deadlines!.responseDueAt);
    await admin.patch(`/tickets/${ticket.id}`, { priority: 'critical' }).expect(204);
    const raised = await get(ticket.id);
    expect(between(raised.createdAt, raised.deadlines!.responseDueAt)).toBe(15);
    expect(between(raised.createdAt, raised.deadlines!.resolutionDueAt)).toBe(120);
  });

  it('follows the priority that the AI finds', async () => {
    t.findings.push({
      category: null,
      subcategory: null,
      priority: 'high',
      team: null,
      intent: 'x',
      sentiment: 'neutral',
    });
    const id = await newTicket({ priority: undefined });
    let ticket = await get(id);
    for (let i = 0; i < 100 && !ticket.classification; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ticket = await get(id);
    }
    expect(ticket.priority).toBe('high');
    expect(between(ticket.createdAt, ticket.deadlines!.responseDueAt)).toBe(30);
  });

  it('counts a reply as the first response, but not a note or a failed reply', async () => {
    const id = await newTicket();
    await admin.post(`/tickets/${id}/reply`, { body: 'x', isInternal: true }).expect(204);
    t.mailServerIsUp = false;
    await admin.post(`/tickets/${id}/reply`, { body: 'x', isInternal: false }).expect(502);
    t.mailServerIsUp = true;
    expect((await get(id)).firstResponseAt).toBeNull();
    await admin.post(`/tickets/${id}/reply`, { body: 'x', isInternal: false }).expect(204);
    const ticket = await get(id);
    expect(ticket.firstResponseAt).not.toBeNull();
    expect(ticket.dueAt).toBe(ticket.deadlines!.resolutionDueAt);
  });

  it('counts an answer in the chat, before the ticket or after it', async () => {
    await admin.patch('/organization', { chatEnabled: true }).expect(204);
    for (const isBefore of [true, false]) {
      const visitor = await t.newConversation(admin.organizationId);
      await visitor.post('/messages', { text: 'hello' }).expect(201);
      const chats = await agent.get('/conversations?filter=all').expect(200);
      const chat = (chats.body as { data: { id: string }[] }).data[0]!.id;
      const answer = async () => {
        await agent.post(`/conversations/${chat}/join`).expect(204);
        await agent.post(`/conversations/${chat}/messages`, { text: 'Hi' }).expect(204);
      };
      const contact = { name: 'Noor', email: 'noor@example.com', message: 'Help' };
      if (isBefore) await answer();
      await visitor.post('/ticket', contact).expect(201);
      const [id] = await list('sort=newest');
      if (!isBefore) {
        expect((await get(id!)).firstResponseAt).toBeNull();
        await answer();
      }
      expect((await get(id!)).firstResponseAt).not.toBeNull();
    }
  });

  it('stands still while waiting for the customer', async () => {
    const id = await newTicket();
    await admin.patch(`/tickets/${id}`, { status: 'pending_customer' }).expect(204);
    expect((await get(id)).deadlines!.resolutionDueAt).toBeNull();
    await admin.patch(`/tickets/${id}`, { status: 'in_progress' }).expect(204);
    expect((await get(id)).deadlines!.resolutionDueAt).not.toBeNull();
    await admin.post(`/tickets/${id}/resolve`).expect(204);
    expect(await get(id)).toMatchObject({ dueAt: null });
  });

  it('warns the assignee once, then escalates to the managers once', async () => {
    const id = await newTicket();
    await admin.post(`/tickets/${id}/assign`, { assigneeId: agentId }).expect(204);
    await sweep();
    expect(await alerts(id)).toEqual([]);

    await age(id, 100);
    await Promise.all([sweep(), sweep()]);
    await sweep();
    expect(await alerts(id)).toEqual(['ResolveAI: response_warning']);
    expect(await heard(agent)).toEqual(['sla_warning']);
    expect(await heard(manager)).toEqual([]);

    await age(id, 30);
    await Promise.all([sweep(), sweep()]);
    // Even a job that looks at it again on purpose.
    await t.prisma.scoped('organization', admin.organizationId, (tx) =>
      tx.ticket.update({ where: { id }, data: { slaCheckAt: new Date(0) } }),
    );
    await sweep();
    expect(await alerts(id)).toEqual(['ResolveAI: response_warning', 'ResolveAI: response_missed']);
    expect(await heard(agent)).toEqual(['sla_missed', 'sla_warning']);
    for (const who of [manager, admin]) expect(await heard(who)).toEqual(['sla_missed']);
    const mails = () => t.mails.filter((m) => m.subject.startsWith('A ticket has missed'));
    for (let i = 0; i < 100 && mails().length < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(
      mails()
        .map((m) => m.to)
        .sort(),
    ).toEqual([admin.email, manager.email, agent.email].sort());
  });

  it('warns the managers when nobody has the ticket', async () => {
    const id = await newTicket();
    await age(id, 100);
    await sweep();
    expect(await heard(manager)).toEqual(['sla_warning']);
    expect(await heard(agent)).toEqual([]);
  });

  it('leaves finished and deleted tickets alone', async () => {
    const [solved, deleted] = [await newTicket(), await newTicket()];
    await admin.post(`/tickets/${solved}/resolve`).expect(204);
    await admin.delete(`/tickets/${deleted}`).expect(204);
    for (const id of [solved, deleted]) await age(id, 5000);
    await sweep();
    expect(await heard(manager)).toEqual([]);
  });

  it('lists late tickets, those that missed a deadline, and the next deadline first', async () => {
    const [low, late, solvedLate, fine] = [
      await newTicket({ priority: 'low' }),
      await newTicket(),
      await newTicket(),
      await newTicket({ priority: 'critical' }),
    ];
    for (const id of [late, solvedLate]) await age(id, 130);
    await admin.post(`/tickets/${solvedLate}/resolve`).expect(204);
    expect(await list('sla=late')).toEqual([late]);
    expect((await list('sla=missed')).sort()).toEqual([late, solvedLate].sort());
    expect(await list('sla=missed&search=nothing')).toEqual([]);
    expect(await list('sort=due')).toEqual([late, fine, low, solvedLate]);
    await admin.get('/tickets?sla=x').expect(400);
  });

  it('lets only admins change the policy, and checks it', async () => {
    const hours = { timeZone: 'Europe/Berlin', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };
    await save({}, manager).expect(403);
    for (const wrong of [
      { hours: { ...hours, timeZone: 'Mars/Base' } },
      { hours: { ...hours, days: [] } },
      { hours: { ...hours, to: '09:00' } },
      { targets: { ...DEFAULT_SLA_POLICY.targets, low: { response: 60, resolution: 30 } } },
      { targets: { critical: { response: 1, resolution: 1 } } as SlaPolicy['targets'] },
    ]) {
      await save(wrong).expect(400);
    }
    const old = await newTicket();
    const before = (await get(old)).deadlines;
    const targets = { ...DEFAULT_SLA_POLICY.targets, medium: { response: 1, resolution: 1 } };
    await save({ hours, targets }).expect(204);
    const res = await agent.get('/organization/sla').expect(200);
    expect(res.body).toEqual({ data: { isEnabled: true, hours, targets } });
    expect((await get(old)).deadlines).toEqual(before);
  });

  it('takes the deadlines away when they are turned off', async () => {
    const old = await newTicket();
    await age(old, 5000);
    await save({ isEnabled: false }).expect(204);
    await sweep();
    const fresh = await newTicket();
    for (const id of [old, fresh]) {
      await admin.patch(`/tickets/${id}`, { priority: 'high' }).expect(204);
      expect(await get(id)).toMatchObject({ deadlines: null, dueAt: null });
    }
    expect(await heard(manager)).toEqual([]);
  });

  it('runs by itself once there is a schedule', async () => {
    const id = await newTicket();
    await age(id, 100);
    // The harness starts without one, as after Redis has lost it.
    const monitor = t.app.get(SlaMonitor);
    await monitor.schedule(3_600_000);
    await monitor.schedule(3_600_000);
    for (let i = 0; i < 100 && (await alerts(id)).length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(await alerts(id)).toEqual(['ResolveAI: response_warning']);
  });

  it('tells the API nothing but IDs across organizations', async () => {
    const id = await newTicket();
    await age(id, 100);
    const rows = await t.prisma.$queryRaw<object[]>`
      SELECT * FROM due_sla_checks(now(), 1000) WHERE ticket_id = ${id}::uuid`;
    expect(rows).toEqual([{ organization_id: admin.organizationId, ticket_id: id }]);
    expect(await t.prisma.ticket.count()).toBe(0);
  });
});
