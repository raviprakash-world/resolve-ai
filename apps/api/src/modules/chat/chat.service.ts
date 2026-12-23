import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Chat, ChatMessage, ChatSource, Contact } from '@resolveai/shared';
import { hashToken, newToken } from '../../common/tokens.js';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { RateLimiter } from '../access/rate-limit.guard.js';
import { AiClient, AiError } from '../ai/ai.client.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { openTicket } from '../tickets/open-ticket.js';
import { TicketClassifier } from '../tickets/ticket-classifier.js';
import { toChatMessage } from './chat-message.js';

/** Older messages reach the AI only through the summary. */
const REMEMBERED_MESSAGES = 6;
/** Caps what strangers can cost an organization. shortcut: one limit for all; make it a setting when plans differ. */
const PER_ORGANIZATION = { max: 1_000, seconds: 86_400 };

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
  ) {}

  info(organizationId: string) {
    return this.inChat(organizationId, (_, { name }) => Promise.resolve({ name }));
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
      const { id, ticket } = await find(tx, organizationId, token);
      const messages = await tx.chatMessage.findMany({
        where: { organizationId, conversationId: id },
        orderBy: { createdAt: 'asc' },
      });
      return { messages: messages.map(toChatMessage), ticketNumber: ticket?.number ?? null };
    });
  }

  /** Stores the question together with its answer, so after a failure the visitor can just resend. */
  async ask(organizationId: string, token: string | undefined, text: string) {
    const askedAt = new Date();
    const { company, conversation, recent } = await this.inChat(
      organizationId,
      async (tx, { name }) => {
        const conversation = await find(tx, organizationId, token);
        const recent = await tx.chatMessage.findMany({
          where: { organizationId, conversationId: conversation.id },
          orderBy: { createdAt: 'desc' },
          take: REMEMBERED_MESSAGES,
        });
        return { company: name, conversation, recent: recent.reverse() };
      },
    );
    await this.limiter.hit(`chat:${organizationId}`, PER_ORGANIZATION);

    const { passages, reply } = await this.answer(organizationId, {
      company,
      question: text,
      summary: conversation.summary,
      history: recent.map((m) => ({ role: m.role as ChatMessage['role'], text: m.text })),
    });
    const sources = reply.sources.map((i): ChatSource => {
      const { documentName, heading, page } = passages[i]!;
      return { documentName, heading, page };
    });
    const message = { organizationId, conversationId: conversation.id };

    return this.prisma.scoped('organization', organizationId, async (tx) => {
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
          needsPerson:
            reply.intent === 'wants_person' || (reply.intent === 'question' && !reply.answered),
          createdAt: new Date(),
        },
      });
      await tx.conversation.update({
        where: { id: conversation.id, organizationId },
        data: { summary: reply.summary },
      });
      return [toChatMessage(question), toChatMessage(answer)];
    });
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
    const { ticketNumber, newId } = await this.inChat(organizationId, async (tx) => {
      const { id } = await find(tx, organizationId, token);
      // The lock makes a second click wait, and then find the first ticket.
      await tx.$queryRaw`SELECT id FROM conversations
        WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid FOR UPDATE`;
      const { ticket } = await find(tx, organizationId, token);
      if (ticket) return { ticketNumber: ticket.number, newId: null };

      // Anyone can type any address, so a known customer's details stay as they are.
      await tx.customer.createMany({ data: { organizationId, name, email }, skipDuplicates: true });
      const customer = await tx.customer.findFirstOrThrow({
        where: { organizationId, email, deletedAt: null },
      });
      const opened = await openTicket(
        tx,
        { organizationId, memberId: null },
        {
          customerId: customer.id,
          subject: message.split('\n')[0]!.slice(0, 200),
          description: message,
        },
      );
      await tx.conversation.update({
        where: { id, organizationId },
        data: { ticketId: opened.id },
      });
      return { ticketNumber: opened.number, newId: opened.id };
    });
    if (newId) {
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
    include: { ticket: { select: { number: true } } },
  });
  if (!conversation) {
    throw new NotFoundException({
      code: 'CONVERSATION_NOT_FOUND',
      message: 'This conversation has ended. Start a new one',
    });
  }
  return conversation;
}
