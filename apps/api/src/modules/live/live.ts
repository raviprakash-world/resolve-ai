import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Availability } from '@resolveai/shared';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { hashToken } from '../../common/tokens.js';
import { ENV, type Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { findMember } from '../access/access.guard.js';
import { RateLimiter } from '../access/rate-limit.guard.js';

const authSchema = z.union([
  z.object({ organizationId: z.uuid(), accessToken: z.string() }),
  z.object({ organizationId: z.uuid(), conversationToken: z.string() }),
]);

interface Who {
  organizationId: string;
  /** Null for a visitor. */
  memberId: string | null;
  /** Null for the team. */
  conversationId: string | null;
  /** Milliseconds since 1970. */
  expiresAt: number | null;
}

const teamRoom = (organizationId: string) => `team:${organizationId}`;
const memberRoom = (memberId: string) => `member:${memberId}`;
const visitorRoom = (organizationId: string, id: string) => `visitor:${organizationId}:${id}`;

/**
 * Tells open pages that something has changed. They then load it through the API, which checks every
 * request, so no content ever goes through here.
 *
 * shortcut: reaches only pages connected to this process; add the Socket.IO Redis adapter before
 * running several API instances.
 */
@Injectable()
export class Live implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(Live.name);
  private io?: Server;

  constructor(
    private readonly host: HttpAdapterHost,
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly limiter: RateLimiter,
  ) {}

  onApplicationBootstrap() {
    this.io = new Server(this.host.httpAdapter.getHttpServer() as HttpServer, {
      path: '/api/socket.io',
      serveClient: false,
      // Without long polling each connection is one request, and needs no sticky sessions.
      transports: ['websocket'],
      maxHttpBufferSize: 10_000,
    });
    this.io.use((socket, next) => {
      this.identify(socket).then(
        (who) => {
          socket.data = who;
          next();
        },
        (err: Error) => {
          this.logger.debug(`Connection refused: ${err.message}`);
          next(new Error('Refused'));
        },
      );
    });
    this.io.on('connection', (socket) => this.welcome(socket));
  }

  beforeApplicationShutdown() {
    // Open connections would keep the HTTP server from closing.
    this.io?.disconnectSockets(true);
    this.io?.engine.close();
  }

  /** Call it after the commit, or the pages load the old state. */
  changed(organizationId: string, conversationId: string) {
    this.io
      ?.to([teamRoom(organizationId), visitorRoom(organizationId, conversationId)])
      .emit('changed', { conversationId });
  }

  /** Something is new, or was read, in these members' notifications. Call it after the commit. */
  notified(memberIds: string[]) {
    if (memberIds.length > 0) this.io?.to(memberIds.map(memberRoom)).emit('notified');
  }

  isOnline(organizationId: string, conversationId: string) {
    return this.io?.sockets.adapter.rooms.has(visitorRoom(organizationId, conversationId)) ?? false;
  }

  availability({ id, isAway }: { id: string; isAway: boolean }): Availability {
    if (isAway) return 'away';
    return this.io?.sockets.adapter.rooms.has(memberRoom(id)) ? 'available' : 'offline';
  }

  async isTeamAvailable(organizationId: string) {
    const connected = [...(this.io?.sockets.adapter.rooms.get(teamRoom(organizationId)) ?? [])]
      .map(
        (socketId) => (this.io?.sockets.sockets.get(socketId)?.data as Who | undefined)?.memberId,
      )
      .filter((id) => typeof id === 'string');
    if (connected.length === 0) return false;
    const present = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.organizationMember.count({
        where: { organizationId, id: { in: connected }, isActive: true, isAway: false },
      }),
    );
    return present > 0;
  }

  dropMember(memberId: string) {
    this.io?.in(memberRoom(memberId)).disconnectSockets(true);
  }

  private async identify(socket: Socket): Promise<Who> {
    await this.limiter.hit(`live:${this.address(socket)}`, { max: 300, seconds: 60 });
    const auth = authSchema.parse(socket.handshake.auth);
    const { organizationId } = auth;
    if ('accessToken' in auth) {
      const { sub, exp } = await this.jwt.verifyAsync<{ sub: string; exp: number }>(
        auth.accessToken,
      );
      const member = await findMember(this.prisma, organizationId, sub, 'tickets:read');
      if (!member) throw new Error('No access');
      return { organizationId, memberId: member.id, conversationId: null, expiresAt: exp * 1_000 };
    }
    const conversation = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.conversation.findFirst({
        where: {
          organizationId,
          tokenHash: hashToken(auth.conversationToken),
          organization: { chatEnabled: true },
        },
        select: { id: true },
      }),
    );
    if (!conversation) throw new Error('Unknown conversation');
    const room = visitorRoom(organizationId, conversation.id);
    if ((this.io?.sockets.adapter.rooms.get(room)?.size ?? 0) >= 10) {
      throw new Error('Too many connections');
    }
    return { organizationId, memberId: null, conversationId: conversation.id, expiresAt: null };
  }

  private welcome(socket: Socket) {
    const { organizationId, memberId, conversationId, expiresAt } = socket.data as Who;
    if (conversationId) {
      void socket.join(visitorRoom(organizationId, conversationId));
      const team = () => this.io?.to(teamRoom(organizationId)).emit('changed', { conversationId });
      team(); // the visitor is online now
      socket.on('disconnect', team);
    } else {
      void socket.join([teamRoom(organizationId), memberRoom(memberId!)]);
    }
    if (expiresAt) {
      // The page connects again with a new token, if the person still has access.
      const timer = setTimeout(() => socket.disconnect(true), expiresAt - Date.now());
      socket.on('disconnect', () => clearTimeout(timer));
    }

    let lastTyping = 0;
    socket.on('typing', (to: unknown) => {
      if (Date.now() - lastTyping < 1_000) return;
      lastTyping = Date.now();
      if (conversationId) socket.to(teamRoom(organizationId)).emit('typing', { conversationId });
      // The room has the organization of the sender in its name, so no one reaches another one's.
      else if (typeof to === 'string') {
        socket.to(visitorRoom(organizationId, to)).emit('typing', { conversationId: to });
      }
    });
  }

  /** Like Express's req.ip with the same "trust proxy" setting. */
  private address({ request, handshake }: Socket) {
    const forwarded = String(handshake.headers['x-forwarded-for'] ?? '').split(',');
    const hops = [request.socket.remoteAddress, ...forwarded.reverse().map((ip) => ip.trim())];
    const known = hops.filter(Boolean);
    return known[Math.min(this.env.TRUST_PROXY_HOPS, known.length - 1)] ?? 'unknown';
  }
}
