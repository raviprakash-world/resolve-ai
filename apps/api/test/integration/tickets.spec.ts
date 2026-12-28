import { setTimeout as sleep } from 'node:timers/promises';
import type { Assignee, Customer, Page, Team, Ticket, TicketSummary } from '@resolveai/shared';
import { type Client, startApp, type TestApp } from './harness.js';

const data = <T>(res: { body: unknown }) => (res.body as { data: T }).data;

describe('customers and tickets', () => {
  let t: TestApp;
  let admin: Client;
  let customerId: string;
  beforeAll(async () => (t = await startApp()));
  beforeEach(async () => {
    t.mailServerIsUp = true;
    await t.clearRateLimits();
    admin = await t.newOrganization();
    customerId = await newCustomer({ name: 'Cleo', email: 'cleo@example.com' });
  });
  afterAll(() => t.app.close());

  const newCustomer = async (body: object) =>
    data<Customer>(await admin.post('/customers', body).expect(201)).id;
  const newTicket = async (body: object = {}) =>
    data<Ticket>(
      await admin
        .post('/tickets', { customerId, subject: 'Help', description: 'It broke', ...body })
        .expect(201),
    ).id;
  const ticket = async (id: string) => data<Ticket>(await admin.get(`/tickets/${id}`).expect(200));
  const list = async (query: string, who = admin) =>
    (await who.get(`/tickets?${query}`).expect(200)).body as Page<TicketSummary>;
  const newTeam = async (name: string, ...memberIds: string[]) => {
    const { id } = data<Team>(await admin.post('/teams', { name }).expect(201));
    for (const m of memberIds) await admin.put(`/teams/${id}/members/${m}`).expect(204);
    return id;
  };
  const newAgent = async () => (await t.newMember(admin, 'support_agent')).memberId();
  const changes = async (id: string) =>
    (await ticket(id)).timeline.flatMap((item) => (item.kind === 'activity' ? item.changes : []));

  describe('customers', () => {
    it('stores, cleans, finds and edits a profile', async () => {
      const id = await newCustomer({
        name: ' Dana ',
        email: 'DANA@Example.com',
        company: 'Globex',
        tags: ['VIP', 'vip', 'trial'],
      });
      expect(data<Customer>(await admin.get(`/customers/${id}`))).toMatchObject({
        name: 'Dana',
        email: 'dana@example.com',
        tags: ['vip', 'trial'],
      });
      for (const query of ['search=globex', 'search=dana@', 'tag=vip']) {
        const found = (await admin.get(`/customers?${query}`)).body as Page<Customer>;
        expect(found.data.map((c) => c.id)).toEqual([id]);
      }
      await admin.put(`/customers/${id}`, { name: 'Dana B' }).expect(204);
      expect(data<Customer>(await admin.get(`/customers/${id}`))).toMatchObject({
        name: 'Dana B',
        email: null,
        tags: [],
      });
    });

    it('allows one live customer per email, and any number without one', async () => {
      const taken = await admin.post('/customers', { name: 'X', email: 'CLEO@example.com' });
      expect(taken.body).toMatchObject({ error: { code: 'EMAIL_TAKEN' } });
      await newCustomer({ name: 'Phone only' });
      await newCustomer({ name: 'Phone only', email: '' });
      await admin.delete(`/customers/${customerId}`).expect(204);
      await newCustomer({ name: 'Cleo again', email: 'cleo@example.com' });
    });

    it('keeps the tickets of a deleted customer, but accepts no new ones', async () => {
      const id = await newTicket();
      await admin.delete(`/customers/${customerId}`).expect(204);
      await admin.get(`/customers/${customerId}`).expect(404);
      expect((await ticket(id)).customer).toMatchObject({ name: 'Cleo', isDeleted: true });
      await admin
        .post('/tickets', { customerId, subject: 'Help', description: 'Again' })
        .expect(404);
      await admin.post(`/tickets/${id}/reply`, { body: 'Hi', isInternal: false }).expect(409);
    });
  });

  it('lets agents work on tickets and customers, but not delete them', async () => {
    const agent = await t.newMember(admin, 'support_agent');
    const id = await newTicket();
    await agent.get(`/tickets/${id}`).expect(200);
    await agent.patch(`/tickets/${id}`, { priority: 'high' }).expect(204);
    await agent.put(`/customers/${customerId}`, { name: 'Cleo C' }).expect(204);
    await agent.delete(`/tickets/${id}`).expect(403);
    await agent.delete(`/customers/${customerId}`).expect(403);

    const manager = await t.newMember(admin, 'support_manager');
    await manager.delete(`/tickets/${id}`).expect(204);
    await admin.get(`/tickets/${id}`).expect(404);
    expect((await list('')).meta.total).toBe(0);
  });

  it('numbers tickets 1, 2, 3 in each organization, also when they arrive together', async () => {
    await Promise.all(Array.from({ length: 10 }, () => newTicket()));
    const { data: tickets } = await list('sort=oldest');
    expect(tickets.map((x) => x.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('follows the status rules and records who changed what', async () => {
    const id = await newTicket();
    const move = (status: string) => admin.patch(`/tickets/${id}`, { status });
    expect((await move('closed').expect(409)).body).toMatchObject({
      error: { code: 'STATUS_NOT_ALLOWED' },
    });
    await move('in_progress').expect(204);
    await admin.post(`/tickets/${id}/resolve`).expect(204);
    expect((await ticket(id)).resolvedAt).not.toBeNull();
    await move('open').expect(204);
    expect((await ticket(id)).resolvedAt).toBeNull();
    await move('resolved').expect(204);
    await move('closed').expect(204);

    for (const refused of [
      move('open'),
      admin.patch(`/tickets/${id}`, { subject: 'New' }),
      admin.post(`/tickets/${id}/assign`, { assigneeId: null }),
      admin.post(`/tickets/${id}/reply`, { body: 'Hi', isInternal: true }),
    ]) {
      expect((await refused).body).toMatchObject({ error: { code: 'TICKET_CLOSED' } });
    }
    expect((await changes(id)).map((c) => c.to)).toEqual([
      'in_progress',
      'resolved',
      'open',
      'resolved',
      'closed',
    ]);
  });

  it('records only real changes', async () => {
    const id = await newTicket();
    await admin
      .patch(`/tickets/${id}`, { subject: 'Help', priority: 'high', description: 'More' })
      .expect(204);
    await admin.patch(`/tickets/${id}`, { priority: 'high' }).expect(204);
    expect(await changes(id)).toEqual([
      { field: 'priority', from: 'medium', to: 'high' },
      { field: 'description' },
    ]);
  });

  describe('replies', () => {
    it('emails a reply to the customer, and never an internal note', async () => {
      const id = await newTicket();
      const before = t.mails.length;
      await admin.post(`/tickets/${id}/reply`, { body: 'They are rude', isInternal: true });
      expect(t.mails).toHaveLength(before);
      await admin.post(`/tickets/${id}/reply`, { body: 'Fixed!', isInternal: false }).expect(204);
      const mails = t.mails.slice(before);
      expect(mails).toMatchObject([{ to: 'cleo@example.com', subject: 'Help [Acme #1]' }]);
      expect(mails[0]!.text).toContain('Fixed!');
      expect(mails[0]!.text).not.toContain('rude');
      expect((await ticket(id)).timeline.map((x) => x.kind)).toEqual([
        'activity',
        'comment',
        'comment',
      ]);
      await admin.post(`/tickets/${id}/reply`, { body: 'Which one is it?' }).expect(400);
    });

    it('does not store a reply that could not be sent', async () => {
      const id = await newTicket();
      t.mailServerIsUp = false;
      const reply = { body: 'Hi', isInternal: false };
      const res = await admin.post(`/tickets/${id}/reply`, reply).expect(502);
      expect(res.body).toMatchObject({ error: { code: 'MAIL_FAILED' } });
      const silent = await newTicket({ customerId: await newCustomer({ name: 'No email' }) });
      const refused = await admin.post(`/tickets/${silent}/reply`, reply).expect(409);
      expect(refused.body).toMatchObject({ error: { code: 'NO_EMAIL' } });
      for (const x of [id, silent]) expect((await ticket(x)).timeline).toHaveLength(1);
    });
  });

  describe('assignment', () => {
    it('assigns to a person and a team, and moves on with the team', async () => {
      const [ann, ben] = [await newAgent(), await newAgent()];
      const billing = await newTeam('Billing', ann, ben);
      const returns = await newTeam('Returns', ben);
      const id = await newTicket();
      const assign = (body: object) => admin.post(`/tickets/${id}/assign`, body);
      await assign({ teamId: billing, assigneeId: ann }).expect(204);
      expect(await ticket(id)).toMatchObject({ team: { name: 'Billing' }, assignee: { id: ann } });
      await assign({ teamId: returns }).expect(204);
      expect(await ticket(id)).toMatchObject({ team: { name: 'Returns' }, assignee: null });
      await assign({ assigneeId: ben }).expect(204);
      await assign({ teamId: billing }).expect(204);
      expect((await ticket(id)).assignee?.id).toBe(ben);
      await assign({ auto: true, assigneeId: ben }).expect(400);
    });

    it('gives tickets that arrive together to different people, least busy first', async () => {
      const agents = [await newAgent(), await newAgent(), await newAgent()];
      const teamId = await newTeam('Billing', ...agents);
      const busy = await newTicket();
      await admin.post(`/tickets/${busy}/assign`, { assigneeId: agents[0] }).expect(204);
      const ids = await Promise.all([newTicket(), newTicket(), newTicket(), newTicket()]);
      await Promise.all(
        ids.map((id) => admin.post(`/tickets/${id}/assign`, { teamId, auto: true }).expect(204)),
      );
      const { data: load } = (await admin.get(`/tickets/assignees?teamId=${teamId}`)).body as {
        data: Assignee[];
      };
      // 5 tickets for 3 people.
      expect(load.map((a) => a.activeTickets)).toEqual([1, 2, 2]);
    });

    it('takes turns when everyone is equally busy', async () => {
      const agents = [await newAgent(), await newAgent()];
      const teamId = await newTeam('Billing', ...agents);
      const turns: string[] = [];
      for (let i = 0; i < 4; i++) {
        const id = await newTicket();
        await admin.post(`/tickets/${id}/assign`, { teamId, auto: true }).expect(204);
        turns.push((await ticket(id)).assignee!.id);
        await admin.post(`/tickets/${id}/resolve`).expect(204);
      }
      expect(turns[0]).not.toBe(turns[1]);
      expect(turns.slice(2)).toEqual(turns.slice(0, 2));
    });

    it('passes over people who are away, unless all are', async () => {
      const here = await t.newMember(admin, 'support_agent');
      const away = await t.newMember(admin, 'support_agent');
      const setAway = (who: typeof here) =>
        who.put('/members/me/availability', { isAway: true }).expect(204);
      const [hereId, awayId] = [await here.memberId(), await away.memberId()];
      const teamId = await newTeam('Shifts', hereId, awayId);
      const next = async () => {
        const id = await newTicket();
        await admin.post(`/tickets/${id}/assign`, { teamId, auto: true }).expect(204);
        return (await ticket(id)).assignee!.id;
      };
      await setAway(away);
      expect([await next(), await next(), await next()]).toEqual([hereId, hereId, hereId]);
      const res = await admin.get(`/tickets/assignees?teamId=${teamId}`).expect(200);
      expect((res.body as { data: Assignee[] }).data).toMatchObject([
        { id: hereId, availability: 'offline' },
        { id: awayId, availability: 'away' },
      ]);
      await setAway(here);
      expect(await next()).toBe(awayId);
    });

    it('explains why it cannot assign automatically', async () => {
      const id = await newTicket();
      const noTeam = await admin.post(`/tickets/${id}/assign`, { auto: true }).expect(409);
      expect(noTeam.body).toMatchObject({ error: { code: 'NO_TEAM' } });
      const teamId = await newTeam('Empty');
      const empty = await admin.post(`/tickets/${id}/assign`, { teamId, auto: true }).expect(409);
      expect(empty.body).toMatchObject({ error: { code: 'NO_AGENT' } });
    });

    it('leaves no active ticket with a deactivated member, and assigns them none', async () => {
      const ann = await newAgent();
      const [active, done] = [await newTicket(), await newTicket()];
      for (const id of [active, done]) {
        await admin.post(`/tickets/${id}/assign`, { assigneeId: ann }).expect(204);
      }
      await admin.post(`/tickets/${done}/resolve`).expect(204);
      await admin.patch(`/members/${ann}`, { isActive: false }).expect(204);

      expect((await ticket(active)).assignee).toBeNull();
      expect((await changes(active)).at(-1)).toMatchObject({ field: 'assignee', to: null });
      expect((await ticket(done)).assignee?.id).toBe(ann);
      await admin.patch(`/tickets/${done}`, { status: 'open' }).expect(204);
      expect((await ticket(done)).assignee).toBeNull();
      await admin.post(`/tickets/${active}/assign`, { assigneeId: ann }).expect(404);
    });

    it('makes an assignment wait for a deactivation that is under way', async () => {
      const ann = await newAgent();
      const id = await newTicket();
      const { pending } = await t.prisma.scoped(
        'organization',
        admin.organizationId,
        async (tx) => {
          await tx.organizationMember.update({ where: { id: ann }, data: { isActive: false } });
          const pending = admin
            .post(`/tickets/${id}/assign`, { assigneeId: ann })
            .then((r) => r.status);
          await sleep(400);
          return { pending };
        },
      );
      expect(await pending).toBe(404);
    });

    it('keeps tickets and their history when a team is deleted', async () => {
      const teamId = await newTeam('Billing');
      const id = await newTicket();
      await admin.post(`/tickets/${id}/assign`, { teamId }).expect(204);
      await admin.delete(`/teams/${teamId}`).expect(204);
      expect((await ticket(id)).team).toBeNull();
      expect(await changes(id)).toEqual([
        { field: 'team', from: null, to: 'Billing' },
        { field: 'team', from: 'Billing', to: null },
      ]);
    });
  });

  it('filters, searches and sorts', async () => {
    const agent = await t.newMember(admin, 'support_agent');
    const mine = await newTicket({ subject: 'Refund', priority: 'low', category: 'billing' });
    const urgent = await newTicket({ subject: 'Outage', priority: 'critical' });
    const done = await newTicket({ subject: 'Old' });
    await admin.post(`/tickets/${mine}/assign`, { assigneeId: await agent.memberId() });
    await admin.post(`/tickets/${done}/resolve`);

    const ids = async (query: string, who = admin) =>
      (await list(query, who)).data.map((x) => x.id);
    expect(await ids('assignee=me', agent)).toEqual([mine]);
    expect(await ids('assignee=none&status=active')).toEqual([urgent]);
    expect(await ids('status=resolved')).toEqual([done]);
    expect(await ids('category=billing')).toEqual([mine]);
    expect(await ids('search=outAGE')).toEqual([urgent]);
    expect(await ids('search=%232')).toEqual([urgent]);
    expect(await ids(`search=cleo&customerId=${customerId}&sort=newest`)).toEqual([
      done,
      urgent,
      mine,
    ]);
    expect(await ids('sort=priority')).toEqual([urgent, done, mine]);
    expect(await list('page=2&pageSize=2')).toMatchObject({ meta: { total: 3 } });
    await admin.get('/tickets?status=nonsense').expect(400);
  });
});
