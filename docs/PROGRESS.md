# Progress

Read this first when continuing the work. Decisions are in [architecture.md](architecture.md).

| Phase | Status |
|---|---|
| 1 Foundation | **Done**, 2026-12-22 |
| 2 Auth, organizations, RBAC, teams | **Done** except Super Admin, 2026-12-22 |
| 3 Customers and tickets | **Done**, 2026-12-22 |
| 4 AI and RAG | **Done**, 2026-12-23 |
| 5 Agent workspace and real time | **Done**, 2026-12-28 |
| 6 SLA and analytics | **Done**, 2026-12-28 |
| 7 Production readiness | **Done**, 2026-12-28 |

## Phase 2: verified

- [x] Sign-up and password reset through an emailed link that works once
- [x] Refresh rotation; reuse ends the session; password changes end all sessions
- [x] Roles: Admin, Manager, Agent. Removing someone works at once; the last admin cannot be removed
- [x] Invitations for new and existing accounts; teams; audit log
- [x] Another organization's data cannot be reached through the API or through raw SQL
- [x] Rate limits on sign-in and email, shared by all API instances
- [x] Web app: all of the above, in light, dark and mobile, tested in a real browser

## Left out of Phase 2

- **Super Admin.** Needs a product decision: which data of other companies may they see?
- **Customer role.** Arrives with customers in Phase 3 and chat in Phase 4.
- **Audit log page.** Changes are recorded, but there is no page or endpoint to read them.

## Phase 3: verified

- [x] Customers: profile, contact details, tags, search, ticket history, soft deletion
- [x] Tickets: create, edit, delete, six statuses with rules, priority, category, subcategory
- [x] Assignment to a person or team, by hand or automatic; shows each person's workload
- [x] Nobody deactivated keeps active tickets or gets new ones
- [x] Internal notes, and replies that reach the customer by email
- [x] Timeline of every change; filters, search and sorting kept in the address
- [x] Isolation tests cover all five new tables

## Left out of Phase 3

- **Answers by email.** Customers cannot answer a reply by email; the email says so. Customer chat in
  Phase 4 is the first way back.
- **Custom categories.** The list is fixed in `packages/shared/src/tickets.ts`.

## Phase 4: verified

- [x] AI service: reads PDF, DOCX, Markdown and text files, and cuts them into chunks
      (`POST /internal/v1/documents/chunks`).
- [x] AI service: embeddings, answers with sources and ticket classification with Gemini, checked
      against the real API (`tests/test_live.py`).

- [x] Knowledge base: upload, background indexing with retries, new versions, search with sources and
      confidence, for one organization only
- [x] Customer chat on a public link: answers with sources, follow-up questions, memory, suggested
      questions, rating, and "Talk to a person", which opens a ticket with the chat attached
- [x] New tickets, also from the chat, get category, subcategory and priority from the AI, marked as
      such. It also notes what the customer wants, their mood and a suggested team.


Left out of the ticket sorting:

- **Urgency as its own value.** It is part of the priority.
- **Sorting again** after a ticket is edited, and sorting tickets from before this feature.

Left out of the customer chat:

- **Confirming the visitor's email address.** The ticket warns about it.
- **Embedding the chat in another website.** It has its own page for now.
- **Deleting old conversations.** They are kept until a retention period is decided.

Left out of the knowledge base:

- **Old files.** A new version replaces the file; there is no way back to an older one.
- **Filters by document or label** in the search, and downloading the original.
- **Scanned documents.** They need text recognition.

## Phase 5: verified

- [x] Suggested replies: a summary, a draft with its sources and the next step. The agent takes the
      draft over, asks for another one or dismisses it, then edits and sends it.

- [x] Live chat: all customer chats in one place, with a queue of those who wait for a person. An agent
      joins, the AI goes silent, and both sides see messages, typing and who is online at once.

- [x] Notifications about new tickets, assignments and status changes: in the app at once, and by email if
      the member wants. Each member chooses per kind and organization.

- [x] Availability: each member is available, away or offline. Visitors see whether someone is there, and
      automatic assignment passes over people who are away.

## Phase 6: verified

- [x] Deadlines for the first response and the solution, by priority. Admins set the targets, the working hours
      and the time zone. The time for the solution stands still while a ticket waits for the customer.
- [x] A warning after 75% of the time, and an escalation to managers and admins when a deadline is missed.
      Both are in the ticket's history, and come once.
- [x] Ticket list: late now, missed a deadline, next deadline first.
- [x] Analytics for any period up to a year: new, solved, open and pending tickets, average times, deadlines met,
      chats solved by the AI, ratings of its answers, and what each person did

## Phase 7: verified

- [x] Security audit: access rules, tenant isolation, sessions, uploads, headers, logs, dependencies, git history. Fixed: two
      packages with known vulnerabilities in the API image, and more rights than needed in the containers
- [x] Production setup with HTTPS, limits for memory and logs, and pinned images
- [x] Backup and restore, tested in CI on every push
- [x] Failed jobs can be listed and started again. Old notifications and expired sessions are deleted
- [x] Load test, a smaller first download (245 to 212 KB), a smaller API image (788 to 482 MB)
- [x] Weekly check for known vulnerabilities, weekly updates of the base images
- [x] Documentation: README, deployment, AI, API

Left out of the production setup:

- **Deploying by itself**, monitoring and alerts. Both depend on where it will run.
- **A page for the audit log.** It is written, and can be read only in the database.
- **Deleting old chats and tickets.** Each company needs its own rule.
- **An independent penetration test.** Get one before storing sensitive data.

Left out of the analytics:

- **How satisfied customers are after a ticket.** Nobody asks them yet. Only ratings of AI answers exist.
- **Whether the AI really solved a chat.** One without a ticket, a person or an open question counts as solved,
  also if the customer just gave up.
- **An overview page.** The app opens with the ticket list, and the numbers are on the Analytics page.
- **Export**, and filters by team or customer.

Left out of the deadlines:

- **Different hours per day, breaks and holidays.** One window applies to all working days.
- **Assigning a late ticket to someone else.** An escalation tells people; they decide.
- **Several escalation levels**, and targets per team or customer.
- **Deadlines for tickets from before this version.**


Left out of the availability:

- **Noticing that someone has left the computer.** With the app open they count as available.
- **Working hours and automatic return.** "Away" stays until the member changes it.

Left out of the notifications:

- **Assigning a ticket only to a team** tells nobody. Everyone has already heard of the new ticket.
- **Other organizations.** Someone who works in several sees only the notifications of the open one, and
  gets emails from all.

Left out of the live chat:

- **Several API instances.** Live updates reach only pages connected to the same one. Add the Socket.IO
  Redis adapter first (`shortcut:` comment in `live.ts`).
- **Files and pictures** in the chat, and AI drafts inside it (they work in the ticket).

Left out of the suggested replies:

- **Storing drafts.** So analytics (Phase 6) cannot count yet how often agents use them.
- **More than the last 20 messages** of a long ticket.

## Known issues

- Files are stored in PostgreSQL, at most 200 per organization. Use object storage for more.
- Account emails are sent without a queue: a failed one is logged, and the person must ask again (decision 37).
- `pg` warns that Prisma sends queries of one transaction at the same time. It works with `pg` 8; check
  Prisma's release notes before moving to `pg` 9.
- A ticket loads its whole timeline at once. Add paging if tickets grow to thousands of entries.
- Six moderate advisories remain in the test tools (Jest). None of them is in an image.
