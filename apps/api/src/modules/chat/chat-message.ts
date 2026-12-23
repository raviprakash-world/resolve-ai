import type { ChatMessage, ChatSource } from '@resolveai/shared';
import type { Prisma, ChatMessage as MessageRow } from '../../generated/prisma/client.js';

/** For `include`: a conversation's messages, oldest first, with what toChatMessage needs. */
export const messagesInOrder = {
  orderBy: { createdAt: 'asc' },
  include: { author: { select: { user: { select: { name: true } } } } },
} satisfies Prisma.Conversation$messagesArgs;

export const toChatMessage = (
  m: MessageRow & { author?: { user: { name: string } } | null },
): ChatMessage => ({
  id: m.id,
  role: m.role as ChatMessage['role'],
  by: m.author?.user.name ?? null,
  text: m.text,
  at: m.createdAt.toISOString(),
  sources: m.sources as unknown as ChatSource[],
  followUps: m.followUps,
  needsPerson: m.needsPerson,
  helpful: m.helpful,
});
