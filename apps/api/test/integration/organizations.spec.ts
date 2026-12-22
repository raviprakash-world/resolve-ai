import { setTimeout as sleep } from 'node:timers/promises';
import type { Invitation, Team } from '@resolveai/shared';
import { type Client, PASSWORD, session, startApp, type TestApp } from './harness.js';

describe('organizations, members and teams', () => {
  let t: TestApp;
  let admin: Client;
  beforeAll(async () => (t = await startApp()));
  beforeEach(async () => {
    await t.clearRateLimits();
    admin = await t.newOrganization();
  });
  afterAll(() => t.app.close());

  const data = <T>(res: { body: unknown }) => (res.body as { data: T }).data;

  it('makes the creator an admin', async () => {
    const [membership] = (await admin.me()).memberships;
    expect(membership).toMatchObject({ organization: { name: 'Acme' }, role: 'org_admin' });
    expect(membership!.permissions).toContain('members:manage');
  });

  it('gives each role only its own permissions', async () => {
    const manager = await t.newMember(admin, 'support_manager');
    const agent = await t.newMember(admin, 'support_agent');
    const status = async (who: Client) => [
      (await who.get('/members')).status,
      (await who.get('/teams')).status,
      (await who.post('/teams', { name: `Team of ${who.email}` })).status,
      (await who.get('/invitations')).status,
      (await who.post('/invitations', { email: t.newEmail(), role: 'org_admin' })).status,
      (await who.patch('/organization', { name: 'Renamed' })).status,
      (await who.patch(`/members/${await who.memberId()}`, { role: 'org_admin' })).status,
    ];
    expect(await status(agent)).toEqual([200, 200, 403, 403, 403, 403, 403]);
    expect(await status(manager)).toEqual([200, 200, 201, 403, 403, 403, 403]);
    expect(await status(admin)).toEqual([200, 200, 201, 200, 204, 204, 204]);
  });

  it('removes access at once when a member is deactivated, and gives it back', async () => {
    const agent = await t.newMember(admin, 'support_agent');
    const id = await agent.memberId();
    const team = data<Team>(await admin.post('/teams', { name: 'Billing' }));
    await admin.put(`/teams/${team.id}/members/${id}`).expect(204);
    await admin.patch(`/members/${id}`, { isActive: false }).expect(204);

    await agent.get('/members').expect(403);
    expect((await agent.me()).memberships).toEqual([]);
    expect(data<Team[]>(await admin.get('/teams'))[0]!.members).toEqual([]);
    await admin.put(`/teams/${team.id}/members/${id}`).expect(404);

    await admin.patch(`/members/${id}`, { isActive: true }).expect(204);
    await agent.get('/members').expect(200);
  });

  it('keeps at least one admin, also when two remove each other at the same moment', async () => {
    const id = await admin.memberId();
    const alone = await admin.patch(`/members/${id}`, { role: 'support_agent' }).expect(409);
    expect(alone.body).toMatchObject({ error: { code: 'LAST_ADMIN' } });
    await admin.patch(`/members/${id}`, { isActive: false }).expect(409);

    const second = await t.newMember(admin, 'org_admin');
    const secondId = await second.memberId();
    // The first removal has started but is not finished when the second one arrives.
    const org = admin.organizationId;
    const removal = await t.prisma.scoped('organization', org, async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${org}::uuid FOR UPDATE`;
      await tx.organizationMember.update({ where: { id: secondId }, data: { isActive: false } });
      const pending = second.patch(`/members/${id}`, { isActive: false }).then((r) => r.status);
      await sleep(400);
      return { pending };
    });
    expect(await removal.pending).toBe(409);
  });

  it('searches and pages through members', async () => {
    for (let i = 0; i < 3; i++) await t.newMember(admin, 'support_agent');
    const res = await admin.get('/members?search=support_agent&page=2&pageSize=2').expect(200);
    expect(res.body).toMatchObject({ meta: { page: 2, pageSize: 2, total: 3 } });
    expect(data<unknown[]>(res)).toHaveLength(1);
    await admin.get('/members?pageSize=101').expect(400);
  });

  describe('invitations', () => {
    const accept = (token: string, accessToken: string) =>
      t
        .http()
        .post('/api/v1/invitations/accept')
        .auth(accessToken, { type: 'bearer' })
        .send({ token });
    const register = (token: string) =>
      t
        .http()
        .post('/api/v1/invitations/register')
        .send({ token, name: 'New', password: PASSWORD });

    it('can be accepted once by the invited account, and by nobody else', async () => {
      const invited = await t.signUp();
      await admin.post('/invitations', { email: invited.email, role: 'support_agent' }).expect(204);
      const token = t.linkToken(invited.email);
      const outsider = await t.signUp();

      expect((await accept(token, outsider.accessToken)).body).toMatchObject({
        error: { code: 'WRONG_ACCOUNT' },
      });
      // The link must not be able to replace the password of an existing account.
      expect((await register(token)).body).toMatchObject({ error: { code: 'ACCOUNT_EXISTS' } });

      const both = await Promise.all([
        accept(token, invited.accessToken),
        accept(token, invited.accessToken),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
      const res = await admin.post('/invitations', { email: invited.email, role: 'org_admin' });
      expect(res.body).toMatchObject({ error: { code: 'ALREADY_MEMBER' } });
    });

    it('finishes an unfinished sign-up and cancels its open link', async () => {
      const email = t.newEmail();
      await t.http().post('/api/v1/auth/register').send({ email, name: 'Started' }).expect(204);
      const signUpToken = t.linkToken(email);
      await admin.post('/invitations', { email, role: 'support_agent' }).expect(204);
      const { accessToken } = session(await register(t.linkToken(email)).expect(200));
      expect(accessToken).toBeTruthy();
      await t
        .http()
        .post('/api/v1/auth/set-password')
        .send({ token: signUpToken, password: PASSWORD })
        .expect(400);
    });

    it('shows what the link is for, and stops working when replaced or withdrawn', async () => {
      const email = t.newEmail();
      const preview = (token: string) =>
        t.http().post('/api/v1/invitations/preview').send({ token });
      await admin.post('/invitations', { email, role: 'support_agent' }).expect(204);
      const first = t.linkToken(email);
      expect(data(await preview(first).expect(200))).toEqual({
        organizationName: 'Acme',
        email,
        role: 'support_agent',
      });

      await admin.post('/invitations', { email, role: 'support_manager' }).expect(204);
      const second = t.linkToken(email);
      await preview(first).expect(400);
      const [invitation, ...others] = data<Invitation[]>(await admin.get('/invitations'));
      expect(others).toEqual([]);
      await admin.delete(`/invitations/${invitation!.id}`).expect(204);
      await preview(second).expect(400);
      await register(second).expect(400);
    });
  });

  it('manages teams', async () => {
    const { id } = data<Team>(await admin.post('/teams', { name: 'Billing' }).expect(201));
    const taken = await admin.post('/teams', { name: 'Billing' }).expect(409);
    expect(taken.body).toMatchObject({ error: { code: 'NAME_TAKEN' } });
    const memberId = await admin.memberId();
    await admin.put(`/teams/${id}/members/${memberId}`).expect(204);
    await admin.put(`/teams/${id}/members/${memberId}`).expect(204);
    await admin.patch(`/teams/${id}`, { name: 'Payments' }).expect(204);
    expect(data<Team[]>(await admin.get('/teams'))).toEqual([
      { id, name: 'Payments', members: [{ id: memberId, name: 'Test Person' }] },
    ]);
    await admin.delete(`/teams/${id}/members/${memberId}`).expect(204);
    await admin.delete(`/teams/${id}`).expect(204);
    await admin.get('/teams/not-a-uuid').expect(404);
    await admin.delete('/teams/not-a-uuid').expect(400);
  });

  it('records changes in the audit log', async () => {
    await admin.patch('/organization', { name: 'New name' }).expect(204);
    const logs = await t.prisma.scoped('organization', admin.organizationId, (tx) =>
      tx.auditLog.findMany({ orderBy: { createdAt: 'asc' } }),
    );
    expect(logs.map((l) => l.action)).toEqual(['organization.created', 'organization.updated']);
  });
});
