# Architecture

## System

```mermaid
flowchart LR
  B[Browser] --> C[Caddy: HTTPS, only in production]
  C --> N[nginx: web app]
  N -- "/api, with WebSocket" --> A[NestJS API]
  A --> P[(PostgreSQL + pgvector)]
  A --> R[(Redis)]
  A -- internal key --> F[FastAPI AI service]
  F --> G[Gemini]
```

Only Caddy is published in production, and only nginx elsewhere. PostgreSQL and Redis sit on a network with no internet access.

## Communication

| From → to | Protocol | Rule |
|---|---|---|
| Browser → API | REST under `/api/v1`, same origin | Zod schemas in `packages/shared` define shared bodies |
| API → AI service | HTTP under `/internal/v1`, `x-internal-key` | Every AI route is mounted under the key-checked router |
| API → its BullMQ worker | Jobs in Redis | Jobs carry IDs, not data, so a retry reads fresh state |
| Any → PostgreSQL | API uses `resolveai_app`; migrations use `resolveai_owner` | Prisma is the only migration tool |

Responses are `{ "data": ... }` or `{ "error": { code, message, details?, requestId } }`.

## Decisions

1. **Tenant isolation has two layers.** Services filter by organization, and PostgreSQL row-level
   security (RLS) blocks what a missed filter would leak. RLS does not apply to table owners, so the
   API logs in as a role that owns nothing. Cost: each request's queries run in a transaction that
   sets the organization ID. Use `PrismaService.scoped()`;
   outside of it, tenant tables return no rows. `users` has no organization and no policy, so read
   users only through a membership.
2. **Modular monolith plus one AI service.** The BullMQ worker runs inside the API process:
   its jobs mostly wait for the network. Move it to a second process when jobs need real computing.
3. **Only Node consumes queues.** Python stays a plain HTTP service; retries live in one place.
4. **The AI service may be down.** Readiness reports `degraded` with HTTP 200. Only a failed
   database or Redis returns 503.
5. **Vectors have 768 dimensions**, from Gemini embeddings. Changing this means re-embedding every
   document. Sentence Transformers would add PyTorch to the image.
6. **The model has no tools with side effects.** Prompt injection cannot be fully prevented, so its
   possible damage is limited: output is schema-validated and a person sends sensitive replies.
7. **Health checks are public and give no reasons.** Reasons go to the logs.

8. **Every route declares who may call it** with `@Access('public' | 'user' | permission)`.
   `AccessGuard` refuses routes without it. The role is read from the database on each request, so
   removing a member works at once. The organization comes from the `X-Organization-Id` header.
9. **Sessions.** The access token lives 15 minutes, in memory. The refresh token is in an HttpOnly,
   SameSite=Strict cookie, works once, and is stored hashed. Using an old one ends the session. After
   a sign-out or password change, an access token already issued still works for up to 15 minutes.
10. **One emailed link confirms the address and sets the password.** Registration never accepts a
    password, so nobody can prepare an account on someone else's address.
11. **Tokens in links are in the `#fragment`,** which browsers do not send, so they stay out of logs.
12. **Database grants are per table.** The API's role gets nothing by default; each migration grants
    what its tables need. An isolation test fails if a table with `organization_id` has no RLS.

13. **Ticket rules live in the shared package** (`nextStatuses`), so the web app offers only what the API
    accepts. Resolved can be reopened; closed is final.
14. **Automatic assignment gives a ticket to the least busy active member of its team;** equals take
    turns. It locks the team row, so tickets that arrive together go to different people.
15. **Lock order is member, team, ticket.** Keep to it in new code, or transactions can deadlock.
16. **A reply is emailed first and stored second.** If the mail server refuses it, the agent sees an
    error and nothing is stored. If the database fails in between, the customer has a reply that the
    ticket does not show; that is rarer and less harmful than a stored reply that never left.
17. **Ticket history stores names, not IDs,** so it still reads correctly after a team is deleted.

