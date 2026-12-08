import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, schema } from '../src/db/client.js';
import { fireDueSchedules } from '../src/engine/scheduler.js';
import { assertSafeUrl, isPrivateAddress } from '../src/lib/ssrf.js';
import { signPayload, verifySignature } from '../src/modules/hooks.js';
import {
  call,
  e,
  n,
  publish,
  runAndWait,
  setup,
  teardown,
  waitForRun,
  type Ctx,
} from './harness.js';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await setup();
});
afterAll(async () => teardown(ctx));

const fastRetry = (maxAttempts: number) => ({
  retry: { maxAttempts, initialDelayMs: 20, maxDelayMs: 50 },
});

describe('auth, CSRF and roles', () => {
  it('rejects bad credentials without saying which part was wrong', async () => {
    const a = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-rayza-csrf': '1' },
      payload: { email: 'owner@test.dev', password: 'nope' },
    });
    const b = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-rayza-csrf': '1' },
      payload: { email: 'ghost@test.dev', password: 'nope' },
    });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().title).toBe(b.json().title);
  });

  it('requires the CSRF header and a same-origin Origin on writes', async () => {
    const noHeader = await ctx.app.inject({
      method: 'POST',
      url: '/api/workflows',
      headers: { cookie: ctx.cookies.editor! },
      payload: { name: 'x' },
    });
    expect(noHeader.statusCode).toBe(403);
    const crossOrigin = await ctx.app.inject({
      method: 'POST',
      url: '/api/workflows',
      headers: { cookie: ctx.cookies.editor!, 'x-rayza-csrf': '1', origin: 'https://evil.example' },
      payload: { name: 'x' },
    });
    expect(crossOrigin.statusCode).toBe(403);
  });

  it('enforces roles on every route', async () => {
    expect((await call(ctx, 'viewer', 'POST', '/api/workflows', { name: 'Nope' })).statusCode).toBe(
      403,
    );
    expect(
      (
        await call(ctx, 'editor', 'POST', '/api/credentials', {
          name: 'k',
          type: 'gemini',
          data: { apiKey: 'x' },
        })
      ).statusCode,
    ).toBe(403);
    expect((await call(ctx, 'viewer', 'GET', '/api/runs')).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/runs' })).statusCode).toBe(401);
  });

  it('never returns credential secrets', async () => {
    const c = await call(ctx, 'owner', 'POST', '/api/credentials', {
      name: 'CRM',
      type: 'rayza_crm',
      data: { baseUrl: `${ctx.base}/sandbox/crm`, token: 'super-secret-token' },
    });
    expect(c.statusCode).toBe(201);
    const list = await call(ctx, 'viewer', 'GET', '/api/credentials');
    expect(list.body).not.toContain('super-secret-token');
    const [row] = await db
      .select()
      .from(schema.credentials)
      .where(eq(schema.credentials.id, c.json().id));
    expect(row!.secret).not.toContain('super-secret-token');
    expect(row!.secret.startsWith('v1.')).toBe(true);
  });
});

describe('publishing', () => {
  it('blocks publishing an invalid graph and keeps versions immutable', async () => {
    const c = await call(ctx, 'editor', 'POST', '/api/workflows', {
      name: 'Invalid',
      graph: {
        nodes: [n('t', 'trigger.manual'), n('h', 'http.request', { url: '' })],
        edges: [e('t', 'h')],
      },
    });
    const id = c.json().id;
    const p = await call(ctx, 'editor', 'POST', `/api/workflows/${id}/publish`, {});
    expect(p.statusCode).toBe(422);
    expect(JSON.stringify(p.json().details)).toContain('URL is required');

    await call(ctx, 'editor', 'PUT', `/api/workflows/${id}`, {
      graph: {
        nodes: [
          n('t', 'trigger.manual'),
          n('h', 'http.request', { url: `${ctx.base}/sandbox/echo` }),
        ],
        edges: [e('t', 'h')],
      },
    });
    expect(
      (await call(ctx, 'editor', 'POST', `/api/workflows/${id}/publish`, {})).json().version,
    ).toBe(1);
    expect(
      (await call(ctx, 'editor', 'POST', `/api/workflows/${id}/publish`, {})).json().version,
    ).toBe(2);
    const versions = (await call(ctx, 'viewer', 'GET', `/api/workflows/${id}/versions`)).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
  });
});

