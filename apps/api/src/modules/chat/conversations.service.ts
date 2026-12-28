import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Conversation, ConversationSummary, ListConversations, Page } from '@resolveai/shared';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../access/access.js';
import { Live } from '../live/live.js';
import { recordResponse } from '../sla/clock.js';
import { messagesInOrder, toChatMessage } from './chat-message.js';

const summary = {
  agent: { select: { id: true, user: { select: { name: true } } } },
  ticket: {
    select: {
      id: true,
      number: true,
      subject: true,
      description: true,
      deletedAt: true,
      customer: { select: { name: true } },
    },
  },
} satisfies Prisma.ConversationInclude;
type Row = Prisma.ConversationGetPayload<{ include: typeof summary }>;

/** After a day without a message nobody waits in front of the chat any more. The ticket stays. */
const WAITING_HOURS = 24;

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: Live,
  ) {}

  list(
    { organizationId, memberId }: Actor,
    { filter, page, pageSize }: ListConversations,
  ): Promise<Page<ConversationSummary>> {
    const where: Prisma.ConversationWhereInput = {
      organizationId,
      // Not the ones where the AI failed before anything was stored.
      OR: [{ messages: { some: {} } }, { ticketId: { not: null } }],
      ...(filter === 'mine' && { agentId: memberId }),
      ...(filter === 'waiting' && {
        waitingSince: { not: null },
        lastMessageAt: { gt: new Date(Date.now() - WAITING_HOURS * 3_600_000) },
        AND: { OR: [{ agentId: null }, { agentId: memberId }] },
      }),
    };
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const total = await tx.conversation.count({ where });
      const rows = await tx.conversation.findMany({
        where,
        include: { ...summary, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy:
          filter === 'waiting'
            ? [{ waitingSince: 'asc' }, { id: 'asc' }]
            : [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        data: rows.map((row) => toSummary(row, memberId, row.messages[0]?.text)),
        meta: { page, pageSize, total },
      };
    });
  }

  get({ organizationId, memberId }: Actor, id: string): Promise<Conversation> {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const row = await tx.conversation.findUnique({
        where: { id, organizationId },
        include: { ...summary, messages: messagesInOrder },
      });
      if (!row) throw new NotFoundException('Chat not found');
      return {
        ...toSummary(row, memberId, row.messages.at(-1)?.text),
        messages: row.messages.map(toChatMessage),
        request: row.ticket?.description ?? null,
        isOnline: this.live.isOnline(organizationId, id),
      };
    });
  }

  join({ organizationId, memberId }: Actor, id: string) {
    return this.change(organizationId, id, async (tx) => {
      // One statement, so of two people who click at the same time one gets the chat.
      const { count } = await tx.conversation.updateMany({
        where: { id, organizationId, OR: [{ agentId: null }, { agentId: memberId }] },
        data: { agentId: memberId },
      });
      if (count === 0) {
        throw new ConflictException({
          code: 'CHAT_TAKEN',
          message: 'Someone else has joined this chat',
        });
      }
    });
  }

  leave({ organizationId }: Actor, id: string) {
    return this.change(organizationId, id, (tx) =>
      tx.conversation.update({
        where: { id, organizationId },
        data: { agentId: null, waitingSince: null },
      }),
    );
  }

  send({ organizationId, memberId }: Actor, id: string, text: string) {
    return this.change(organizationId, id, async (tx) => {
      const now = new Date();
      const { count } = await tx.conversation.updateMany({
        where: { id, organizationId, agentId: memberId },
        data: { lastMessageAt: now, waitingSince: null },
      });
      if (count === 0) {
        // Otherwise the customer would hear from the AI and from a person at once.
        throw new ConflictException({ code: 'NOT_JOINED', message: 'Join this chat first' });
      }
      const { ticketId } = await tx.conversation.findUniqueOrThrow({
        where: { id, organizationId },
      });
      if (ticketId) await recordResponse(tx, organizationId, ticketId, now);
      await tx.chatMessage.create({
        data: {
          organizationId,
          conversationId: id,
          role: 'agent',
          authorId: memberId,
          text,
          createdAt: now,
        },
      });
    });
  }

  private async change(organizationId: string, id: string, work: (tx: Tx) => Promise<unknown>) {
    await this.prisma.scoped('organization', organizationId, async (tx) => {
      const exists = await tx.conversation.count({ where: { id, organizationId } });
      if (!exists) throw new NotFoundException('Chat not found');
      await work(tx);
    });
    this.live.changed(organizationId, id);
  }
}

const toSummary = (row: Row, memberId: string, lastText?: string): ConversationSummary => ({
  id: row.id,
  agent: row.agent && { name: row.agent.user.name, isMe: row.agent.id === memberId },
  customerName: row.ticket?.customer.name ?? null,
  ticket:
    row.ticket && !row.ticket.deletedAt ? { id: row.ticket.id, number: row.ticket.number } : null,
  preview: lastText ?? row.ticket?.subject ?? '',
  lastMessageAt: row.lastMessageAt.toISOString(),
  waitingSince: row.waitingSince?.toISOString() ?? null,
});
