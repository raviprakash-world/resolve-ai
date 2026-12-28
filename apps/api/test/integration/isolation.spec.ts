import type { Invitation, Team } from '@resolveai/shared';
import { PERMISSIONS, roleSchema } from '@resolveai/shared';
import { type Client, startApp, type TestApp } from './harness.js';

const TENANT_TABLES = [
  'organizations',
  'organization_members',
  'invitations',
  'teams',
  'team_members',
  'audit_logs',
  'customers',
  'tickets',
  'ticket_comments',
  'ticket_activities',
  'ticket_assignments',
  'knowledge_documents',
  'document_chunks',
  'conversations',
  'chat_messages',
  'notifications',
];

describe('tenant isolation', () => {
  let t: TestApp;
  let ours: Client;
  let theirs: Client;
  let theirVisitor: Awaited<ReturnType<TestApp['newConversation']>>;
  let their: {
    memberId: string;
    teamId: string;
    invitationId: string;
    customerId: string;
    ticketId: string;
    documentId: string;
    chatId: string;
  };

  beforeAll(async () => {
    t = await startApp();
    await t.clearRateLimits();
    ours = await t.newOrganization('Ours');
    theirs = await t.newOrganization('Theirs');
    const memberId = await theirs.memberId();
    const team = await theirs.post('/teams', { name: 'Secret team' }).expect(201);
    const teamId = (team.body as { data: Team }).data.id;
    await theirs.put(`/teams/${teamId}/members/${memberId}`).expect(204);
    await theirs.post('/invitations', { email: t.newEmail(), role: 'support_agent' }).expect(204);
    const invitations = await theirs.get('/invitations');
    const invitationId = (invitations.body as { data: Invitation[] }).data[0]!.id;
    const id = async (path: string, body: object) =>
      ((await theirs.post(path, body).expect(201)).body as { data: { id: string } }).data.id;
    const customerId = await id('/customers', { name: 'Secret customer' });
    const ticketId = await id('/tickets', {
      customerId,
      subject: 'Secret ticket',
      description: 'Secret',
    });
    await theirs.post(`/tickets/${ticketId}/assign`, { assigneeId: memberId }).expect(204);
    await theirs.post(`/tickets/${ticketId}/reply`, { body: 'x', isInternal: true }).expect(204);
    const upload = await theirs
      .upload('post', '/knowledge/documents', 'Secret.txt', 'Secret words')
      .expect(201);
    // Tells our second person about a ticket.
    const colleague = await t.newMember(theirs, 'support_agent');
    await theirs
      .post(`/tickets/${ticketId}/assign`, { assigneeId: await colleague.memberId() })
      .expect(204);
    const documentId = (upload.body as { data: { id: string } }).data.id;
    await theirs.indexed('Secret.txt');
    await theirs.patch(`/knowledge/documents/${documentId}`, { isPublic: true }).expect(204);
    await theirs.patch('/organization', { chatEnabled: true }).expect(204);
    theirVisitor = await t.newConversation(theirs.organizationId);
    await theirVisitor.post('/messages', { text: 'Secret words' }).expect(201);
    const chats = await theirs.get('/conversations?filter=all').expect(200);
    const chatId = (chats.body as { data: { id: string }[] }).data[0]!.id;
    their = { memberId, teamId, invitationId, customerId, ticketId, documentId, chatId };
  });
  afterAll(() => t.app.close());

  it('refuses the header of an organization the user is not in', async () => {
    const intruder = t.as(ours.person, theirs.organizationId);
    await intruder.get('/members').expect(403);
    await intruder.get('/teams').expect(403);
    await intruder.patch('/organization', { name: 'Hacked' }).expect(403);
    await t.as(ours.person, 'not-a-uuid').get('/members').expect(403);
  });

  it('does not list anything from another organization', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const thisYear = `from=${today}&to=${today}&timeZone=UTC`;
    for (const path of [
      '/members',
      '/teams',
      '/invitations',
      '/customers',
      '/tickets',
      `/tickets?customerId=${their.customerId}`,
      `/tickets?teamId=${their.teamId}`,
      '/tickets/assignees',
      `/tickets/assignees?teamId=${their.teamId}`,
      '/conversations?filter=all',
      '/notifications',
      `/analytics/agents?${thisYear}`,
      '/knowledge/documents',
      '/knowledge/search?question=secret words',
    ]) {
      const { text } = await ours.get(path).expect(200);
      expect(text).not.toContain(theirs.email);
      expect(text).not.toContain('Secret');
    }
  });

  it('treats IDs from another organization as missing', async () => {
    await ours.patch(`/members/${their.memberId}`, { isActive: false }).expect(404);
    await ours.patch(`/teams/${their.teamId}`, { name: 'Hacked' }).expect(404);
    await ours.delete(`/teams/${their.teamId}`).expect(404);
    await ours.put(`/teams/${their.teamId}/members/${await ours.memberId()}`).expect(404);
    await ours.delete(`/invitations/${their.invitationId}`).expect(404);
    const team = await ours.post('/teams', { name: 'Ours' }).expect(201);
    const { id } = (team.body as { data: Team }).data;
    await ours.put(`/teams/${id}/members/${their.memberId}`).expect(404);

    const reply = { body: 'x', isInternal: true };
    await ours.get(`/customers/${their.customerId}`).expect(404);
    await ours.put(`/customers/${their.customerId}`, { name: 'Hacked' }).expect(404);
    await ours.delete(`/customers/${their.customerId}`).expect(404);
    await ours.get(`/tickets/${their.ticketId}`).expect(404);
    await ours.patch(`/tickets/${their.ticketId}`, { subject: 'Hacked' }).expect(404);
    await ours.post(`/tickets/${their.ticketId}/resolve`).expect(404);
    await ours.post(`/tickets/${their.ticketId}/reply`, reply).expect(404);
    await ours.post(`/tickets/${their.ticketId}/suggestion`, {}).expect(404);
    await ours.delete(`/tickets/${their.ticketId}`).expect(404);

    const chat = `/conversations/${their.chatId}`;
    await ours.get(chat).expect(404);
    await ours.post(`${chat}/join`).expect(404);
    await ours.post(`${chat}/leave`).expect(404);
    await ours.post(`${chat}/messages`, { text: 'Hacked' }).expect(404);
    const document = `/knowledge/documents/${their.documentId}`;
    await ours.upload('put', `${document}/file`, 'x.txt', 'Hacked').expect(404);
    await ours.post(`${document}/reindex`).expect(404);
    await ours.patch(document, { isPublic: true }).expect(404);
    await ours.delete(document).expect(404);
    const ticket = { subject: 'x', description: 'x' };
    await ours.post('/tickets', { ...ticket, customerId: their.customerId }).expect(404);
    const customer = await ours.post('/customers', { name: 'Ours' }).expect(201);
    const customerId = (customer.body as { data: { id: string } }).data.id;
    const own = await ours.post('/tickets', { ...ticket, customerId }).expect(201);
    const assign = `/tickets/${(own.body as { data: { id: string } }).data.id}/assign`;
    await ours.post(assign, { assigneeId: their.memberId }).expect(404);
    await ours.post(assign, { teamId: their.teamId }).expect(404);
    await ours.post(assign, { teamId: their.teamId, auto: true }).expect(409);
  });

  it('answers a visitor only from the organization of the chat', async () => {
    await ours.patch('/organization', { chatEnabled: true }).expect(204);
    const visitor = await t.newConversation(ours.organizationId);
    const { text } = await visitor.post('/messages', { text: 'Secret words' }).expect(201);
    expect(text).toContain('I am not sure');
    expect(text).not.toContain('Secret.txt');
  });

  it('drafts a reply only from own documents', async () => {
    const customer = await ours.post('/customers', { name: 'Own' }).expect(201);
    const customerId = (customer.body as { data: { id: string } }).data.id;
    const body = { customerId, subject: 'Secret', description: 'words' };
    const ticket = await ours.post('/tickets', body).expect(201);
    const { id } = (ticket.body as { data: { id: string } }).data;
    await ours.post(`/tickets/${id}/suggestion`, {}).expect(200);
    expect(t.drafts.at(-1)!.passages).toEqual([]);
  });

  // The rest goes around the services, to prove that the database itself is a second barrier.
  const count = async (table: string, scope?: string) => {
    const sql = `SELECT count(*)::int AS n FROM ${table}`;
    const rows = scope
      ? await t.prisma.scoped('organization', scope, (tx) =>
          tx.$queryRawUnsafe<{ n: number }[]>(sql),
        )
      : await t.prisma.$queryRawUnsafe<{ n: number }[]>(sql);
    return rows[0]!.n;
  };

  it.each(TENANT_TABLES)('%s: no rows without a scope, only own rows with one', async (table) => {
    expect(await count(table)).toBe(0);
    expect(await count(table, theirs.organizationId)).toBeGreaterThan(0);
    const column = table === 'organizations' ? 'id' : 'organization_id';
    expect(await count(`${table} WHERE ${column} = '${theirs.organizationId}'`)).toBe(0);
    const foreign = `${table} WHERE ${column} <> '${ours.organizationId}'`;
    expect(await count(foreign, ours.organizationId)).toBe(0);
  });

  it('covers every table that belongs to an organization', async () => {
    const tables = await t.prisma.$queryRaw<{ name: string; rls: boolean }[]>`
      SELECT c.relname AS name, c.relrowsecurity AS rls FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id'
      WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`;
    expect(tables.filter((table) => !table.rls)).toEqual([]);
    expect(tables.map((table) => table.name).sort()).toEqual(
      TENANT_TABLES.filter((name) => name !== 'organizations').sort(),
    );
  });

  it('cannot write into another organization', async () => {
    const write = t.prisma.scoped('organization', ours.organizationId, (tx) =>
      tx.team.create({ data: { organizationId: theirs.organizationId, name: 'Planted' } }),
    );
    await expect(write).rejects.toThrow(/row-level security/);
  });

  it('does not keep a scope on the connection after the transaction', async () => {
    await Promise.all(Array.from({ length: 20 }, () => count('teams', theirs.organizationId)));
    const after = await Promise.all(Array.from({ length: 20 }, () => count('teams')));
    expect(after.every((n) => n === 0)).toBe(true);
  });

  it('gives the API no way to rewrite logs, replies, roles or the migration history', async () => {
    for (const sql of [
      `UPDATE audit_logs SET action = 'x'`,
      `DELETE FROM audit_logs`,
      `DELETE FROM organization_members`,
      `UPDATE ticket_comments SET body = 'x'`,
      `DELETE FROM ticket_activities`,
      `DELETE FROM tickets`,
      `UPDATE document_chunks SET text = 'x'`,
      `UPDATE chat_messages SET text = 'x'`,
      `DELETE FROM chat_messages`,
      `UPDATE notifications SET member_id = actor_id`,
      `INSERT INTO "_PermissionToRole" VALUES ('members:manage', 'support_agent')`,
      `DELETE FROM _prisma_migrations`,
    ]) {
      await expect(t.prisma.$executeRawUnsafe(sql)).rejects.toThrow(/permission denied/);
    }
  });

  it('has the roles and permissions that the shared package describes', async () => {
    const keys = (rows: { key: string }[]) => rows.map((r) => r.key).sort();
    expect(keys(await t.prisma.permission.findMany())).toEqual([...PERMISSIONS].sort());
    expect(keys(await t.prisma.role.findMany())).toEqual([...roleSchema.options].sort());
  });
});
