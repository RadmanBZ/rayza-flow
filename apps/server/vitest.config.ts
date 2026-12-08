import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgres://postgres:postgres@localhost:5432/flow_test',
      ALLOW_PRIVATE_NETWORK: 'true',
      APP_ORIGIN: 'http://localhost:5173',
      LEASE_MS: '1500',
      WORKER_POLL_MS: '50',
      LOG_LEVEL: 'silent',
      LLM_PROVIDER: 'fake',
    },
  },
});
