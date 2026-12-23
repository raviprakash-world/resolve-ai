import { z } from 'zod';
import type { ChatMessage } from './chat.js';
import { listSchema } from './organizations.js';

export const listConversationsSchema = listSchema.omit({ search: true }).extend({
  /** waiting: customers whom the caller could answer now. */
  filter: z.enum(['waiting', 'mine', 'all']).default('waiting'),
});
export type ListConversations = z.infer<typeof listConversationsSchema>;

/** A customer chat, as the team sees it. */
export interface ConversationSummary {
  id: string;
  /** Who answers instead of the AI. */
  agent: { name: string; isMe: boolean } | null;
  /** Null until the visitor leaves contact details. */
  customerName: string | null;
  ticket: { id: string; number: number } | null;
  /** The last message, or the ticket's subject if nothing was said. */
  preview: string;
  lastMessageAt: string;
  /** Since when the customer waits for a person. */
  waitingSince: string | null;
}

export interface Conversation extends ConversationSummary {
  messages: ChatMessage[];
  /** What the customer wrote when asking for a person. */
  request: string | null;
  /** Whether the visitor has the chat open. */
  isOnline: boolean;
}
