import { setTimeout as sleep } from 'node:timers/promises';
import { ENV, type Env } from '../../src/config/env.js';
import { hashToken } from '../../src/common/tokens.js';
import { PASSWORD, session, startApp, type TestApp } from './harness.js';

describe('accounts and sessions', () => {
  let t: TestApp;
  beforeAll(async () => (t = await startApp()));
  beforeEach(() => t.clearRateLimits());
  afterAll(() => t.app.close());

  const post = (path: string, body?: object, cookie = '') =>
    t.http().post(`/api/v1/auth/${path}`).set('cookie', cookie).send(body);
  const login = (email: string, password = PASSWORD) => post('login', { email, password });

  it('signs up through the emailed link and signs in, whatever the case of the address', async () => {
    const { email } = await t.signUp();
    const res = await login(` ${email.toUpperCase()} `).expect(200);
    const me = await t.http().get('/api/v1/me').auth(session(res).accessToken, { type: 'bearer' });
    expect(me.body).toMatchObject({ data: { email, memberships: [] } });
  });

  it('lets only invited people in while sign-up is closed', async () => {
    const admin = await t.newOrganization();
    const env = t.app.get<Env>(ENV);
    env.SIGN_UP = 'closed';
    try {
      const closed = { error: { code: 'SIGN_UP_CLOSED' } };
      const email = t.newEmail();
      const res = await post('register', { email, name: 'Stranger' }).expect(403);
      expect(res.body).toMatchObject(closed);
      expect(await t.prisma.user.count({ where: { email } })).toBe(0);

      const agent = await t.newMember(admin, 'support_agent');
      expect((await agent.post('/organizations', { name: 'Own' }).expect(403)).body).toMatchObject(
        closed,
      );
      await login(agent.email).expect(200);
      await post('forgot-password', { email: agent.email }).expect(204);
    } finally {
      env.SIGN_UP = 'open';
    }
  });

  it('protects the refresh cookie and never returns the token in the body', async () => {
    const { email } = await t.signUp();
    const res = await login(email).expect(200);
    expect(res.headers['set-cookie']?.[0]).toMatch(
      /^refresh_token=.+; Path=\/api\/v1\/auth; .*HttpOnly; SameSite=Strict$/,
    );
    expect(Object.keys((res.body as { data: object }).data)).toEqual(['accessToken']);
  });

  it('stores neither passwords nor tokens in readable form', async () => {
    const { email, cookie } = await t.signUp();
    const user = await t.prisma.user.findUniqueOrThrow({
      where: { email },
      include: { refreshTokens: true },
    });
    const token = cookie.split('=')[1]!;
    expect(JSON.stringify(user)).not.toContain(PASSWORD);
    expect(user.refreshTokens.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
  });

  it('answers the same for known and unknown addresses', async () => {
    const { email } = await t.signUp();
    const unknown = t.newEmail();
    await post('register', { email, name: 'Someone else' }).expect(204);
    await post('forgot-password', { email: unknown }).expect(204);
    const wrong = await login(email, 'wrong password').expect(401);
    const missing = await login(unknown).expect(401);
    const error = { error: { code: 'WRONG_CREDENTIALS', message: 'Wrong email or password' } };
    expect(wrong.body).toMatchObject(error);
    expect(missing.body).toMatchObject(error);
    expect(t.mails.some((m) => m.to === unknown)).toBe(false);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.name).toBe('Test Person');
  });

  it('cannot sign in before a password is set', async () => {
    const email = t.newEmail();
    await post('register', { email, name: 'Pending' }).expect(204);
    await login(email).expect(401);
  });

  it('accepts a password link once, and only while it is valid', async () => {
    const { email } = await t.signUp();
    await post('forgot-password', { email }).expect(204);
    const token = t.linkToken(email);
    const both = await Promise.all([
      post('set-password', { token, password: 'first new password' }),
      post('set-password', { token, password: 'second new password' }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);

    await post('forgot-password', { email }).expect(204);
    await t.prisma.passwordToken.updateMany({
      where: { user: { email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await post('set-password', { token: t.linkToken(email), password: PASSWORD });
    expect(expired.body).toMatchObject({ error: { code: 'INVALID_LINK' } });
  });

  it('ends every session when the password is reset or changed', async () => {
    const { email, cookie } = await t.signUp();
    await post('forgot-password', { email });
    const res = await post('set-password', { token: t.linkToken(email), password: PASSWORD });
    await post('refresh', {}, cookie).expect(401);

    const { accessToken, cookie: current } = session(res);
    const change = (currentPassword: string) =>
      post('change-password', { currentPassword, newPassword: 'another long password' }).auth(
        accessToken,
        { type: 'bearer' },
      );
    await change('not my password').expect(400);
    const changed = await change(PASSWORD).expect(200);
    await post('refresh', {}, current).expect(401);
    await post('refresh', {}, session(changed).cookie).expect(200);
  });

  it('rotates refresh tokens and ends the session when an old one is used again', async () => {
    const { cookie: first } = await t.signUp();
    const { cookie: second } = session(await post('refresh', {}, first).expect(200));
    expect(second).not.toBe(first);
    await post('refresh', {}, first).expect(401);
    await post('refresh', {}, second).expect(401);
  });

  it('lets only one of several simultaneous refreshes win', async () => {
    const { cookie } = await t.signUp();
    const all = await Promise.all(Array.from({ length: 5 }, () => post('refresh', {}, cookie)));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('makes a refresh wait for a password change that is under way', async () => {
    const { email, cookie } = await t.signUp();
    // The same steps as setPassword and changePassword, with a pause between them.
    const refresh = await t.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { email }, data: { passwordHash: 'new' } });
      const pending = post('refresh', {}, cookie).then((res) => res.status);
      await sleep(400);
      await tx.refreshToken.deleteMany({ where: { userId: user.id } });
      return { pending };
    });
    expect(await refresh.pending).toBe(401);
  });

  it('signs out', async () => {
    const { cookie } = await t.signUp();
    const res = await post('logout', {}, cookie).expect(204);
    expect(res.headers['set-cookie']?.[0]).toMatch(/^refresh_token=;/);
    await post('refresh', {}, cookie).expect(401);
  });

  it('limits password guessing per account and mail per address', async () => {
    const { email } = await t.signUp();
    for (let i = 0; i < 10; i++) await login(email, 'wrong password').expect(401);
    await login(email).expect(429);
    const other = t.newEmail();
    for (let i = 0; i < 3; i++) await post('forgot-password', { email: other }).expect(204);
    await post('forgot-password', { email: other }).expect(429);
  });

  it('rejects missing, forged and unsigned access tokens', async () => {
    const { accessToken } = await t.signUp();
    const [header, payload] = accessToken.split('.');
    const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    for (const token of ['', `${header}.${payload}.AAAA`, `${none}.${payload}.`]) {
      await t.http().get('/api/v1/me').set('authorization', `Bearer ${token}`).expect(401);
    }
  });

  it('names the invalid fields without repeating their values', async () => {
    const res = await post('set-password', { token: 'x', password: 'short-one' }).expect(400);
    expect(res.body).toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: ['password: Use at least 12 characters'] },
    });
    expect(res.text).not.toContain('short-one');
  });
});
