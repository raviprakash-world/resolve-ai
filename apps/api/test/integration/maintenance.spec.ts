import { failedJobs } from '../../src/common/failed-jobs.js';
import { ENV, type Env } from '../../src/config/env.js';
import { AiError } from '../../src/modules/ai/ai.client.js';
import { Cleaner } from '../../src/modules/cleanup/cleaner.js';
import { startApp, type TestApp } from './harness.js';

const DAY = 86_400_000;

describe('maintenance', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
  });
  // Also forgets the jobs of the test before.
  beforeEach(() => t.clearRateLimits());
  afterAll(() => t.app.close());

  it('deletes expired sessions and links, and notifications after 90 days, but nothing newer', async () => {
    const admin = await t.newOrganization();
    const memberId = await admin.memberId();
    const { organizationId } = admin;
    const customer = await admin.post('/customers', { name: 'Cleo' }).expect(201);
    const customerId = (customer.body as { data: { id: string } }).data.id;
    const ticket = { customerId, subject: 'x', description: 'x' };
    const res = await admin.post('/tickets', ticket).expect(201);
    const ticketId = (res.body as { data: { id: string } }).data.id;
    const ages = [89, 91];
    await t.prisma.scoped('organization', organizationId, (tx) =>
      tx.notification.createMany({
        data: ages.map((days) => ({
          organizationId,
          memberId,
          ticketId,
          kind: `${days} days`,
          createdAt: new Date(Date.now() - days * DAY),
        })),
      }),
    );
    const { id: userId } = await t.prisma.user.create({
      data: { email: t.newEmail(), name: 'Noor' },
    });
    const expiresAt = new Date(Date.now() - 1_000);
    const tokenHash = `expired-${userId}`;
    await t.prisma.passwordToken.create({ data: { userId, tokenHash, expiresAt } });
    await t.prisma.refreshToken.create({
      data: { userId, tokenHash, expiresAt, familyId: userId },
    });

    await t.app.get(Cleaner).run();

    const kinds = await t.prisma.scoped('organization', organizationId, (tx) =>
      tx.notification.findMany({ where: { kind: { endsWith: 'days' } }, select: { kind: true } }),
    );
    expect(kinds).toEqual([{ kind: '89 days' }]);
    expect(await t.prisma.passwordToken.count({ where: { userId } })).toBe(0);
    expect(await t.prisma.refreshToken.count({ where: { userId } })).toBe(0);
    await admin.get('/organization/sla').expect(200); // still signed in
    expect(await t.prisma.refreshToken.count()).toBeGreaterThan(0);
  });

  it('lists jobs that gave up, and starts them again', async () => {
    const admin = await t.newOrganization();
    const { REDIS_URL } = t.app.get<Env>(ENV);
    t.aiErrors.push(new AiError('The AI is off', true));
    await admin.upload('post', '/knowledge/documents', 'a.txt', 'Open from nine').expect(201);
    expect(await admin.indexed('a.txt')).toMatchObject({ status: 'failed' });

    const lines = await failedJobs(REDIS_URL, false);
    expect(lines).toEqual([expect.stringMatching(/ documents .*The AI is off$/)]);
    expect(await failedJobs(REDIS_URL, true)).toEqual(lines);
    for (let i = 0; i < 100 && (await admin.indexed('a.txt')).status !== 'ready'; i++) {
      await new Promise((done) => setTimeout(done, 50));
    }
    expect(await admin.indexed('a.txt')).toMatchObject({ status: 'ready' });
    expect(await failedJobs(REDIS_URL, false)).toEqual([]);
  });
});
