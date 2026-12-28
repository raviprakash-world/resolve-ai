#!/bin/sh
# Replaces the database with a backup: scripts/restore.sh backups/resolveai-....dump
# The app is down for some seconds. The current database is kept under another name.
set -eu
cd "$(dirname "$0")/.."
file=${1:?Which backup file?}
[ -s "$file" ] || { echo "$file is missing or empty"; exit 1; }
stamp=$(date -u +%Y%m%d%H%M%S)
sql() { docker compose exec -T postgres psql -qX -v ON_ERROR_STOP=1 -U resolveai_owner -d postgres -c "$1"; }

# The app keeps running until the backup has been read without errors.
new=resolveai_new_$stamp
sql "CREATE DATABASE $new"
trap 'sql "DROP DATABASE IF EXISTS $new"' EXIT
docker compose exec -T postgres pg_restore -U resolveai_owner -d "$new" --exit-on-error < "$file"

# Whatever happens next, the app starts again. That also applies migrations newer than the backup.
trap 'sql "DROP DATABASE IF EXISTS $new"; docker compose up -d --wait' EXIT
docker compose stop api
sql "ALTER DATABASE resolveai RENAME TO resolveai_old_$stamp;
     ALTER DATABASE $new RENAME TO resolveai"
echo "Restored. The database from before is still there as resolveai_old_$stamp"
