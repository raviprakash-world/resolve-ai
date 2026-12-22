# Progress

Read this first when continuing the work. Decisions are in [architecture.md](architecture.md).

| Phase | Status |
|---|---|
| 1 Foundation | **Done**, 2026-12-22 |
| 2 Auth, organizations, RBAC, teams | **Done** except Super Admin, 2026-12-22 |
| 3 Customers and tickets | Next |
| 4 AI and RAG | |
| 5 Agent workspace and real time | |
| 6 SLA and analytics | |
| 7 Production readiness, CI | |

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

## Phase 3: next steps

1. Customers: profile, contact details, search.
2. Tickets: create, list with filters and search, details, status rules.
3. Assignment to an active agent or a team; comments; activity timeline.
4. Follow "Adding a tenant table" in architecture.md for each table.

## Known issues

- The API image is about 760 MB: pnpm installs the Prisma CLI as an optional peer of
  `@prisma/client`. It also brings `mysql2` and `effect`, which `pnpm audit` reports. The API does not use them. Fix
  in Phase 7.
- Emails are sent without a queue: a failed one is logged, and the person must ask again. Phase 5
  moves this to BullMQ (`shortcut:` comment in `mail.service.ts`).
- No CI yet (Phase 7 in the plan).
- Images use floating minor tags such as `redis:8-alpine`. Pin digests in Phase 7.
