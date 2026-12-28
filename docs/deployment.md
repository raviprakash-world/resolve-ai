# Deployment

For one Linux server with Docker. Caddy gets the HTTPS certificate by itself, and only ports 80 and 443 are open.

You need: a server with at least 4 GB of memory, Docker with Compose 2.24 or newer, a domain that points to
the server, an account at a mail provider (SMTP), and a Gemini API key for the AI features.

## Install

```bash
git clone https://github.com/raviprakash-world/resolve-ai.git && cd resolve-ai && ./scripts/init-env.sh
```

Then edit `.env`:

| Variable | Value |
|---|---|
| `COMPOSE_FILE` | `docker-compose.yml:docker-compose.prod.yml` turns the production settings on |
| `DOMAIN` | The address without `https://`, such as `support.example.com` |
| `STACK_SMTP_URL` | Your mail provider, such as `smtps://user:password@smtp.example.com` |
| `MAIL_FROM` | The sender, such as `ResolveAI <support@example.com>` |
| `GEMINI_API_KEY` | From Google AI Studio. Use a paid plan: check there how free plans may use your customers' texts |

```bash
docker compose up -d --build --wait
```

Compose refuses to start when a required value is missing. Open the domain, and create your account.
Then watch `https://<domain>/api/health/ready` with an uptime service: it answers 503 when the database or Redis is
down, and `"degraded"` when only the AI is.

## Update

Make a backup first (below). Migrations run by themselves before the new version starts.

```bash
git pull && docker compose up -d --build --wait
```

The app is away for some seconds. To go back, check out the version from before. If that version does not work with
the newer database, restore the backup as well.

## Backups

```bash
./scripts/backup.sh
```

Writes everything, uploaded files included, to `backups/`, and deletes backups older than 14 days (`BACKUP_DAYS`). Run it
every night with `crontab -e`:

```
15 2 * * * /path/to/resolve-ai/scripts/backup.sh
```

**Copy `backups/` and `.env` to another machine.** A backup on the same disk does not survive the disk. Both hold
secrets or customer data, so encrypt them there.

Restore one. It is read into a new database first, so a broken file changes nothing:

```bash
./scripts/restore.sh backups/resolveai-20261228T021500Z.dump
```

The database from before stays as `resolveai_old_<time>`. Drop it when you are sure. CI restores a backup on every push,
and runs the browser tests on the result.

Redis is not in the backup: it holds only waiting jobs and rate limits.

## Failed jobs

Reading documents, sorting tickets and sending notification emails happen in the background, with five tries each. What still
failed is kept, up to 1,000 jobs per queue:

```bash
docker compose exec api node dist/failed-jobs.js
```

After fixing the cause, start all of them again. Repeating a job is harmless:

```bash
docker compose exec api node dist/failed-jobs.js retry
```

## Logs

```bash
docker compose logs -f --tail 100 api
```

One JSON object per line. Every response has an `x-request-id`; error messages in the app belong to the log lines with
the same ID, in the API and in the AI service. Logs hold no message texts, passwords, tokens or query strings. Each
service keeps at most 50 MB.

## Changing secrets

- `JWT_SECRET`, `INTERNAL_API_KEY`, `REDIS_PASSWORD`, `GEMINI_API_KEY`: change `.env`, then `docker compose up -d --wait`. People
  stay signed in.
- `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`: PostgreSQL stores them too. First run `ALTER ROLE resolveai_owner PASSWORD '...'` (or
  `resolveai_app`) in `docker compose exec postgres psql -U resolveai_owner resolveai`, then change `.env`.

## Limits of this setup

- **One server.** Live updates reach only pages connected to the same API process. Before running several, add the
  Socket.IO Redis adapter.
- **Speed**, measured on 4 cores with 20,000 tickets and 20 clients that never pause: 100 to 300 requests per second,
  95% of them within 0.35 s, no errors.
- **Nothing deploys by itself.** CI checks every push; a person updates the server.
