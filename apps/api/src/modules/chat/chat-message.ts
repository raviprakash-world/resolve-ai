import type { ChatMessage, ChatSource } from '@resolveai/shared';
import type { ChatMessage as MessageRow } from '../../generated/prisma/client.js';

export const toChatMessage = (m: MessageRow): ChatMessage => ({
  id: m.id,
  role: m.role as ChatMessage['role'],
  text: m.text,
  at: m.createdAt.toISOString(),
  sources: m.sources as unknown as ChatSource[],
  followUps: m.followUps,
  needsPerson: m.needsPerson,
  helpful: m.helpful,
});
