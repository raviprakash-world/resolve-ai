# Deployment

For one Linux server with Docker. Caddy gets the HTTPS certificate by itself, and only ports 80 and 443 are open.

## Before you start

1. **Server:** Ubuntu 24.04, 2 CPUs or more, 4 GB of memory and 40 GB of disk. In the provider's firewall, open ports 22, 80
   and 443.
2. **Domain:** an A record that points to the server's IP address. Do this first: without it there is no certificate.
3. **Mail:** an account at a mail provider that offers SMTP. Add the SPF and DKIM records that it shows you, or
   mail lands in spam.
4. **Gemini:** an API key for the AI features. Everything else works without it.

## Install

Docker, once. Then sign out of the server and in again, so that the new group counts:

```bash
sudo apt-get update && sudo apt-get install -y git docker.io docker-compose-v2 docker-buildx && sudo usermod -aG docker "$USER"
```

The app:

```bash
git clone https://github.com/raviprakash-world/resolve-ai.git && cd resolve-ai && ./scripts/init-env.sh
```

Then edit `.env`:

| Variable | Value |
|---|---|
| `COMPOSE_FILE` | `docker-compose.yml:docker-compose.prod.yml` turns the production settings on |
| `DOMAIN` | The address without `https://`, such as `support.example.com` |
| `STACK_SMTP_URL` | Your mail provider, such as `smtp://user:password@smtp.example.com:587?requireTLS=true`. Keep `requireTLS`: without it, the password can travel unencrypted. For port 465, use `smtps://user:password@smtp.example.com` |
| `MAIL_FROM` | The sender, such as `ResolveAI <support@example.com>` |
| `GEMINI_API_KEY` | From Google AI Studio. Use a paid plan: check there how free plans may use your customers' texts |

Characters such as `/`, `+` and `@` in the mail password must be escaped, or the API does not start. Passwords from
Amazon SES often have them. This asks for the password and prints the form for `STACK_SMTP_URL`:

```bash
python3 -c 'import urllib.parse; print(urllib.parse.quote(input("Mail password: "), safe=""))'
```

Then start:

```bash
docker compose up -d --build --wait
```

The first start takes some minutes. Compose refuses to start when a required value is missing.

## Check it

Mail, with your own address at the end:

```bash
docker compose exec api node --input-type=module -e "import { createTransport } from 'nodemailer'; const { SMTP_URL, MAIL_FROM } = process.env; await createTransport(SMTP_URL).sendMail({ from: MAIL_FROM, to: process.argv[1], subject: 'ResolveAI test', text: 'Mail works.' }); console.log('Accepted by the mail server')" you@example.com
```

Then open the domain, create your account and your organization, upload a document, turn the chat on and ask it
something. Watch `https://<domain>/api/health/ready` with an uptime service: it answers 503 when the database or Redis
is down, and `"degraded"` when only the AI is.

| Problem | Look at |
|---|---|
| The browser shows a certificate error | `docker compose logs caddy`. Usually the domain does not point here yet, or port 80 is closed |
| The mail test waits and then times out | Many providers block port 465 or 587 for new servers. Ask them, or try the other port (see `STACK_SMTP_URL` above) |
| A service does not become healthy | `docker compose ps -a`, then `docker compose logs <service>` |

## Close sign-up

At first anyone who finds the site can create an organization, and its AI use is on your Gemini bill: up to 1,000 chat
questions a day each. So create your account and your organization right away. Then set this in `.env`:

```
SIGN_UP=closed
```

```bash
docker compose up -d --wait
```

From now on people join only through your invitations. Organizations that others created before stay, so look for
unknown ones:

```bash
docker compose exec postgres psql -U resolveai_owner resolveai -c 'SELECT name, created_at FROM organizations ORDER BY created_at'
```

Set it back to `open` to let customers sign up themselves, or to create another organization. Then set a budget
limit in Google Cloud.

## Update

Make a backup first (below). Migrations run by themselves before the new version starts.

```bash
git pull && docker compose up -d --build --wait
```

Old images and build files stay on the disk. Remove those of the last versions now and then:

```bash
docker image prune -f && docker builder prune -f --filter until=168h
```

The app is away for some seconds during an update. To go back, check out the version from before. If that version does not work with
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
