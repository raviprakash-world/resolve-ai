import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const DATABASE = 'resolveai_test';

/** Uses the development PostgreSQL and Redis, but a separate database that is rebuilt every run. */
export default async function setup() {
  const envFile = new URL('../../../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const owner = new URL(process.env.MIGRATE_DATABASE_URL);
  const client = new pg.Client({ connectionString: owner.href });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${DATABASE}`);
  await client.end();

  const inTestDatabase = (url) => Object.assign(new URL(url), { pathname: DATABASE }).href;
  process.env.MIGRATE_DATABASE_URL = inTestDatabase(owner);
  process.env.DATABASE_URL = inTestDatabase(process.env.DATABASE_URL);
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    stdio: 'pipe',
  });
}
