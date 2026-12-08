import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url().default('postgres://postgres:postgres@localhost:5432/flow'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  VAULT_KEY: z.string().min(32).default('dev-only-vault-key-change-me-0123456789'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  WORKER_POLL_MS: z.coerce.number().int().min(50).default(1000),
  LEASE_MS: z.coerce.number().int().min(1000).default(30_000),
  MAX_CLAIMS: z.coerce.number().int().min(1).default(25),
  LLM_PROVIDER: z.enum(['fake', 'gemini']).default('fake'),
  GEMINI_API_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  ALLOW_PRIVATE_NETWORK: bool.default(false),
  WEB_DIST: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  COOKIE_SECURE: bool.optional(),
});

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  const c = parsed.data;
  const cookieSecure = c.COOKIE_SECURE ?? c.NODE_ENV === 'production';
  if (c.NODE_ENV === 'production') {
    if (c.VAULT_KEY.startsWith('dev-only')) throw new Error('Set VAULT_KEY in production');
    if (c.LLM_PROVIDER === 'gemini' && !c.GEMINI_API_KEY)
      throw new Error('GEMINI_API_KEY is required for LLM_PROVIDER=gemini');
  }
  return { ...c, cookieSecure };
}

export const config = loadConfig();