describe('execution', () => {
  it('runs a branching flow end to end with expressions and skips the untaken branch', async () => {
    const id = await publish(ctx, 'Branchy', {
      nodes: [
        n('t', 'trigger.manual'),
        n('ai', 'ai.gemini', {
          prompt: 'Lead: {{ $trigger.message }} tier',
          mode: 'json',
          system: 'Return tier',
        }),
        n('if', 'logic.if', { left: '{{ $json.tier }}', operator: 'equals', right: 'hot' }),
        n('hot', 'data.transform', {
          fields: { label: 'HOT {{ $trigger.company | upper }}', score: '90' },
        }),
        n('cold', 'data.transform', { fields: { label: 'cold' } }),
        n('mail', 'email.send', {
          to: '{{ $trigger.email }}',
          subject: '{{ $node.hot.label }}',
          body: 'Score {{ $json.score }}',
        }),
      ],
      edges: [
        e('t', 'ai'),
        e('ai', 'if'),
        e('if', 'hot', 'true'),
        e('if', 'cold', 'false'),
        e('hot', 'mail'),
      ],
    });
    const run = await runAndWait(ctx, id, {
      message: 'Enterprise rollout next month',
      company: 'Acme',
      email: 'buyer@acme.test',
    });
    expect(run.status).toBe('succeeded');
    const by = Object.fromEntries(run.steps.map((s: { nodeId: string }) => [s.nodeId, s]));
    expect(by.if.branch).toBe('true');
    expect(by.cold.status).toBe('skipped');
    expect(by.hot.output).toEqual({ label: 'HOT ACME', score: 90 });
    expect(by.mail.output.to).toBe('buyer@acme.test');
    const [mail] = await db.select().from(schema.mailbox).where(eq(schema.mailbox.runId, run.id));
    expect(mail!.subject).toBe('HOT ACME');
  });

  it('retries transient HTTP failures with backoff, reusing one idempotency key', async () => {
    const id = await publish(ctx, 'Flaky', {
      nodes: [
        n('t', 'trigger.manual'),
        n(
          'h',
          'http.request',
          { method: 'POST', url: `${ctx.base}/sandbox/flaky?fails=2`, body: '{"a":1}' },
          fastRetry(4),
        ),
      ],
      edges: [e('t', 'h')],
    });
    const run = await runAndWait(ctx, id);
    expect(run.status).toBe('succeeded');
    const step = run.steps.find((s: { nodeId: string }) => s.nodeId === 'h');
    expect(step.attempt).toBe(3);
    expect(step.output.body.attempt).toBe(3);
  });

  it('fails fast on non-retryable errors (4xx, bad expressions)', async () => {
    const id = await publish(ctx, 'Four oh four', {
      nodes: [
        n('t', 'trigger.manual'),
        n('h', 'http.request', { url: `${ctx.base}/sandbox/status/404` }, fastRetry(5)),
      ],
      edges: [e('t', 'h')],
    });
    const run = await runAndWait(ctx, id);
    expect(run.status).toBe('failed');
    expect(run.steps.find((s: { nodeId: string }) => s.nodeId === 'h').attempt).toBe(1);
  });

  it('dead-letters exhausted runs and replays from the failed step without repeating side effects', async () => {
    const id = await publish(ctx, 'DLQ', {
      nodes: [
        n('t', 'trigger.manual'),
        n('mail', 'email.send', { to: 'ops@test.dev', subject: 'before', body: 'x' }),
        n(
          'h',
          'http.request',
          { method: 'POST', url: `${ctx.base}/sandbox/flaky?fails=3`, body: '{}' },
          fastRetry(2),
        ),
        n('after', 'data.transform', { fields: { done: 'true' } }),
      ],
      edges: [e('t', 'mail'), e('mail', 'h'), e('h', 'after')],
    });
    const failed = await runAndWait(ctx, id, { n: 1 });
    expect(failed.status).toBe('failed');
    expect(failed.error.nodeId).toBe('h');
    const dl = (await call(ctx, 'viewer', 'GET', '/api/dead-letters?status=open'))
      .json()
      .items.find((d: { runId: string }) => d.runId === failed.id);
    expect(dl.attempts).toBe(2);

    const r = await call(ctx, 'editor', 'POST', `/api/dead-letters/${dl.id}/replay`, {});
    expect(r.statusCode).toBe(202);
    const again = await call(ctx, 'editor', 'POST', `/api/dead-letters/${dl.id}/replay`, {});
    expect(again.statusCode).toBe(409);

    // New run id => new idempotency key => flaky endpoint starts counting again (fails 3, we allow 2).
    const replay = await waitForRun(ctx, r.json().runId);
    const mailStep = replay.steps.find((s: { nodeId: string }) => s.nodeId === 'mail');
    expect(mailStep.status).toBe('succeeded');
    expect(mailStep.durationMs).toBe(0); // copied checkpoint, not re-executed
    const mails = await db
      .select()
      .from(schema.mailbox)
      .where(sql`${schema.mailbox.runId} in (${failed.id}, ${replay.id})`);
    expect(mails).toHaveLength(1);
    expect(replay.replayOf).toBe(failed.id);
  });

  it('parks a durable delay in the database and resumes it', async () => {
    const id = await publish(ctx, 'Delay', {
      nodes: [
        n('t', 'trigger.manual'),
        n('d', 'flow.delay', { amount: 1, unit: 'seconds' }),
        n('x', 'data.transform', { fields: { ok: 'true' } }),
      ],
      edges: [e('t', 'd'), e('d', 'x')],
    });
    const r = await call(ctx, 'editor', 'POST', `/api/workflows/${id}/run`, { payload: {} });
    const waiting = await waitForRun(ctx, r.json().runId, 5000, ['waiting']);
    expect(waiting.steps.find((s: { nodeId: string }) => s.nodeId === 'd').status).toBe('waiting');
    const done = await waitForRun(ctx, r.json().runId);
    expect(done.status).toBe('succeeded');
    expect(
      new Date(done.finishedAt).getTime() - new Date(done.startedAt).getTime(),
    ).toBeGreaterThanOrEqual(1000);
  });

  it('recovers a run whose worker died mid-flight', async () => {
    const id = await publish(ctx, 'Crash', {
      nodes: [
        n('t', 'trigger.manual'),
        n('a', 'data.transform', { fields: { v: '1' } }),
        n('b', 'data.transform', { fields: { v: '2' } }),
      ],
      edges: [e('t', 'a'), e('a', 'b')],
    });
    const [wf] = await db.select().from(schema.workflows).where(eq(schema.workflows.id, id));
    // A run that a vanished worker claimed and checkpointed one step of.
    const [run] = await db
      .insert(schema.runs)
      .values({
        workflowId: id,
        versionId: wf!.publishedVersionId!,
        trigger: 'manual',
        payload: {},
        status: 'running',
        leaseOwner: 'dead-worker',
        leaseExpiresAt: new Date(Date.now() - 1000),
        claims: 1,
        startedAt: new Date(),
      })
      .returning();
    await db.insert(schema.steps).values([
      {
        runId: run!.id,
        nodeId: 't',
        nodeName: 't',
        nodeType: 'trigger.manual',
        status: 'succeeded',
        attempt: 1,
        output: {},
      },
      {
        runId: run!.id,
        nodeId: 'a',
        nodeName: 'a',
        nodeType: 'data.transform',
        status: 'running',
        attempt: 1,
      },
    ]);
    const done = await waitForRun(ctx, run!.id);
    expect(done.status).toBe('succeeded');
    expect(done.steps.find((s: { nodeId: string }) => s.nodeId === 'a').attempt).toBe(2);
    const events = (await call(ctx, 'viewer', 'GET', `/api/runs/${run!.id}/events`)).json();
    expect(
      events.some((x: { message: string }) => x.message.startsWith('Resuming after lease expiry')),
    ).toBe(true);
  });

  it('cancels a parked run', async () => {
    const id = await publish(ctx, 'Cancel me', {
      nodes: [n('t', 'trigger.manual'), n('d', 'flow.delay', { amount: 1, unit: 'hours' })],
      edges: [e('t', 'd')],
    });
    const r = await call(ctx, 'editor', 'POST', `/api/workflows/${id}/run`, { payload: {} });
    await waitForRun(ctx, r.json().runId, 5000, ['waiting']);
    expect(
      (await call(ctx, 'editor', 'POST', `/api/runs/${r.json().runId}/cancel`)).statusCode,
    ).toBe(200);
    expect((await waitForRun(ctx, r.json().runId)).status).toBe('cancelled');
  });
});

