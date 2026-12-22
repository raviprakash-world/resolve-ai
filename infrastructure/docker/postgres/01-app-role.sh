#!/bin/sh
# The API logs in as a role that owns no tables, so row-level security applies to it.
# Migrations grant it access to each table.
# Runs only when the data volume is first created.
set -eu
psql -v ON_ERROR_STOP=1 -v app_password="$APP_DB_PASSWORD" -v db="$POSTGRES_DB" \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
CREATE ROLE resolveai_app LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CONNECT ON DATABASE :"db" TO resolveai_app;
GRANT USAGE ON SCHEMA public TO resolveai_app;
SQL
