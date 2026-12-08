import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { WorkflowGraph } from '@rayza-flow/core';
import { buildApp } from '../src/app.js';
import { db, schema } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { startWorker, type WorkerHandle } from '../src/engine/worker.js';
import { hashPassword } from '../src/modules/auth.js';
import { closeStream } from '../src/modules/stream.js';

export const PASSWORD = 'Test-Password-1';
export interface Ctx {
  app: FastifyInstance;
  base: string;
  worker: WorkerHandle | null;
  cookies: Record<string, string>;
}

export async function setup(opts: { worker?: boolean } = {}): Promise<Ctx> {
  await runMigrations();
  await db.execute(
    sql`truncate audit_log, mailbox, run_events, steps, dead_letters, runs, schedules, workflow_versions, workflows, credentials, sessions, workers, users restart identity cascade`,
  );
  const hash = await hashPassword(PASSWORD);
  await db.insert(schema.users).values([
    { email: 'owner@test.dev', name: 'Owner', role: 'owner', passwordHash: hash },
    { email: 'editor@test.dev', name: 'Editor', role: 'editor', passwordHash: hash },
    { email: 'viewer@test.dev', name: 'Viewer', role: 'viewer', passwordHash: hash },
  ]);
  const app = await buildApp({ logger: false, sandbox: true });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  const worker =
    opts.worker === false
      ? null
      : await startWorker({
          concurrency: 3,
          pollMs: 50,
          scheduler: false,
          log: { info: () => undefined, error: () => undefined },
        });
  const ctx: Ctx = { app, base, worker, cookies: {} };
  for (const r of ['owner', 'editor', 'viewer']) ctx.cookies[r] = await login(app, `${r}@test.dev`);
  return ctx;
}

export async function teardown(ctx: Ctx) {
  await ctx.worker?.stop();
  await closeStream();
  await ctx.app.close();
}

export async function login(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'x-rayza-csrf': '1' },
    payload: { email, password: PASSWORD },
  });
  if (res.statusCode !== 200) throw new Error(`login failed ${res.statusCode}`);
  const c = res.cookies.find((x) => x.name === 'rf_session')!;
  return `rf_session=${c.value}`;
}

export function call(
  ctx: Ctx,
  role: 'owner' | 'editor' | 'viewer',
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
) {
  return ctx.app.inject({
    method,
    url,
    payload: payload as object,
    headers: { cookie: ctx.cookies[role]!, ...(method !== 'GET' ? { 'x-rayza-csrf': '1' } : {}) },
  });
}

/** Create + publish a workflow; returns its id. */
export async function publish(ctx: Ctx, name: string, graph: WorkflowGraph): Promise<string> {
  const c = await call(ctx, 'editor', 'POST', '/api/workflows', { name, graph });
  if (c.statusCode !== 201) throw new Error(c.body);
  const id = c.json().id as string;
  const p = await call(ctx, 'editor', 'POST', `/api/workflows/${id}/publish`, {});
  if (p.statusCode !== 200) throw new Error(p.body);
  return id;
}

export async function runAndWait(
  ctx: Ctx,
  workflowId: string,
  payload: unknown = {},
  timeoutMs = 15_000,
) {
  const r = await call(ctx, 'editor', 'POST', `/api/workflows/${workflowId}/run`, { payload });
  return waitForRun(ctx, r.json().runId as string, timeoutMs);
}

export async function waitForRun(
  ctx: Ctx,
  runId: string,
  timeoutMs = 15_000,
  until = ['succeeded', 'failed', 'cancelled'],
) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const r = (await call(ctx, 'viewer', 'GET', `/api/runs/${runId}`)).json();
    if (until.includes(r.status)) return r;
    if (Date.now() > end) throw new Error(`run ${runId} stuck in ${r.status}`);
    await new Promise((res) => setTimeout(res, 50));
  }
}

const at = { x: 0, y: 0 };
export const n = (
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) => ({ id, type, name: id, position: at, params, ...extra });
export const e = (source: string, target: string, sourceHandle?: string) => ({
  id: `${source}-${target}`,
  source,
  target,
  sourceHandle: sourceHandle ?? null,
});
