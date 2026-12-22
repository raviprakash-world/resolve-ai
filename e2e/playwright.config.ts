import { defineConfig } from '@playwright/test';

/** Runs against the full Docker stack, which must be up (see README). */
export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_WEB_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
  },
});
