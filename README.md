# ResolveAI

[![CI](https://github.com/raviprakash-world/resolve-ai/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/raviprakash-world/resolve-ai/actions/workflows/ci.yml)

Multi-tenant customer support platform with an AI assistant, a knowledge base, tickets and SLA tracking.

**Status: Phase 3 of 7.** People can sign up, create organizations, invite staff, manage teams, keep
customer records, work on tickets and search their own documents. Their customers can ask an AI assistant on a public
chat link, and reach a person from there. The AI sorts new tickets by category and priority, and drafts replies for the team. People can join a chat and answer live. See [docs/PROGRESS.md](docs/PROGRESS.md).

| Part | Stack |
|---|---|
| `apps/web` | React 19, Vite, Tailwind 4, shadcn/ui, TanStack Query |
| `apps/api` | NestJS 12, Prisma 7, PostgreSQL 17 + pgvector, Redis 8 |
| `services/ai-service` | Python 3.12, FastAPI |
| `packages/shared` | Zod schemas used by both the API and the web app |
| `e2e` | Playwright browser test |

Design: [architecture](docs/architecture.md), [database](docs/database-design.md).

## Run everything in Docker

Needs Docker with Compose.

```bash
./scripts/init-env.sh
```

```bash
docker compose up --build --wait
```

Open http://localhost:8080 and create an account. The first command creates `.env` with random secrets.
Emails are not really sent: read them at http://localhost:8025. System status is at `/status`.

### Upgrading from Phase 1

`init-env.sh` never changes an existing `.env`. Add the new values once:

```bash
printf 'JWT_SECRET=%s\nCOMPOSE_PROFILES=mailpit\nWEB_URL=http://localhost:5173\nSMTP_URL=smtp://localhost:1025\n' "$(openssl rand -hex 32)" >> .env
```

### Before real use

In `.env`: set `STACK_WEB_URL` to the public https address, `STACK_SMTP_URL` and `MAIL_FROM` to your
mail provider, `TRUST_PROXY_HOPS` to the number of proxies, and remove `COMPOSE_PROFILES=mailpit`.

## Develop with hot reload

Needs Node 22.22+, pnpm 10 (`corepack enable`), [uv](https://docs.astral.sh/uv/) and Docker.
Stop the full stack first (`docker compose down`).

```bash
./scripts/init-env.sh && pnpm install
```

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --wait postgres redis mailpit
```

```bash
pnpm db:migrate
```

Start the AI service in one terminal:

```bash
cd services/ai-service && uv sync && uv run --env-file ../../.env uvicorn app.main:create_app --factory --reload
```

Start the API and web app in another:

```bash
pnpm dev
```

Web: http://localhost:5173. API docs: http://localhost:3000/api/docs (development only).

## Check

```bash
pnpm build && pnpm lint && pnpm typecheck && pnpm test
```

```bash
cd services/ai-service && uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest
```

With the development services running, test the API against real PostgreSQL and Redis. This uses its
own database, `resolveai_test`, and rebuilds it on every run:

```bash
pnpm test:integration
```

With the full Docker stack running, test it in a browser:

```bash
pnpm --filter @resolveai/e2e exec playwright install chromium && pnpm test:e2e
```

GitHub runs all of these checks on every push (`.github/workflows/ci.yml`).

## Configuration

`.env.example` lists every variable. Each service validates its own at startup and refuses to run
when one is missing; the error names the variable, never its value.

## Troubleshooting

| Problem | Fix |
|---|---|
| `run scripts/init-env.sh` from Compose | `.env` is missing; run that script |
| `JWT_SECRET ... missing` from Compose | See "Upgrading from Phase 1" |
| No email arrives | Look at http://localhost:8025. Otherwise see `docker compose logs api` |
| "Too many attempts" | Wait 15 minutes, or in development run `docker compose exec redis redis-cli flushdb` |
| `password authentication failed` | `.env` changed after the database volume was created. `docker compose down -v` resets it and **deletes all data** |
| AI service shows "Down" | See `docker compose logs ai-service api`. A 401 means the internal keys differ |
| Port 8080 is taken | Set `WEB_PORT` in `.env` |
