#!/bin/sh
# Writes the whole database to backups/. It holds customer data: copy it to a safe place elsewhere.
# Backups older than BACKUP_DAYS (14) are deleted, but only after a new one has succeeded.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
file="backups/resolveai-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.tmp"' EXIT
docker compose exec -T postgres pg_dump -U resolveai_owner -Fc resolveai > "$file.tmp"
mv "$file.tmp" "$file"
find backups -name 'resolveai-*.dump' -mtime "+${BACKUP_DAYS:-14}" -delete
echo "$file"
