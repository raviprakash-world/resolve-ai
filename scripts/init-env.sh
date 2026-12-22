#!/bin/sh
# Creates .env from .env.example with random secrets. Never overwrites an existing .env.
set -eu
cd "$(dirname "$0")/.."
[ ! -e .env ] || { echo ".env already exists, leaving it alone"; exit 0; }
umask 077
cp .env.example .env.tmp
for name in POSTGRES_PASSWORD APP_DB_PASSWORD REDIS_PASSWORD INTERNAL_API_KEY JWT_SECRET; do
  value=$(openssl rand -hex 32)
  sed "s/__${name}__/$value/g" .env.tmp > .env.next && mv .env.next .env.tmp
done
mv .env.tmp .env
echo "Created .env"
