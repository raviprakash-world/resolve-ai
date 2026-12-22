import { loadEnv } from '../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgresql://app:secret@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  AI_SERVICE_URL: 'http://localhost:8000',
  INTERNAL_API_KEY: 'k'.repeat(32),
  JWT_SECRET: 'j'.repeat(32),
  WEB_URL: 'http://localhost:5173',
  SMTP_URL: 'smtp://localhost:1025',
};

describe('loadEnv', () => {
  it('applies defaults and splits CORS origins', () => {
    const env = loadEnv({ ...valid, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(env.PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(loadEnv(valid).CORS_ORIGINS).toEqual([]);
  });

  it('names the bad variables without printing their values', () => {
    const load = () =>
      loadEnv({ ...valid, DATABASE_URL: undefined, INTERNAL_API_KEY: 'too-short' });
    expect(load).toThrow(/DATABASE_URL.*INTERNAL_API_KEY/);
    expect(load).not.toThrow(/too-short/);
  });
});