18. **Uploaded files are parsed in a separate process** with a memory limit (1 GB), a time limit (60
    seconds) and no secrets. A crafted file can stop only its own process.

19. **Gemini is behind one file,** `services/ai-service/app/assistant/gemini.py`. It uses the REST API
    directly: two calls do not justify the SDK. Overload and timeouts are tried three times; without a
    key, AI requests get a clear 501 and the rest of the product works.
20. **The model's reply is checked, not trusted.** An answer without a real source counts as not
    answered, and a category, priority or team that was not offered is dropped.

21. **Document jobs can run twice or late without harm.** A job replaces all chunks in one transaction,
    and only for the version it was made for. Until then the old version answers. Passing failures
    are tried five times; the reason of a final failure is shown in the app.
22. **Vector search has no index.** It compares a question with every chunk of the organization, so it
    never misses one: 0.12 s for 20,000 chunks, about 4,000 pages. An HNSW index filters by
    organization only after the scan, and can return too little for small organizations.
23. **Relevance limits were measured** with 32 questions on one text: 0.60 kept all 16 right passages
    and 5 of 16 wrong ones; from 0.70 (strong match) none was wrong. The answer model must still
    decide whether a passage answers the question. Measure again for another embedding model.

24. **The customer chat is public, so everything in it is off or closed by default.** An admin turns it
    on, and each document must be shared with it. A visitor has a random token for one conversation;
    only its hash is stored. Limits count per IP address, and 1,000 questions a day per organization
    cap the cost. Visitors never learn why the AI failed, or whether an email address is known.
25. **The AI remembers through a summary.** Each answer also returns a new summary of the conversation.
    The next question sends it with the last six messages, so the cost does not grow with the chat.
    A follow-up is searched twice: alone, and together with the question before it.
26. **A question is stored together with its answer.** If the AI fails, nothing is stored, and the
    visitor can send it again. Asking a person works without the AI.
27. **Tickets from the chat have no creator** (`created_by_id` is null), which stands for the customer.
    The ticket shows the live conversation, not a copy.

28. **The AI fills in category, subcategory and priority of a new ticket, but only what nobody chose.**
    A background job does it, so creating a ticket never waits for the AI. The job locks the ticket
    and checks its history first, so a person's change always wins. It works once per ticket. The
    team is only suggested: assigning a ticket stays with people.
29. **Background queues share `JobQueue`** (`apps/api/src/common/job-queue.ts`): retries, clean shutdown and
    failure handling. Extend it for a new kind of job.

30. **Suggested replies are only drafts.** Nothing is stored, and nothing is sent without the agent's own
    click on "Send reply". Agents get drafts from all documents, so the page marks sources that are not
    shared with customers. Internal notes never go to the AI.
31. **The AI never gets the customer's name for a draft.** With a German name it answered English
    customers in German. It writes `{name}`, and the AI service fills it in.

32. **In a live chat either the AI or one person answers, never both.** `conversations.agent_id` says who. The
    chat is locked while a message is stored, so an answer that the AI finishes after a person has joined
    is dropped. Anyone in the team can hand a forgotten chat back to the AI, and then join it.
33. **Live connections carry no content.** Socket.IO only says that a chat has changed, and the page loads it
    through the API, which checks every request. Without WebSockets the pages ask every few seconds.
    Connections use the access token or the conversation token, and end when the access token does.
34. **`waiting_since` is the queue.** The AI sets it when it has no answer or a person is asked for, and the
    person's message clears it. Chats without a message for 24 hours leave the queue; their ticket stays.

35. **Notifications are saved with the change they are about**, in one transaction, so none is lost or invented.
    After the commit, the live connection signals the person and BullMQ sends the email, with retries for
    about 15 minutes.
36. **An email is claimed before it is sent** (`notifications.emailed_at`). A job that runs twice sends once.
    The price: if the process dies in between, that email is lost, but the notification is still in the app.
    Emails hold the ticket's subject and a link, never what the customer wrote.
