import type { Chat, Conversation, ConversationSummary, Member, Page } from '@resolveai/shared';
import { JwtService } from '@nestjs/jwt';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { type Client, startApp, type TestApp } from './harness.js';

type Visitor = Awaited<ReturnType<TestApp['newConversation']>>;
const noor = { name: 'Noor', email: 'noor@example.com', message: 'Please help' };

describe('live chat', () => {
  let t: TestApp;
  let url: string;
  let ann: Client;
  let bob: Client;
  let visitor: Visitor;
  let chat: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startApp();
    await t.app.listen(0);
    const { port } = (t.app.getHttpServer() as { address: () => AddressInfo }).address();
    url = `http://127.0.0.1:${port}`;
  });
  beforeEach(async () => {
    await t.clearRateLimits();
    t.questions.length = 0;
    ann = await t.newOrganization();
    await ann.patch('/organization', { chatEnabled: true }).expect(204);
    bob = await t.newMember(ann, 'support_agent');
    visitor = await t.newConversation(ann.organizationId);
    await ask('first');
    chat = `/conversations/${(await list(ann, 'all'))[0]!.id}`;
  });
  afterEach(() => sockets.splice(0).forEach((socket) => socket.disconnect()));
  afterAll(() => t.app.close());

  const ask = async (text: string, who = visitor) =>
    ((await who.post('/messages', { text }).expect(201)).body as { data: { role: string }[] }).data;
  const list = async (who: Client, filter: string) =>
    (
      (await who.get(`/conversations?filter=${filter}`).expect(200))
        .body as Page<ConversationSummary>
    ).data;
  const get = async (who = ann) =>
    ((await who.get(chat).expect(200)).body as { data: Conversation }).data;
  const history = async () =>
    ((await visitor.get('/messages').expect(200)).body as { data: Chat }).data;
  const say = (who: Client, text: string) => who.post(`${chat}/messages`, { text });

  /** Resolves once the server has accepted or refused. */
  const connect = async (auth: object) => {
    const socket = io(url, {
      path: '/api/socket.io',
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      auth,
    });
    sockets.push(socket);
    const accepted = await new Promise<boolean>((resolve) => {
      socket.on('connect', () => resolve(true));
      socket.on('connect_error', () => resolve(false));
    });
    return { socket, accepted };
  };
  const connectMember = (who: Client, organizationId = who.organizationId) =>
    connect({ organizationId, accessToken: who.person.accessToken });
  const next = (socket: Socket, event: string) =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No "${event}" in time`)), 3_000);
      socket.once(event, (value: unknown) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  const hears = async (socket: Socket, event: string, during: () => unknown) => {
    let heard = false;
    socket.once(event, () => (heard = true));
    await during();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return heard;
  };

  it('silences the AI while a person answers, and brings it back', async () => {
    await say(ann, 'too early').expect(409);
    await ann.post(`${chat}/join`).expect(204);
    expect(await ask('to a person')).toMatchObject([{ role: 'customer' }]);
    await say(ann, 'Hello from Ann').expect(204);
    expect(t.questions).toHaveLength(1);
    const { agentName, messages } = await history();
    expect(agentName).toBe('Test Person');
    expect(messages.slice(2)).toMatchObject([
      { role: 'customer', by: null, text: 'to a person' },
      { role: 'agent', by: 'Test Person', text: 'Hello from Ann' },
    ]);

    await ann.post(`${chat}/leave`).expect(204);
    await say(ann, 'too late').expect(409);
    expect(await ask('to the AI')).toMatchObject([{ role: 'customer' }, { role: 'assistant' }]);
    expect(t.questions.at(-1)!.history.at(-1)).toEqual({
      role: 'assistant',
      text: 'Hello from Ann',
    });
    expect((await history()).agentName).toBeNull();
  });

  it('drops the AI’s answer when a person joins while it is being written', async () => {
    t.whileAnswering = () => ann.post(`${chat}/join`).expect(204);
    expect(await ask('slow')).toMatchObject([{ role: 'customer', text: 'slow' }]);
    expect((await history()).messages).toHaveLength(3);
    expect((await get()).waitingSince).not.toBeNull();
  });

  it('gives a chat to one of two people who join at once', async () => {
    const results = await Promise.all([ann, bob].map((who) => who.post(`${chat}/join`)));
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const [winner, loser] = results[0]!.status === 204 ? [ann, bob] : [bob, ann];
    await say(loser, 'me too').expect(409);
    expect((await get(winner)).agent).toMatchObject({ isMe: true });
    expect((await get(loser)).agent).toMatchObject({ isMe: false });
    // Whoever forgets a chat does not block it.
    await loser.post(`${chat}/leave`).expect(204);
    await loser.post(`${chat}/join`).expect(204);
  });

  it('lists who waits for a person, until someone answers', async () => {
    // The AI had no answer to "first".
    expect(await list(bob, 'waiting')).toMatchObject([
      { customerName: null, ticket: null, preview: 'I am not sure', agent: null },
    ]);
    await ask('hello');
    expect(await list(bob, 'waiting')).toEqual([]); // small talk needs nobody
    await visitor.post('/ticket', noor).expect(201);
    await ask('hello');
    expect(await list(bob, 'waiting')).toMatchObject([
      { customerName: 'Noor', ticket: { number: 1 } },
    ]);

    await ann.post(`${chat}/join`).expect(204);
    expect(await list(bob, 'waiting')).toEqual([]);
    expect(await list(ann, 'waiting')).toHaveLength(1);
    await say(ann, 'Hi').expect(204);
    expect(await list(ann, 'waiting')).toEqual([]);
    expect(await list(ann, 'mine')).toHaveLength(1);
    expect(await list(bob, 'mine')).toEqual([]);
    await ask('One more thing');
    expect(await list(ann, 'waiting')).toHaveLength(1);

    const id = chat.split('/').at(-1)!;
    await t.prisma.scoped('organization', ann.organizationId, (tx) =>
      tx.conversation.update({
        where: { id, organizationId: ann.organizationId },
        data: { lastMessageAt: new Date(Date.now() - 25 * 3_600_000) },
      }),
    );
    expect(await list(ann, 'waiting')).toEqual([]);
  });

  it('works without the AI, and shows the talk in the ticket', async () => {
    visitor = await t.newConversation(ann.organizationId);
    expect(await list(ann, 'all')).toHaveLength(1); // nothing was said yet
    await visitor.post('/ticket', noor).expect(201);
    const [waiting] = await list(ann, 'waiting').then((all) => all.filter((c) => c.ticket));
    expect(waiting).toMatchObject({ preview: 'Please help', customerName: 'Noor' });
    chat = `/conversations/${waiting!.id}`;
    expect((await get()).request).toBe('Please help');
    await bob.post(`${chat}/join`).expect(204);
    await say(bob, 'How can I help?').expect(204);
    const ticket = (await ann.get(`/tickets/${waiting!.ticket!.id}`).expect(200)).body as object;
    expect(ticket).toMatchObject({
      data: {
        conversationId: waiting!.id,
        conversation: [{ role: 'agent', by: 'New support_agent', text: 'How can I help?' }],
      },
    });
  });

  it('frees the chats of a member who is deactivated, and cuts their connection', async () => {
    await bob.post(`${chat}/join`).expect(204);
    const { socket } = await connectMember(bob);
    const cut = next(socket, 'disconnect');
    await ann.patch(`/members/${await bob.memberId()}`, { isActive: false }).expect(204);
    await cut;
    expect((await connectMember(bob)).accepted).toBe(false);
    expect((await get()).agent).toBeNull();
    expect(await ask('anyone?')).toHaveLength(2);
  });

  it('tells both sides about changes, but never what was said', async () => {
    const team = await connectMember(bob);
    const page = await connectMember(ann);
    const token = visitor.token;
    const online = next(team.socket, 'changed');
    const guest = await connect({ organizationId: ann.organizationId, conversationToken: token });
    const id = chat.split('/').at(-1)!;
    expect(await online).toEqual({ conversationId: id });
    expect((await get()).isOnline).toBe(true);

    const joined = next(guest.socket, 'changed');
    await ann.post(`${chat}/join`).expect(204);
    await joined;
    const heard = Promise.all([guest, team, page].map(({ socket }) => next(socket, 'changed')));
    await say(ann, 'secret words').expect(204);
    expect(await heard).toEqual(Array(3).fill({ conversationId: id }));

    const typing = next(guest.socket, 'typing');
    page.socket.emit('typing', id);
    await typing;
    const answer = next(team.socket, 'typing');
    guest.socket.emit('typing');
    expect(await answer).toEqual({ conversationId: id });

    const left = next(team.socket, 'changed');
    guest.socket.disconnect();
    await left;
    expect((await get()).isOnline).toBe(false);
  });

  it('refuses connections without access', async () => {
    const other = await t.newOrganization('Other');
    const { organizationId } = ann;
    const refused = [
      {},
      { organizationId },
      { organizationId, accessToken: 'guess' },
      { organizationId, accessToken: other.person.accessToken },
      { organizationId, conversationToken: 'guess' },
      { organizationId: other.organizationId, conversationToken: visitor.token },
    ];
    for (const auth of refused) expect((await connect(auth)).accepted).toBe(false);
    await ann.patch('/organization', { chatEnabled: false }).expect(204);
    const auth = { organizationId, conversationToken: visitor.token };
    expect((await connect(auth)).accepted).toBe(false);
  });

  it('keeps organizations and visitors apart', async () => {
    const other = await t.newOrganization('Other');
    const { organizationId } = ann;
    const auth = { organizationId, conversationToken: visitor.token };
    const stranger = await connectMember(other);
    const guest = await connect(auth);
    const second = await t.newConversation(organizationId);
    const guest2 = await connect({ organizationId, conversationToken: second.token });
    const id = chat.split('/').at(-1)!;

    expect(await hears(stranger.socket, 'changed', () => ask('x'))).toBe(false);
    expect(await hears(guest2.socket, 'changed', () => ask('x'))).toBe(false);
    expect(await hears(guest.socket, 'typing', () => stranger.socket.emit('typing', id))).toBe(
      false,
    );
    expect(await hears(guest.socket, 'typing', () => guest2.socket.emit('typing', id))).toBe(false);
    guest.socket.emit('typing', { not: 'a string' });
    expect(guest.socket.connected).toBe(true);
  });

  it('tells visitors whether someone is there, and nothing more', async () => {
    const info = async (of = ann) =>
      ((await t.visitor(of.organizationId).get('').expect(200)).body as { data: object }).data;
    const setAway = (who: Client, isAway: boolean) =>
      who.put('/members/me/availability', { isAway }).expect(204);
    const seen = async () => {
      const res = await ann.get(`/members?search=${bob.email}`).expect(200);
      return (res.body as Page<Member>).data[0]!.availability;
    };
    const gone = async (socket: Socket) => {
      socket.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 100));
    };
    const other = await t.newOrganization('Other');
    await other.patch('/organization', { chatEnabled: true }).expect(204);

    // A visitor who is connected is not one of the team.
    await connect({ organizationId: ann.organizationId, conversationToken: visitor.token });
    expect(await info()).toEqual({ name: 'Acme', isTeamAvailable: false });
    expect(await seen()).toBe('offline');

    const { socket } = await connectMember(bob);
    expect(await info()).toEqual({ name: 'Acme', isTeamAvailable: true });
    expect(await info(other)).toEqual({ name: 'Other', isTeamAvailable: false });
    expect(await seen()).toBe('available');

    await setAway(bob, true);
    expect(await info()).toMatchObject({ isTeamAvailable: false });
    expect(await seen()).toBe('away');
    expect((await bob.me()).memberships[0]).toMatchObject({ isAway: true });
    expect((await ann.me()).memberships[0]).toMatchObject({ isAway: false });
    await connectMember(ann);
    expect(await info()).toMatchObject({ isTeamAvailable: true });
    await setAway(ann, true);
    await setAway(bob, false);
    await gone(socket);
    expect(await seen()).toBe('offline');
    expect(await info()).toMatchObject({ isTeamAvailable: false });
    await bob.put('/members/me/availability', {}).expect(400);
  });

  it('ends a connection when its access token does', async () => {
    const jwt = t.app.get(JwtService);
    const { sub } = jwt.decode<{ sub: string }>(ann.person.accessToken);
    const accessToken = await jwt.signAsync({ sub }, { expiresIn: '2s' });
    const { socket, accepted } = await connect({
      organizationId: ann.organizationId,
      accessToken,
    });
    expect(accepted).toBe(true);
    expect(await next(socket, 'disconnect')).toBe('io server disconnect');
  });

  it('limits how many connections one visitor can open', async () => {
    const auth = { organizationId: ann.organizationId, conversationToken: visitor.token };
    for (let i = 0; i < 10; i++) expect((await connect(auth)).accepted).toBe(true);
    expect((await connect(auth)).accepted).toBe(false);
  });
});
