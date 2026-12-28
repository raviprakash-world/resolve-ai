import type { NotificationPage, NotificationSettings } from '@resolveai/shared';
import { jest } from '@jest/globals';
import type { AddressInfo } from 'node:net';
import { io } from 'socket.io-client';
import { MailService } from '../../src/modules/mail/mail.service.js';
import { Notifier } from '../../src/modules/notifications/notifier.js';
import { type Client, startApp, type TestApp } from './harness.js';

describe('notifications', () => {
  let t: TestApp;
  let ann: Client;
  let bob: Client;
  let bobId: string;
  let ticket: string;

  beforeAll(async () => {
    t = await startApp();
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    t.mailServerIsUp = true;
    ann = await t.newOrganization();
    bob = await t.newMember(ann, 'support_agent');
    bobId = await bob.memberId();
    ticket = await newTicket('Charged twice');
    await bob.post('/notifications/read', {}).expect(204);
    t.mails.length = 0;
  });
  afterAll(() => t.app.close());

  const newTicket = async (subject: string, by = ann) => {
    const customer = await by.post('/customers', { name: 'Cleo' }).expect(201);
    const customerId = (customer.body as { data: { id: string } }).data.id;
    const body = { customerId, subject, description: 'Private words' };
    const res = await by.post('/tickets', body).expect(201);
    return `/tickets/${(res.body as { data: { id: string } }).data.id}`;
  };
  const inbox = async (who: Client) =>
    (await who.get('/notifications').expect(200)).body as NotificationPage;
  const unread = async (who: Client) => (await inbox(who)).data.filter((n) => !n.isRead);
  const choose = (who: Client, settings: Partial<NotificationSettings>) =>
    who.put('/notifications/settings', settings).expect(204);
  const assign = (id: string | null, by = ann) =>
    by.post(`${ticket}/assign`, { assigneeId: id }).expect(204);
  const until = async (isDone: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      if (await isDone()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error('Did not happen in time');
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  it('tells the person who gets a ticket, in the app and by email', async () => {
    await assign(bobId);
    const { data, meta } = await inbox(bob);
    expect(meta).toMatchObject({ total: 2, unread: 1 });
    expect(data[0]).toMatchObject({
      kind: 'ticket_assigned',
      by: 'Test Person',
      isRead: false,
      ticket: { number: 1, subject: 'Charged twice' },
    });
    await until(() => t.mails.length > 0);
    await settle();
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0]).toMatchObject({
      to: bob.email,
      subject: 'Test Person assigned a ticket to you [Acme #1]',
    });
    expect(t.mails[0]!.text).toContain(`${ticket}?organization=${ann.organizationId}`);
    expect(t.mails[0]!.text).not.toContain('Private words');
    // The same choice again changes nothing.
    await assign(bobId);
    expect(await unread(bob)).toHaveLength(1);
    expect(await unread(ann)).toEqual([]);
  });

  it('tells everyone else about a new ticket, also from the chat', async () => {
    await newTicket('From a colleague', bob);
    expect(await unread(ann)).toMatchObject([{ kind: 'ticket_created', by: 'New support_agent' }]);
    expect(await unread(bob)).toEqual([]);

    await ann.patch('/organization', { chatEnabled: true }).expect(204);
    const visitor = await t.newConversation(ann.organizationId);
    const contact = { name: 'Noor', email: 'noor@example.com', message: 'Help me' };
    await visitor.post('/ticket', contact).expect(201);
    await visitor.post('/ticket', contact).expect(201); // a second click
    expect(await unread(bob)).toMatchObject([{ kind: 'ticket_created', by: 'Noor' }]);
    await settle();
    expect(t.mails).toEqual([]); // by default these are only in the app
  });

  it('tells the assignee about a new status, but not about their own changes', async () => {
    await ann.patch(ticket, { status: 'in_progress' }).expect(204); // nobody has it
    await assign(bobId);
    await ann.patch(ticket, { status: 'pending_internal' }).expect(204);
    await ann.patch(ticket, { subject: 'Charged two times' }).expect(204);
    await bob.patch(ticket, { status: 'in_progress' }).expect(204);
    await assign(bobId, bob);
    expect(await unread(bob)).toMatchObject([
      { kind: 'ticket_status', status: 'pending_internal' },
      { kind: 'ticket_assigned' },
    ]);
    await bob.post(`${ticket}/assign`, { assigneeId: null }).expect(204);
    await assign(bobId, bob);
    expect(await unread(bob)).toHaveLength(2);
  });

  it('follows what each person has chosen', async () => {
    const settings = (await bob.get('/notifications/settings').expect(200)).body as object;
    expect(settings).toEqual({
      data: {
        ticket_assigned: 'email',
        ticket_status: 'app',
        ticket_created: 'app',
        sla_warning: 'app',
        sla_missed: 'email',
      },
    });
    await choose(bob, { ticket_assigned: 'off', ticket_created: 'email', ticket_status: 'app' });
    await assign(bobId);
    expect(await unread(bob)).toEqual([]);
    await newTicket('Another one');
    await until(() => t.mails.length > 0);
    expect(t.mails).toMatchObject([
      { to: bob.email, subject: 'New ticket from Test Person [Acme #2]' },
    ]);
    await bob.put('/notifications/settings', { ticket_created: 'sms' }).expect(400);
    const others = (await ann.get('/notifications/settings').expect(200)).body as object;
    expect(others).toMatchObject({ data: { ticket_created: 'app' } });
  });

  it('tries again when the mail server is down, and sends once', async () => {
    t.mailServerIsUp = false;
    let refused = 0;
    const mail = t.app.get(MailService);
    const deliver = mail.deliver.bind(mail);
    mail.deliver = async (...args) => {
      const isSent = await deliver(...args);
      if (!isSent && ++refused === 2) t.mailServerIsUp = true;
      return isSent;
    };
    await assign(bobId);
    await until(() => t.mails.length > 0);
    mail.deliver = deliver;
    expect(refused).toBe(2);

    const { id } = (await unread(bob))[0]!;
    const job = { organizationId: ann.organizationId, notificationId: id };
    await Promise.all([1, 2, 3].map(() => t.app.get(Notifier).enqueue(job)));
    await settle();
    expect(t.mails).toHaveLength(1);
  });

  it.each([
    ['has read it', () => bob.post('/notifications/read', {}).expect(204)],
    ['is deactivated', () => ann.patch(`/members/${bobId}`, { isActive: false }).expect(204)],
    ['cannot open the ticket, because it is deleted', () => ann.delete(ticket).expect(204)],
  ])('sends no late email to someone who %s', async (_, during) => {
    t.mailServerIsUp = false;
    const notifier = t.app.get(Notifier);
    const mail = t.app.get(MailService);
    const deliver = jest.spyOn(mail, 'deliver');
    notifier.retryDelay = 500;
    await assign(bobId);
    notifier.retryDelay = 10;
    // Right after the first try, so that the second one cannot overlap.
    await until(() => deliver.mock.calls.length === 1);
    await during();
    t.mailServerIsUp = true;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    deliver.mockRestore();
    expect(t.mails).toEqual([]);
  });

  it('marks as read by ticket or all at once, only for the caller', async () => {
    await assign(bobId);
    await newTicket('Second');
    const cat = await t.newMember(ann, 'support_agent');
    await newTicket('Third');
    const ticketId = ticket.split('/').at(-1)!;
    await bob.post('/notifications/read', { ticketId }).expect(204);
    expect((await unread(bob)).map((n) => n.ticket.subject)).toEqual(['Third', 'Second']);
    await bob.post('/notifications/read', {}).expect(204);
    expect((await inbox(bob)).meta.unread).toBe(0);
    expect(await unread(cat)).toHaveLength(1);
    await bob.post('/notifications/read', { ticketId: 'x' }).expect(400);
  });

  it('hides notifications of deleted tickets', async () => {
    await assign(bobId);
    await ann.delete(ticket).expect(204);
    expect((await inbox(bob)).meta).toMatchObject({ total: 0, unread: 0 });
  });

  it('signals only the person concerned, without content', async () => {
    await t.app.listen(0);
    const { port } = (t.app.getHttpServer() as { address: () => AddressInfo }).address();
    const heard: Record<string, unknown[][]> = { ann: [], bob: [] };
    const connect = async (name: 'ann' | 'bob', who: Client) => {
      const socket = io(`http://127.0.0.1:${port}`, {
        path: '/api/socket.io',
        transports: ['websocket'],
        forceNew: true,
        auth: { organizationId: who.organizationId, accessToken: who.person.accessToken },
      });
      socket.on('notified', (...args: unknown[]) => heard[name]!.push(args));
      await new Promise<void>((resolve) => socket.on('connect', resolve));
      return socket;
    };
    const sockets = [await connect('ann', ann), await connect('bob', bob)];
    await assign(bobId);
    await until(() => heard.bob!.length > 0);
    await settle();
    expect(heard).toEqual({ ann: [], bob: [[]] });
    sockets.forEach((socket) => socket.disconnect());
  });
});
