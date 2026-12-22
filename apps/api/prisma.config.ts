import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

const envFile = new URL('../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Migrations run as the schema owner. The API itself uses DATABASE_URL, a role that owns nothing.
  // Empty fallback: `prisma generate` runs in image builds, where no database exists.
  datasource: { url: process.env.MIGRATE_DATABASE_URL ?? '' },
});
