import { z } from 'zod';
import { emailSchema, nameSchema } from './auth.js';

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1, 'Write something first').max(1_000),
});

export const chatFeedbackSchema = z.object({ helpful: z.boolean() });

export const contactSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  message: z.string().trim().min(1, 'Tell us how we can help').max(5_000),
});
export type Contact = z.infer<typeof contactSchema>;

export interface ChatInfo {
  /** The organization's name. */
  name: string;
  /** Whether a person could answer in the chat now. */
  isTeamAvailable: boolean;
}

/** Where a part of an answer comes from. */
export interface ChatSource {
  documentName: string;
  heading: string | null;
  page: number | null;
}

export interface ChatMessage {
  id: string;
  /** agent: a person from the company. */
  role: 'customer' | 'assistant' | 'agent';
  /** The person's name. Null for the others. */
  by: string | null;
  text: string;
  at: string;
  sources: ChatSource[];
  followUps: string[];
  /** The assistant has no answer, or the customer asked for a person. */
  needsPerson: boolean;
  helpful: boolean | null;
}

export interface Chat {
  messages: ChatMessage[];
  /** Set once a person has been asked for help. */
  ticketNumber: number | null;
  /** The person who answers instead of the AI. */
  agentName: string | null;
}