37. **Account emails stay out of the queue.** Jobs are stored in Redis, which would then hold working links for
    signing in; the database keeps only their hashes. A failed one is logged, and the person asks again.

38. **Available means: the app is open, and the member has not chosen "Away".** Only the choice is stored; who is
    connected is read from the live connections. Visitors learn only yes or no. Automatic assignment puts
    members who are away last, but ignores who is connected: a ticket can wait until the morning.

39. **Deadlines are stored with the ticket, not computed when read** (`modules/sla/clock.ts`). So lists can filter
    and sort by them, and a changed policy leaves open tickets as they are. They move only with the priority,
    the status and the first response. The clock of the solution stands still at "Pending customer"; the one
    of the first response never does, or a status change could hide a missing answer. Late stays late.
40. **One job a minute looks for what is due**, instead of one delayed job per deadline. A delayed job that
    Redis loses would skip a deadline without a trace. The job finds tickets through `due_sla_checks`, the only
    function that sees all organizations. It returns IDs; the rest happens inside one organization.
41. **Each alert comes once per ticket.** The alerts are entries in the ticket's history with a unique index,
    written in one transaction with the notifications. The price: a ticket that is late, solved, opened
    again and late again is not escalated a second time. There is no table for SLA events.

42. **Analytics are counted live** from tickets and chats, so they always agree with the lists. No table of
    prepared numbers, and no job that can fall behind. Measured speed is in [database-design.md](database-design.md).
43. **Days begin in the time zone of the viewer, and the API computes the borders**, not PostgreSQL: its image
    does not know old names such as Asia/Calcutta, which browsers still send.
44. **A deadline counts when it is met, or when it passes.** Counting only solved tickets would hide the worst
    ones: those that nobody has solved.
45. **Everyone in the team sees the totals; only admins and managers see the numbers of each person**
    (`analytics:agents`).

46. **Production is one server with Docker Compose.** `docker-compose.prod.yml` adds HTTPS and real mail; everything
    else is the same file that CI tests. A cluster would cost more to run than this load needs.
47. **Our containers cannot write to their disks and have no Linux capabilities.** PostgreSQL, Redis and Caddy keep what
    their images need.
48. **Images are pinned by digest,** so a build today and one in a month are the same. Fixes of the base images arrive as
    weekly pull requests from Dependabot: merge them, or they never arrive.
49. **Failed jobs are handled on the server's command line,** not in the app. They belong to all organizations, and no role
    in the app may see across them.
50. **Notifications are deleted after 90 days.** The database function has the age inside, so the API's role cannot delete
    newer ones with it. Tickets, chats and the audit log are kept: how long is for each company to decide.
51. **`SIGN_UP=closed` blocks new organizations as well as new accounts.** Otherwise a removed member could open
    an own organization and use the AI on the operator's bill. Invitations always work.

## Adding a tenant table

1. Add `organization_id`, and foreign keys that include it.
2. In the migration: `GRANT`, `ENABLE ROW LEVEL SECURITY` and a `tenant` policy.
3. Add the table to `TENANT_TABLES` in `apps/api/test/integration/isolation.spec.ts`.

## Version pins

| Package | Pin | Why |
|---|---|---|
| TypeScript | 6.0 | `ts-jest` and `typescript-eslint` do not support 7 yet |
| Playwright | 1.63.0 | Matches the browser in the build environment |
| Prisma | 7.10 | `latest` on npm is an 8.0 release candidate |

NestJS 12 is ESM-only, so Jest runs with `--experimental-vm-modules`.

## Open questions

| Question | Default |
|---|---|
| Where do customers chat: hosted page or embeddable widget? | Hosted page per organization; widget later |
| Where are uploaded files stored? | In PostgreSQL, so they are in every backup; object storage for more than 200 per organization |
| Which email provider? | SMTP settings; a local mail catcher in development |
| May customer text be sent to Gemini? | Yes, on a paid tier. Check the provider's data-use terms before launch |
