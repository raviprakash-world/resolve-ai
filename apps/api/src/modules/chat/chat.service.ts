import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Chat, ChatInfo, ChatSource, Contact } from '@resolveai/shared';
import { hashToken, newToken } from '../../common/tokens.js';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import type { Conversation, Prisma } from '../../generated/prisma/client.js';
import { RateLimiter } from '../access/rate-limit.guard.js';
import { AiClient, AiError } from '../ai/ai.client.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { Live } from '../live/live.js';
import { Notifier } from '../notifications/notifier.js';
import { openTicket } from '../tickets/open-ticket.js';
import { TicketClassifier } from '../tickets/ticket-classifier.js';
import { messagesInOrder, toChatMessage } from './chat-message.js';

/** Older messages reach the AI only through the summary. */
const REMEMBERED_MESSAGES = 6;
/** Caps what strangers can cost an organization. shortcut: one limit for all; make it a setting when plans differ. */
const PER_ORGANIZATION = { max: 1_000, seconds: 86_400 };
/** Lower than the limit for messages, because people who write to a person cost nothing. */
const PER_VISITOR = { max: 60, seconds: 3_600 };

/** Everyone here is a stranger: only the conversation's token gives access, and only to it. */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiter,
    private readonly knowledge: KnowledgeService,
    private readonly ai: AiClient,
    private readonly classifier: TicketClassifier,
    private readonly live: Live,
    private readonly notifier: Notifier,
  ) {}

  async info(organizationId: string): Promise<ChatInfo> {
    const name = await this.inChat(organizationId, (_, { name }) => Promise.resolve(name));
    return { name, isTeamAvailable: await this.live.isTeamAvailable(organizationId) };
  }

  start(organizationId: string) {
    return this.inChat(organizationId, async (tx) => {
      const token = newToken();
      await tx.conversation.create({ data: { organizationId, tokenHash: hashToken(token) } });
      return { token };
    });
  }

  history(organizationId: string, token?: string): Promise<Chat> {
    return this.inChat(organizationId, async (tx) => {
      const { id, ticket, agent } = await find(tx, organizationId, token);
      const messages = await tx.chatMessage.findMany({
        where: { organizationId, conversationId: id },
        ...messagesInOrder,
      });
      return {
        messages: messages.map(toChatMessage),
        ticketNumber: ticket?.number ?? null,
        agentName: agent?.user.name ?? null,
      };
    });
  }

  /**
   * Stores the question together with its answer, so after a failure the visitor can just resend.
   * Once a person has joined, only the question is stored, and the person answers.
   */
  async ask(organizationId: string, token: string | undefined, text: string, ip: string) {
    const askedAt = new Date();
    const { company, conversation, recent, forAgent } = await this.inChat(
      organizationId,
      async (tx, { name }) => {
        const conversation = await lock(tx, organizationId, token);
        if (conversation.agentId) {
          const forAgent = await storeForAgent(tx, conversation, text, askedAt);
          return { company: name, conversation, recent: [], forAgent };
        }
        const recent = await tx.chatMessage.findMany({
          where: { organizationId, conversationId: conversation.id },
          orderBy: { createdAt: 'desc' },
          take: REMEMBERED_MESSAGES,
        });
        return { company: name, conversation, recent: recent.reverse() };
      },
    );
    if (forAgent) {
      this.live.changed(organizationId, conversation.id);
      return [toChatMessage(forAgent)];
    }
    await this.limiter.hit(`chat-visitor:${ip}`, PER_VISITOR);
    await this.limiter.hit(`chat:${organizationId}`, PER_ORGANIZATION);

    const { passages, reply } = await this.answer(organizationId, {
      company,
      question: text,
      summary: conversation.summary,
      history: recent.map((m) => ({
        role: m.role === 'customer' ? 'customer' : 'assistant',
        text: m.text,
      })),
    });
    const sources = reply.sources.map((i): ChatSource => {
      const { documentName, heading, page } = passages[i]!;
      return { documentName, heading, page };
    });
    const message = { organizationId, conversationId: conversation.id };

    const stored = await this.prisma.scoped('organization', organizationId, async (tx) => {
      const current = await lock(tx, organizationId, token);
      // A person has joined while the AI was thinking, so its answer comes too late.
      if (current.agentId) return [await storeForAgent(tx, current, text, askedAt)];
      const needsPerson =
        reply.intent === 'wants_person' || (reply.intent === 'question' && !reply.answered);
      const question = await tx.chatMessage.create({
        data: { ...message, role: 'customer', text, createdAt: askedAt },
      });
      const answer = await tx.chatMessage.create({
        data: {
          ...message,
          role: 'assistant',
          text: reply.answer,
          // Several passages can come from one section.
          sources: [
            ...new Map(sources.map((s) => [JSON.stringify(s), s])).values(),
          ] as unknown as Prisma.InputJsonArray,
          followUps: reply.follow_ups,
          needsPerson,
          createdAt: new Date(),
        },
      });
      await tx.conversation.update({
        where: { id: conversation.id, organizationId },
        data: {
          summary: reply.summary,
          lastMessageAt: answer.createdAt,
          // Whoever has asked for a person keeps waiting, whatever the AI answers.
          waitingSince: current.ticketId || needsPerson ? (current.waitingSince ?? askedAt) : null,
        },
      });
      return [question, answer];
    });
    this.live.changed(organizationId, conversation.id);
    return stored.map((m) => toChatMessage(m));
  }

  rate(organizationId: string, token: string | undefined, id: string, helpful: boolean) {
    return this.inChat(organizationId, async (tx) => {
      const { id: conversationId } = await find(tx, organizationId, token);
      const { count } = await tx.chatMessage.updateMany({
        where: { id, organizationId, conversationId, role: 'assistant' },
        data: { helpful },
      });
      if (count === 0) throw new NotFoundException('Message not found');
    });
  }

  /** Works without the AI. Never tells whether the email address is already known. */
  async askPerson(organizationId: string, token: string | undefined, contact: Contact) {
    const { name, email, message } = contact;
    const { ticketNumber, newId, conversationId, news } = await this.inChat(
      organizationId,
      async (tx) => {
        // The lock makes a second click wait, and then find the first ticket.
        const { id, ticket, agentId, waitingSince } = await lock(tx, organizationId, token);
        if (ticket)
          return { ticketNumber: ticket.number, newId: null, conversationId: id, news: [] };

        // Anyone can type any address, so a known customer's details stay as they are.
        await tx.customer.createMany({
          data: { organizationId, name, email },
          skipDuplicates: true,
        });
        const customer = await tx.customer.findFirstOrThrow({
          where: { organizationId, email, deletedAt: null },
        });
        const byCustomer = { organizationId, memberId: null };
        // Someone from the team may have answered in the chat already.
        const answer = await tx.chatMessage.findFirst({
          where: { organizationId, conversationId: id, role: 'agent' },
        });
        const opened = await openTicket(tx, byCustomer, {
          firstResponseAt: answer && new Date(),
          customerId: customer.id,
          subject: message.split('\n')[0]!.slice(0, 200),
          description: message,
        });
        await tx.conversation.update({
          where: { id, organizationId },
          data: {
            ticketId: opened.id,
            lastMessageAt: new Date(),
            waitingSince: agentId ? waitingSince : (waitingSince ?? new Date()),
          },
        });
        const news = await this.notifier.record(tx, byCustomer, 'ticket_created', opened.id, {});
        return { ticketNumber: opened.number, newId: opened.id, conversationId: id, news };
      },
    );
    if (newId) {
      this.live.changed(organizationId, conversationId);
      await this.notifier.deliver(organizationId, news);
      await this.classifier.enqueue({ organizationId, ticketId: newId, hasPriority: false });
    }
    return { ticketNumber };
  }

  private async answer(
    organizationId: string,
    question: Omit<Parameters<AiClient['answer']>[0], 'passages'>,
  ) {
    try {
      // "And how much is it?" says little alone, so the question before it is searched as well.
      const before = question.history.findLast((m) => m.role === 'customer');
      const searches = [question.question];
      if (before) searches.push(`${before.text}\n${question.question}`);
      const passages = await this.knowledge.search(organizationId, searches, { publicOnly: true });
      const texts = passages.map((p) => p.text);
      return { passages, reply: await this.ai.answer({ ...question, passages: texts }) };
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      // The reason is for the team, not for the public.
      this.logger.warn(`No chat answer: ${err.message}`);
      throw new ServiceUnavailableException({
        code: 'CHAT_UNAVAILABLE',
        message: 'The assistant can’t answer right now. Try again, or talk to a person',
      });
    }
  }

  /** Runs in the organization's scope, if its chat is on. */
  private inChat<T>(
    organizationId: string,
    work: (tx: Tx, organization: { name: string }) => Promise<T>,
  ) {
    return this.prisma.scoped('organization', organizationId, async (tx) => {
      const organization = await tx.organization.findFirst({
        where: { id: organizationId, chatEnabled: true },
        select: { name: true },
      });
      if (!organization) throw new NotFoundException('This chat is not available');
      return work(tx, organization);
    });
  }
}

