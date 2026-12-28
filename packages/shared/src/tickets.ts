import { z } from 'zod';
import type { ChatMessage, ChatSource } from './chat.js';
import type { Customer } from './customers.js';
import type { Passage } from './knowledge.js';
import { type Availability, listSchema } from './organizations.js';

export const ticketStatusSchema = z.enum([
  'open',
  'in_progress',
  'pending_customer',
  'pending_internal',
  'resolved',
  'closed',
]);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  pending_customer: 'Pending customer',
  pending_internal: 'Pending internal',
  resolved: 'Resolved',
  closed: 'Closed',
};

/** Statuses that still need work. */
export const ACTIVE_STATUSES = [
  'open',
  'in_progress',
  'pending_customer',
  'pending_internal',
] as const satisfies TicketStatus[];

/** Closing takes two steps, because it is final: a closed ticket cannot change any more. */
export function nextStatuses(status: TicketStatus): TicketStatus[] {
  if (status === 'closed') return [];
  if (status === 'resolved') return ['open', 'closed'];
  return [...ACTIVE_STATUSES.filter((s) => s !== status), 'resolved'];
}

export const ticketPrioritySchema = z.enum(['low', 'medium', 'high', 'critical']);
export type TicketPriority = z.infer<typeof ticketPrioritySchema>;

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const ticketCategorySchema = z.enum([
  'account',
  'billing',
  'delivery',
  'technical',
  'question',
  'feature_request',
  'complaint',
  'other',
]);
export type TicketCategory = z.infer<typeof ticketCategorySchema>;

export const CATEGORY_LABELS: Record<TicketCategory, string> = {
  account: 'Account',
  billing: 'Billing',
  delivery: 'Delivery',
  technical: 'Technical problem',
  question: 'Question',
  feature_request: 'Feature request',
  complaint: 'Complaint',
  other: 'Other',
};

const ticketFields = z.object({
  subject: z.string().trim().min(1, 'Enter a subject').max(200),
  description: z.string().trim().min(1, 'Describe the problem').max(10_000),
  priority: ticketPrioritySchema,
  category: ticketCategorySchema.nullable(),
  subcategory: z.string().trim().max(60),
});

export const createTicketSchema = ticketFields.extend({
  customerId: z.uuid('Choose a customer'),
  /** Left out, or null for the category: the AI chooses. */
  priority: ticketPrioritySchema.optional(),
  category: ticketCategorySchema.nullable().default(null),
  subcategory: ticketFields.shape.subcategory.default(''),
});
export type CreateTicket = z.infer<typeof createTicketSchema>;

export const updateTicketSchema = ticketFields.extend({ status: ticketStatusSchema }).partial();
export type UpdateTicket = z.infer<typeof updateTicketSchema>;

/** Leaves out what should stay as it is; null removes the person or team. */
export const assignTicketSchema = z
  .object({
    teamId: z.uuid().nullable().optional(),
    assigneeId: z.uuid().nullable().optional(),
    /** Picks the person in the team with the fewest active tickets. */
    auto: z.boolean().optional(),
  })
  .refine(
    (body) => !body.auto || body.assigneeId === undefined,
    'Use auto or assigneeId, not both',
  );
export type AssignTicket = z.infer<typeof assignTicketSchema>;

export const replySchema = z.object({
  body: z.string().trim().min(1, 'Write something first').max(10_000),
  /** Required, so nobody sends a note to the customer by forgetting it. */
  isInternal: z.boolean(),
});
export type Reply = z.infer<typeof replySchema>;

export const suggestReplySchema = z.object({
  /** The draft that the agent did not like. */
  previous: z.string().max(10_000).optional(),
});
export type SuggestReply = z.infer<typeof suggestReplySchema>;

export type SuggestedSource = ChatSource & Pick<Passage, 'isPublic'>;

/** Written by the AI for the agent, who decides what to send. */
export interface ReplySuggestion {
  /** The main problem and what happened so far. */
  summary: string;
  reply: string;
  nextAction: string;
  /** Empty when no document supports the reply. */
  sources: SuggestedSource[];
}

export const TICKET_SORTS = ['updated', 'newest', 'oldest', 'priority', 'due'] as const;

export const listTicketsSchema = listSchema.extend({
  status: z.enum([...ticketStatusSchema.options, 'active']).optional(),
  priority: ticketPrioritySchema.optional(),
  category: ticketCategorySchema.optional(),
  assignee: z.union([z.enum(['me', 'none']), z.uuid()]).optional(),
  teamId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  /** late: has a deadline to meet that is over. missed: the same, or met one too late. */
  sla: z.enum(['late', 'missed']).optional(),
  sort: z.enum(TICKET_SORTS).default('updated'),
});
export type ListTickets = z.infer<typeof listTicketsSchema>;

export const listAssigneesSchema = z.object({
  search: z.string().trim().max(100).default(''),
  teamId: z.uuid().optional(),
});
export type ListAssignees = z.infer<typeof listAssigneesSchema>;

/** Someone who can take a ticket, with their current workload. */
export interface Assignee {
  id: string;
  name: string;
  activeTickets: number;
  availability: Availability;
}

interface Named {
  id: string;
  name: string;
}

export interface TicketSummary {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory | null;
  subcategory: string;
  customer: Named;
  assignee: Named | null;
  team: Named | null;
  /** The next deadline. Null when there is none, or while the clock is paused. */
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketChange {
  field:
    | 'subject'
    | 'description'
    | 'status'
    | 'priority'
    | 'category'
    | 'subcategory'
    | 'assignee'
    | 'team';
  /** Missing for the description, which is too long to repeat. */
  from?: string | null;
  to?: string | null;
}

export type TicketActivityType =
  | 'created'
  | 'updated'
  | 'auto_assigned'
  | 'classified'
  /** Close to a deadline, or past it. */
  | 'response_warning'
  | 'response_missed'
  | 'resolution_warning'
  | 'resolution_missed';

export interface TicketDeadlines {
  /** firstResponseAt says whether it is met. */
  responseDueAt: string;
  /** Null while the clock is paused. resolvedAt says whether it is met. */
  resolutionDueAt: string | null;
}

/** What the AI thinks of a ticket. People may have decided otherwise. */
export interface TicketClassification {
  category: TicketCategory | null;
  subcategory: string | null;
  priority: TicketPriority | null;
  /** The name of the team that fits best. */
  team: string | null;
  /** What the customer wants, in one sentence. */
  intent: string;
  sentiment: 'positive' | 'neutral' | 'negative';
}

export type TimelineItem = { id: string; by: string; at: string } & (
  | { kind: 'comment'; body: string; isInternal: boolean }
  | { kind: 'activity'; type: TicketActivityType; changes: TicketChange[] }
);

export interface Ticket extends Omit<TicketSummary, 'customer'> {
  description: string;
  resolvedAt: string | null;
  firstResponseAt: string | null;
  /** Null for a ticket without deadlines. */
  deadlines: TicketDeadlines | null;
  customer: Pick<Customer, 'id' | 'name' | 'email' | 'phone' | 'company'> & { isDeleted: boolean };
  /** Oldest first. */
  timeline: TimelineItem[];
  /** Set when the customer opened the ticket in the chat. Goes on if they keep chatting. */
  conversation: ChatMessage[] | null;
  conversationId: string | null;
  /** Null until the AI is done, and for good if it could not. */
  classification: TicketClassification | null;
}