describe('webhooks', () => {
  it('verifies HMAC signatures and deduplicates by Idempotency-Key', async () => {
    const id = await publish(ctx, 'Hook', {
      nodes: [
        n('h', 'trigger.webhook', { requireSignature: true }),
        n('x', 'data.transform', { fields: { email: '{{ $trigger.email }}' } }),
      ],
      edges: [e('h', 'x')],
    });
    const hook = (await call(ctx, 'editor', 'GET', `/api/workflows/${id}/webhook`)).json();
    const path = new URL(hook.url).pathname;
    const body = JSON.stringify({ email: 'a@b.co' });

    const unsigned = await ctx.app.inject({
      method: 'POST',
      url: path,
      headers: { 'content-type': 'application/json' },
      payload: body,
    });
    expect(unsigned.statusCode).toBe(401);
    const forged = await ctx.app.inject({
      method: 'POST',
      url: path,
      headers: {
        'content-type': 'application/json',
        'x-rayza-signature': signPayload('whsec_wrong', body),
      },
      payload: body,
    });
    expect(forged.statusCode).toBe(401);

    const headers = {
      'content-type': 'application/json',
      'x-rayza-signature': signPayload(hook.secret, body),
      'idempotency-key': 'order-42',
    };
    const first = await ctx.app.inject({ method: 'POST', url: path, headers, payload: body });
    const second = await ctx.app.inject({ method: 'POST', url: path, headers, payload: body });
    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual({ runId: first.json().runId, deduplicated: true });
    const run = await waitForRun(ctx, first.json().runId);
    expect(run.steps.find((s: { nodeId: string }) => s.nodeId === 'x').output).toEqual({
      email: 'a@b.co',
    });
  });

  it('rejects stale signatures', () => {
    const raw = Buffer.from('{}');
    const old = signPayload('s', '{}', Math.floor(Date.now() / 1000) - 3600);
    expect(verifySignature(old, 's', raw)).toBe(false);
    expect(verifySignature(signPayload('s', '{}'), 's', raw)).toBe(true);
  });

  it('refuses webhooks for paused workflows', async () => {
    const id = await publish(ctx, 'Paused hook', { nodes: [n('h', 'trigger.webhook')], edges: [] });
    await call(ctx, 'editor', 'POST', `/api/workflows/${id}/status`, { status: 'paused' });
    const hook = (await call(ctx, 'editor', 'GET', `/api/workflows/${id}/webhook`)).json();
    const res = await ctx.app.inject({
      method: 'POST',
      url: new URL(hook.url).pathname,
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect(res.statusCode).toBe(409);
  });
});

describe('scheduler', () => {
  it('turns one due tick into exactly one run even when fired concurrently', async () => {
    const id = await publish(ctx, 'Cron', {
      nodes: [n('c', 'trigger.cron', { cron: '*/5 * * * *', timezone: 'UTC' })],
      edges: [],
    });
    await db
      .update(schema.schedules)
      .set({ nextFireAt: new Date(Date.now() - 1000) })
      .where(eq(schema.schedules.workflowId, id));
    await Promise.all([fireDueSchedules(), fireDueSchedules(), fireDueSchedules()]);
    const runs = await db
      .select()
      .from(schema.runs)
      .where(and(eq(schema.runs.workflowId, id), eq(schema.runs.trigger, 'cron')));
    expect(runs).toHaveLength(1);
    const [s] = await db.select().from(schema.schedules).where(eq(schema.schedules.workflowId, id));
    expect(s!.nextFireAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('outbound safety', () => {
  it('blocks private and metadata addresses unless explicitly allowed', async () => {
    expect(isPrivateAddress('169.254.169.254')).toBe(true);
    expect(isPrivateAddress('10.1.2.3')).toBe(true);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    await expect(assertSafeUrl('http://169.254.169.254/latest/meta-data', false)).rejects.toThrow(
      /private network/,
    );
    await expect(assertSafeUrl('file:///etc/passwd', false)).rejects.toThrow(/http and https/);
    await expect(assertSafeUrl('http://user:pw@example.com', false)).rejects.toThrow(/Credentials/);
  });

  it('keeps the audit log append-only at the database level', async () => {
    await expect(db.execute(sql`update audit_log set action = 'tampered'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from audit_log`)).rejects.toThrow();
  });
});
