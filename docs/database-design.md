# Database design

Built so far: accounts, organizations, members, invitations, teams, the audit log, customers, tickets,
knowledge documents, the customer chat, notifications and deadlines. The rest is the
plan; tables arrive with the phase that uses them. `apps/api/prisma/schema.prisma` is the truth.

```mermaid
erDiagram
  Organization ||--o{ OrganizationMember : has
  User ||--o{ OrganizationMember : joins
  Role ||--o{ OrganizationMember : grants
  Role }o--o{ Permission : contains
  Organization ||--o{ Invitation : sends
  User ||--o{ RefreshToken : holds
  User ||--o| PasswordToken : receives
  Organization ||--o{ Team : has
  Team ||--o{ TeamMember : has
  OrganizationMember ||--o{ TeamMember : is
  Organization ||--o{ Customer : serves
  User |o--o{ Customer : "may log in as"
  Conversation ||--o{ ChatMessage : contains
  Conversation |o--o| Ticket : becomes
  Customer ||--o{ Ticket : raises
  Ticket ||--o{ TicketComment : has
  Ticket ||--o{ TicketActivity : logs
  Ticket ||--o{ TicketAssignment : "assignment history"
  Ticket |o--o{ Feedback : receives
  Organization ||--o{ KnowledgeDocument : owns
  KnowledgeDocument ||--o{ DocumentChunk : "split into"
  OrganizationMember ||--o{ Notification : receives
  Ticket ||--o{ Notification : "is about"
  Organization ||--o{ AuditLog : records
```

## Rules

- UUID primary keys, `created_at` and `updated_at` everywhere.
- Every tenant table has its own `organization_id`, even where a parent has one. RLS policies and
  indexes need it. Composite foreign keys `(organization_id, parent_id)` stop rows from pointing
  into another organization.
- `User` is global and can join several organizations. The role is on `OrganizationMember`. The
  `customer` role and Super Admin are not built yet (see PROGRESS).
- `Ticket.assignee_id` is the current agent; `TicketAssignment` is the history, and automatic
  assignment uses it to take turns.
- Ticket numbers count from 1 per organization, from `organizations.last_ticket_number`.
- Comments, activities and assignments are append-only: the API's database role cannot change them.
- `ChatMessage` is append-only: the API may only change its rating. `Conversation.summary` is the AI's memory.
- `Ticket.classification` keeps what the AI found, also where a person decided otherwise.
- `Conversation.agentId` is who answers; null means the AI. `ChatMessage.authorId` is set only for agents.
- `Notification` belongs to one member; the API may change only `read_at` and `emailed_at`. What a member wants
  to hear is in `OrganizationMember.notificationSettings`; missing kinds follow the defaults in the code.
- `Organization.slaPolicy` holds the targets and working hours; null means the defaults in the code. A ticket's
  deadlines and its clock are columns of `Ticket`, written only by `modules/sla/clock.ts`.
- `Conversation.ticketId` is unique, so a chat becomes one ticket at most.
- A document has one current version. Its file is in `KnowledgeDocument.content`; older files are not kept.
- `DocumentChunk` holds its own embedding: one model is in use at a time.
- `Customer.tags` divides customers into segments.
- Refresh, invitation and verification tokens are stored as hashes.
- Members are deactivated, never deleted: tickets will point to them.
- Soft deletion: customers and tickets. Documents and their chunks are really deleted, so
  removed knowledge cannot be retrieved.

## Indexes

| Table | Index | Serves |
|---|---|---|
| Ticket | `(organization_id, status, updated_at)`, and the same start with `assignee_id` or `team_id` | Inbox lists, workload |
| Customer | `(organization_id, lower(email))` unique, only live customers | One profile per email address |
| Ticket | `(organization_id, number)` unique | Readable ticket numbers |
| ChatMessage | `(organization_id, conversation_id, created_at)` | Loading a chat |
| Conversation | `(organization_id, last_message_at)`, `(organization_id, agent_id)` | Chat lists |
| TicketActivity | `(ticket_id, type)` unique, only SLA alerts | A job that runs twice cannot alert twice |
| Ticket | `(organization_id, due_at)`; `(sla_check_at)` where set | Lists by deadline; the job that looks for due ones |
| Notification | `(organization_id, member_id, created_at)` | A member's notifications |

Text search uses `ILIKE` without an index: PostgreSQL does not use trigram indexes under row-level
security. Measured with 100,000 tickets in one organization: lists 40–60 ms, text search about 0.4 s
per query. Full-text search is worth adding above that size.

Vectors have no index on purpose, see decision 22 in [architecture.md](architecture.md).

Analytics, measured with 100,000 tickets and 40,000 chats in one organization, over a year: 0.1 to 0.3 s for each
query. They read all tickets of the organization, so the time grows with that number. Prepared numbers per day
would be the next step, at about a million tickets.
