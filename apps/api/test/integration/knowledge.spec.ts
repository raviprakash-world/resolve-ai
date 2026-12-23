import type { Passage } from '@resolveai/shared';
import { AiError } from '../../src/modules/ai/ai.client.js';
import { type Client, startApp, type TestApp } from './harness.js';

const DOCUMENTS = '/knowledge/documents';
const REFUNDS = 'refund within thirty days';

describe('knowledge base', () => {
  let t: TestApp;
  let admin: Client;

  beforeAll(async () => {
    t = await startApp();
    await t.clearRateLimits();
  });
  beforeEach(async () => {
    admin = await t.newOrganization();
  });
  afterAll(() => t.app.close());

  const upload = async (name: string, content: string | Buffer) =>
    (
      (await admin.upload('post', DOCUMENTS, name, content).expect(201)).body as {
        data: { id: string };
      }
    ).data.id;
  const search = async (question: string) =>
    (
      (await admin.get(`/knowledge/search?question=${question}`).expect(200)).body as {
        data: Passage[];
      }
    ).data;

  it('makes an uploaded file searchable, and says where a passage is from', async () => {
    const id = await upload('Règles 😀.txt', `delivery takes two days\n\n${REFUNDS}`);
    expect(await admin.indexed('Règles 😀.txt')).toMatchObject({
      id,
      type: 'txt',
      version: 1,
      status: 'ready',
      isSearchable: true,
    });
    const [first, ...others] = await search(REFUNDS);
    expect(first).toMatchObject({
      documentId: id,
      documentName: 'Règles 😀.txt',
      text: REFUNDS,
      page: 2,
      confidence: 'high',
    });
    expect(others).toEqual([]);
    expect(await search('gift cards')).toEqual([]);
  });

  it('stores more chunks than fit one batch, in order', async () => {
    await upload('long.txt', Array.from({ length: 250 }, (_, i) => `number${i}`).join('\n\n'));
    await admin.indexed('long.txt');
    const wrong = await t.prisma.scoped('organization', admin.organizationId, async (tx) => {
      expect(await tx.documentChunk.count()).toBe(250);
      return tx.$queryRaw`SELECT text FROM document_chunks WHERE text <> 'number' || position`;
    });
    expect(wrong).toEqual([]);
    // Each text must also have its own vector: one shift would make every answer wrong.
    const found = await search('number249');
    expect(found).toContainEqual(expect.objectContaining({ text: 'number249', page: 250 }));
  });

  it('lets agents search, but only managers and admins change documents', async () => {
    const id = await upload('a.txt', REFUNDS);
    await admin.indexed('a.txt');
    const agent = await t.newMember(admin, 'support_agent');
    const manager = await t.newMember(admin, 'support_manager');
    await agent.get(DOCUMENTS).expect(200);
    await agent.get('/knowledge/search?question=refund').expect(200);
    await agent.upload('post', DOCUMENTS, 'b.txt', 'x').expect(403);
    await agent.upload('put', `${DOCUMENTS}/${id}/file`, 'b.txt', 'x').expect(403);
    await agent.post(`${DOCUMENTS}/${id}/reindex`).expect(403);
    await agent.delete(`${DOCUMENTS}/${id}`).expect(403);
    await manager.upload('post', DOCUMENTS, 'b.txt', 'x').expect(201);
  });

  it.each([
    ['notes.exe', 'x', 400],
    ['notes', 'x', 400],
    ['fake.pdf', 'just text', 400],
    ['fake.docx', 'just text', 400],
    ['binary.txt', Buffer.from([1, 0, 2]), 400],
    ['empty.txt', '', 400],
    ['big.txt', 'x'.repeat(10 * 1024 * 1024 + 1), 413],
  ])('refuses %s', async (name, content, status) => {
    await admin.upload('post', DOCUMENTS, name, content).expect(status);
    expect((await admin.get(DOCUMENTS)).body).toMatchObject({ data: [] });
  });

  it('needs a file, and refuses the same name twice', async () => {
    await admin.post(DOCUMENTS, {}).expect(400);
    await upload('a.txt', 'one');
    const res = await admin.upload('post', DOCUMENTS, 'a.txt', 'two').expect(409);
    expect(res.body).toMatchObject({ error: { code: 'NAME_TAKEN' } });
  });

  it('answers from the old version until the new one is ready', async () => {
    const id = await upload('a.txt', 'old rule');
    await admin.indexed('a.txt');
    let during: Passage[] = [];
    t.whileReading = async () => (during = await search('old rule'));
    await admin.upload('put', `${DOCUMENTS}/${id}/file`, 'b.txt', 'fresh policy').expect(204);
    expect(await admin.indexed('b.txt')).toMatchObject({ id, version: 2, status: 'ready' });
    expect(during).toHaveLength(1);
    expect(await search('old rule')).toEqual([]);
    expect(await search('fresh policy')).toHaveLength(1);
  });

  it('throws away the result of a version that was replaced meanwhile', async () => {
    const id = await upload('a.txt', 'first text');
    await admin.indexed('a.txt');
    t.whileReading = async () => {
      await admin.upload('put', `${DOCUMENTS}/${id}/file`, 'a.txt', 'fresh policy').expect(204);
      await admin.indexed('a.txt');
    };
    await admin.upload('put', `${DOCUMENTS}/${id}/file`, 'a.txt', 'stale words').expect(204);
    await expect(admin.indexed('a.txt')).resolves.toMatchObject({ version: 3 });
    await new Promise((done) => setTimeout(done, 300));
    expect(await search('fresh policy')).toHaveLength(1);
    expect(await search('stale words')).toEqual([]);
  });

  it('tries again after a passing failure', async () => {
    t.aiErrors.push(new AiError('busy', false), new AiError('busy', false));
    await upload('a.txt', REFUNDS);
    expect(await admin.indexed('a.txt')).toMatchObject({ status: 'ready', error: null });
    expect(t.aiErrors).toEqual([]);
  });

  it('gives up after five tries, explains why, and can be started again', async () => {
    t.aiErrors.push(...Array.from({ length: 5 }, () => new AiError('busy', false)));
    const id = await upload('a.txt', REFUNDS);
    expect(await admin.indexed('a.txt')).toMatchObject({ status: 'failed', error: 'busy' });
    await admin.post(`${DOCUMENTS}/${id}/reindex`).expect(204);
    expect(await admin.indexed('a.txt')).toMatchObject({
      status: 'ready',
      error: null,
      version: 1,
    });
  });

  it('does not repeat what cannot work, and keeps the old version', async () => {
    const id = await upload('a.txt', REFUNDS);
    await admin.indexed('a.txt');
    t.aiErrors.push(new AiError('No text found', true));
    await admin.upload('put', `${DOCUMENTS}/${id}/file`, 'a.txt', 'broken').expect(204);
    expect(await admin.indexed('a.txt')).toMatchObject({
      status: 'failed',
      error: 'No text found',
      isSearchable: true,
    });
    expect(await search(REFUNDS)).toHaveLength(1);
  });

  it('forgets a deleted document, also while it is being indexed', async () => {
    const id = await upload('a.txt', REFUNDS);
    await admin.indexed('a.txt');
    t.whileReading = () => admin.delete(`${DOCUMENTS}/${id}`).expect(204);
    await admin.post(`${DOCUMENTS}/${id}/reindex`).expect(204);
    for (let i = 0; i < 100 && t.whileReading; i++) await new Promise((r) => setTimeout(r, 20));
    await new Promise((done) => setTimeout(done, 300));
    expect(await search(REFUNDS)).toEqual([]);
    const count = await t.prisma.scoped('organization', admin.organizationId, (tx) =>
      tx.documentChunk.count(),
    );
    expect(count).toBe(0);
  });

  it('says so when the AI is not available for a search', async () => {
    t.aiErrors.push(new AiError('The AI is not available right now', false));
    const res = await admin.get('/knowledge/search?question=x').expect(503);
    expect(res.body).toMatchObject({ error: { code: 'AI_UNAVAILABLE' } });
  });
});