async function find(tx: Tx, organizationId: string, token = '') {
  const conversation = await tx.conversation.findUnique({
    where: { organizationId_tokenHash: { organizationId, tokenHash: hashToken(token) } },
    include: {
      ticket: { select: { number: true } },
      agent: { select: { user: { select: { name: true } } } },
    },
  });
  if (!conversation) {
    throw new NotFoundException({
      code: 'CONVERSATION_NOT_FOUND',
      message: 'This conversation has ended. Start a new one',
    });
  }
  return conversation;
}

/** Until the transaction ends, nobody can join or leave, and no second ticket can be opened. */
async function lock(tx: Tx, organizationId: string, token = '') {
  await tx.$queryRaw`SELECT id FROM conversations
    WHERE token_hash = ${hashToken(token)} AND organization_id = ${organizationId}::uuid FOR UPDATE`;
  return find(tx, organizationId, token);
}

async function storeForAgent(tx: Tx, conversation: Conversation, text: string, createdAt: Date) {
  const { id, organizationId, waitingSince } = conversation;
  await tx.conversation.update({
    where: { id, organizationId },
    data: { lastMessageAt: createdAt, waitingSince: waitingSince ?? createdAt },
  });
  return tx.chatMessage.create({
    data: { organizationId, conversationId: id, role: 'customer', text, createdAt },
  });
}
