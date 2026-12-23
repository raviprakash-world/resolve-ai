import { ConflictException, Injectable } from '@nestjs/common';
import type { ReplySuggestion, SuggestedSource, SuggestReply } from '@resolveai/shared';
import { PrismaService } from '../../database/prisma.service.js';
import type { Actor } from '../access/access.js';
import { AiClient, type SuggestionRequest } from '../ai/ai.client.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { TicketsService } from './tickets.service.js';

// shortcut: older messages are left out; send a summary of them when tickets get longer than this.
const MAX_MESSAGES = 20;

/** Drafts for agents. Nothing is stored or sent: that takes the agent's own reply. */
@Injectable()
export class ReplySuggester {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: TicketsService,
    private readonly knowledge: KnowledgeService,
    private readonly ai: AiClient,
  ) {}

  async suggest(actor: Actor, id: string, { previous }: SuggestReply): Promise<ReplySuggestion> {
    const { organizationId } = actor;
    const ticket = await this.tickets.get(actor, id);
    if (ticket.status === 'closed') {
      throw new ConflictException({ code: 'TICKET_CLOSED', message: 'This ticket is closed' });
    }
    const { name: company } = await this.prisma.scoped('organization', organizationId, (tx) =>
      tx.organization.findUniqueOrThrow({ where: { id: organizationId } }),
    );

    const messages: (SuggestionRequest['messages'][number] & { at: string })[] = [
      ...(ticket.conversation ?? []).map(({ role, text, at }) => ({ from: role, text, at })),
      // Internal notes stay out, so no draft can ever repeat one to the customer.
      ...ticket.timeline.flatMap((item) =>
        item.kind === 'comment' && !item.isInternal
          ? [{ from: 'agent' as const, text: item.body, at: item.at }]
          : [],
      ),
    ].sort((a, b) => (a.at < b.at ? -1 : 1));

    const lastQuestion = messages.findLast((m) => m.from === 'customer')?.text;
    const searches = [
      `${ticket.subject}\n${ticket.description}`,
      ticket.classification?.intent ?? '',
      lastQuestion ?? '',
    ].filter((text) => text !== '');
    const passages = await this.knowledge.search(organizationId, searches);
    const draft = await this.ai.suggestReply({
      company,
      customer: ticket.customer.name,
      subject: ticket.subject,
      description: ticket.description,
      messages: messages.slice(-MAX_MESSAGES).map(({ from, text }) => ({ from, text })),
      passages: passages.map((p) => p.text),
      previous,
    });
    const sources = draft.sources.map((i): SuggestedSource => {
      const { documentName, heading, page, isPublic } = passages[i]!;
      return { documentName, heading, page, isPublic };
    });
    return {
      summary: draft.summary,
      reply: draft.reply,
      nextAction: draft.next_action,
      // Several passages can come from one section.
      sources: [...new Map(sources.map((s) => [JSON.stringify(s), s])).values()],
    };
  }
}
