# Database design

Built so far: accounts, organizations, members, invitations, teams, the audit log, customers and tickets. The rest is the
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
  Customer ||--o{ Conversation : starts
  Conversation ||--o{ Message : contains
  Conversation |o--o{ Ticket : becomes
  Customer ||--o{ Ticket : raises
  Ticket ||--o{ TicketComment : has
  Ticket ||--o{ TicketActivity : logs
  Ticket ||--o{ TicketAssignment : "assignment history"
  Ticket ||--o{ SLAEvent : triggers
  Organization ||--o{ SLAPolicy : configures
  Ticket |o--o{ Feedback : receives
  Conversation |o--o{ Feedback : receives
  Organization ||--o{ KnowledgeDocument : owns
  KnowledgeDocument ||--o{ DocumentChunk : "split into"
  DocumentChunk ||--o{ Embedding : "one per model"
  User ||--o{ Notification : receives
  User ||--o{ NotificationPreference : sets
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
- `Customer.tags` divides customers into segments.
- Refresh, invitation and verification tokens are stored as hashes.
- Members are deactivated, never deleted: tickets will point to them.
- Soft deletion: customers, tickets, documents. Chunks and embeddings are really deleted, so
  removed knowledge cannot be retrieved.

## Indexes

| Table | Index | Serves |
|---|---|---|
| Ticket | `(organization_id, status, updated_at)`, and the same start with `assignee_id` or `team_id` | Inbox lists, workload |
| Customer | `(organization_id, lower(email))` unique, only live customers | One profile per email address |
| Ticket | `(organization_id, number)` unique | Readable ticket numbers |
| Message | `(conversation_id, created_at)` | Loading a chat |
| Embedding | HNSW, cosine | Similarity search |
| SLAEvent | `(ticket_id, type, due_at)` unique | A retried job cannot alert twice |
| Notification | `(user_id, read_at, created_at)` | Notification center |

Text search uses `ILIKE` without an index: PostgreSQL does not use trigram indexes under row-level
security. Measured with 100,000 tickets in one organization: lists 40–60 ms, text search about 0.4 s
per query. Full-text search is worth adding above that size.

HNSW filters by organization *after* the vector scan, so a small tenant can get too few results.
Phase 4 must test this and use pgvector's iterative scan.
