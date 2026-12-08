/**
 * Demo data: users, connections pointing at the local sandbox emulators, ten
 * workflows built from the templates, and SEED_DAYS of run history.
 *
 * History is synthesised by walking each published graph with the same
 * planner the engine uses (`planNext`), so every run, skipped branch, retry
 * and dead letter is one the engine could have produced. Live runs after
 * seeding go through the real worker.
 */
import { planNext, TEMPLATES, type NodeState, type WorkflowGraph } from '@rayza-flow/core';
import { sql } from 'drizzle-orm';
import { config } from './config.js';
import { db, pool, schema } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { nextFire } from './engine/scheduler.js';
import { hashPassword } from './modules/auth.js';
import { createCredential } from './modules/credentials.js';
import { createWorkflow, publishWorkflow } from './modules/workflows.js';

const DAYS = Number(process.env.SEED_DAYS ?? 21);
const API = process.env.SEED_API_BASE ?? `http://localhost:${config.PORT}`;
const PASSWORD = 'Rayza-Demo-2026';

let seed = 20261208;
const rand = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;

const LATENCY: Record<string, [number, number]> = {
  'trigger.webhook': [1, 3],
  'trigger.cron': [1, 2],
  'trigger.manual': [1, 2],
  'http.request': [70, 650],
  'ai.gemini': [650, 2600],
  'email.send': [15, 90],
  'logic.if': [1, 4],
  'data.transform': [1, 3],
  'flow.delay': [5, 10],
  'rayza.crm': [90, 420],
  'rayza.erp': [110, 520],
};

const ERRORS: Record<string, { message: string; code: string; retryable: boolean }[]> = {
  'http.request': [
    { message: 'HTTP 503 from billing.example.com', code: 'http_503', retryable: true },
    { message: 'Request timed out', code: 'timeout', retryable: true },
    { message: 'HTTP 422 from billing.example.com', code: 'http_422', retryable: false },
  ],
  'ai.gemini': [
    { message: 'Gemini returned 429', code: 'llm_http', retryable: true },
    { message: 'Model did not return valid JSON', code: 'llm_bad_json', retryable: true },
  ],
  'email.send': [
    { message: '"n/a" is not a valid email address', code: 'bad_email', retryable: false },
  ],
  'rayza.crm': [{ message: 'HTTP 502 from crm.rayza.local', code: 'http_502', retryable: true }],
  'rayza.erp': [{ message: 'ERP login failed (503)', code: 'erp_login', retryable: true }],
};

const companies = [
  'Muscat Logistics',
  'Gulf Marine Supply',
  'Desert Foods',
  'Sohar Steel',
  'Al Noor Trading',
  'Nizwa Fleet',
  'Seeb Auto Parts',
  'Oasis Pharma',
  'Dhofar Builders',
  'Batinah Agro',
];
const people = [
  'Layla',
  'Omar',
  'Priya',
  'Hassan',
  'Aisha',
  'Yusuf',
  'Fatma',
  'Daniel',
  'Mei',
  'Salim',
];

function payloadFor(kind: string): Record<string, unknown> {
  const c = pick(companies);
  const n = pick(people);
  const email = `${n.toLowerCase()}@${c.toLowerCase().replace(/[^a-z]/g, '')}.om`;
  switch (kind) {
    case 'lead':
      return {
        name: n,
        email,
        company: c,
        message: pick([
          'Need pricing for 40 seats',
          'Enterprise rollout next month, budget: 12000',
          'Just browsing',
          'Can we book a demo?',
        ]),
        budget: pick([null, 5000, 12000, 30000]),
      };
    case 'order':
      return {
        number: `SO-2026-${between(1000, 1999)}`,
        status: pick(['Confirmed', 'Delivered', 'Invoiced']),
        total: between(120, 9000),
        customer: c,
      };
    case 'ticket':
      return {
        from: email,
        subject: pick(['Login issue', 'Invoice copy', 'Site down?', 'Thanks!']),
        body: pick([
          'Our dashboard is down since morning, urgent',
          'Could you resend invoice INV-2026-0412?',
          'Thanks for the quick fix yesterday, great work',
        ]),
      };
    case 'invoice':
      return {
        invoice: `INV-2026-${between(400, 999)}`,
        amount: between(80, 4000),
        currency: 'OMR',
        customer: c,
      };
    default:
      return {};
  }
}

interface Spec {
  name: string;
  template?: string;
  graph?: WorkflowGraph;
  tags?: string[];
  description?: string;
  perDay: number;
  failRate: number;
  retryRate: number;
  payload: string;
  status: 'active' | 'paused' | 'draft';
  patch?: (g: WorkflowGraph) => void;
}

async function main() {
  await runMigrations();
  await db.execute(
    sql`truncate audit_log, mailbox, run_events, steps, dead_letters, runs, schedules, workflow_versions, workflows, credentials, sessions, workers, users restart identity cascade`,
  );

  const hash = await hashPassword(PASSWORD);
  const [owner] = await db
    .insert(schema.users)
    .values([
      { email: 'admin@rayza.demo', name: 'Radman B.', role: 'owner', passwordHash: hash },
      { email: 'khalid@rayza.demo', name: 'Khalid Al Rawahi', role: 'editor', passwordHash: hash },
      { email: 'maryam@rayza.demo', name: 'Maryam Al Said', role: 'viewer', passwordHash: hash },
    ])
    .returning();
  const uid = owner!.id;

  const crm = await createCredential(
    {
      name: 'RAYZA CRM (sandbox)',
      type: 'rayza_crm',
      data: { baseUrl: `${API}/sandbox/crm`, token: 'sandbox-crm-token' },
    },
    uid,
  );
  const erp = await createCredential(
    {
      name: 'RAYZA ERP (sandbox)',
      type: 'rayza_erp',
      data: {
        baseUrl: `${API}/sandbox/erp`,
        email: 'flow@rayza.demo',
        password: 'service-account',
      },
    },
    uid,
  );
  const chat = await createCredential(
    { name: 'Team chat webhook', type: 'http_bearer', data: { token: 'sandbox-chat-token' } },
    uid,
  );
  await createCredential(
    {
      name: 'Billing API key',
      type: 'http_header',
      data: { name: 'X-Api-Key', value: 'sandbox-billing-key' },
    },
    uid,
  );

  const fill = (g: WorkflowGraph) => {
    for (const n of g.nodes) {
      if (n.type === 'rayza.crm') n.params.credential = crm.id;
      if (n.type === 'rayza.erp') n.params.credential = erp.id;
    }
  };

  const specs: Spec[] = [
    {
      name: 'AI lead triage to CRM',
      template: 'lead-triage',
      perDay: 34,
      failRate: 0.02,
      retryRate: 0.08,
      payload: 'lead',
      status: 'active',
    },
    {
      name: 'ERP order status to CRM',
      template: 'order-sync',
      perDay: 58,
      failRate: 0.015,
      retryRate: 0.05,
      payload: 'order',
      status: 'active',
    },
    {
      name: 'Support ticket summariser',
      template: 'ticket-summary',
      perDay: 26,
      failRate: 0.03,
      retryRate: 0.12,
      payload: 'ticket',
      status: 'active',
      patch: (g) => {
        const post = g.nodes.find((n) => n.id === 'post')!;
        post.params.url = `${API}/sandbox/flaky?fails=1`;
        post.params.credential = chat.id;
      },
    },
    {
      name: 'Low stock alert from ERP',
      template: 'low-stock',
      perDay: 1,
      failRate: 0.0,
      retryRate: 0.1,
      payload: 'cron',
      status: 'active',
    },
    {
      name: 'Polite payment reminders',
      template: 'receivables',
      perDay: 0.15,
      failRate: 0,
      retryRate: 0.1,
      payload: 'cron',
      status: 'active',
    },
    {
      name: 'Uptime monitor: customer portal',
      template: 'uptime',
      perDay: 96,
      failRate: 0.004,
      retryRate: 0.02,
      payload: 'cron',
      status: 'active',
      patch: (g) => {
        const ping = g.nodes.find((n) => n.id === 'ping')!;
        ping.params.url = `${API}/sandbox/status/200`;
        const cron = g.nodes.find((n) => n.id === 'cron')!;
        cron.params.cron = '*/15 * * * *';
        cron.name = 'Every 15 min';
      },
    },
    {
      name: 'Invoice sync to accounting',
      description:
        'Push every issued ERP invoice to the external accounting system with an idempotent POST.',
      tags: ['erp', 'finance', 'integration'],
      perDay: 22,
      failRate: 0.07,
      retryRate: 0.2,
      payload: 'invoice',
      status: 'active',
      graph: {
        nodes: [
          {
            id: 'hook',
            type: 'trigger.webhook',
            name: 'Invoice issued',
            position: { x: 0, y: 120 },
            params: { requireSignature: true },
          },
          {
            id: 'map',
            type: 'data.transform',
            name: 'Map invoice',
            position: { x: 300, y: 120 },
            params: {
              fields: {
                reference: '{{ $trigger.invoice }}',
                amount: '{{ $trigger.amount }}',
                currency: '{{ $trigger.currency | default:"OMR" }}',
                customer: '{{ $trigger.customer }}',
              },
            },
          },
          {
            id: 'push',
            type: 'http.request',
            name: 'Post to accounting',
            position: { x: 600, y: 120 },
            params: {
              method: 'POST',
              url: `${API}/sandbox/flaky?fails=5&p=0.3`,
              body: '{{ $json | json }}',
            },
            retry: { maxAttempts: 4, initialDelayMs: 2000 },
          },
          {
            id: 'notify',
            type: 'email.send',
            name: 'Notify finance',
            position: { x: 900, y: 120 },
            params: {
              to: 'finance@rayza.demo',
              subject: 'Invoice {{ $trigger.invoice }} synced',
              body: 'Amount {{ $trigger.amount }} {{ $trigger.currency }}',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'hook', target: 'map' },
          { id: 'e2', source: 'map', target: 'push' },
          { id: 'e3', source: 'push', target: 'notify' },
        ],
      },
    },
    {
      name: 'New customer onboarding',
      description: 'Welcome email, a durable 2-day wait, then a check-in from the account manager.',
      tags: ['crm', 'email'],
      perDay: 4,
      failRate: 0.01,
      retryRate: 0.03,
      payload: 'lead',
      status: 'active',
      graph: {
        nodes: [
          {
            id: 't',
            type: 'trigger.manual',
            name: 'New customer',
            position: { x: 0, y: 120 },
            params: {
              samplePayload:
                '{"name":"Layla","email":"layla@muscatlogistics.om","company":"Muscat Logistics"}',
            },
          },
          {
            id: 'welcome',
            type: 'email.send',
            name: 'Welcome email',
            position: { x: 300, y: 120 },
            params: {
              to: '{{ $trigger.email }}',
              subject: 'Welcome to RAYZA, {{ $trigger.name }}',
              body: 'Your workspace for {{ $trigger.company }} is ready.',
            },
          },
          {
            id: 'wait',
            type: 'flow.delay',
            name: 'Wait 2 days',
            position: { x: 600, y: 120 },
            params: { amount: 48, unit: 'hours' },
          },
          {
            id: 'find',
            type: 'rayza.crm',
            name: 'Find contact',
            position: { x: 900, y: 120 },
            params: { action: 'find_contact', email: '{{ $trigger.email }}' },
          },
          {
            id: 'checkin',
            type: 'email.send',
            name: 'Account manager check-in',
            position: { x: 1200, y: 120 },
            params: {
              to: '{{ $trigger.email }}',
              subject: 'How is it going?',
              body: 'Hi {{ $trigger.name }}, any questions so far?',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 't', target: 'welcome' },
          { id: 'e2', source: 'welcome', target: 'wait' },
          { id: 'e3', source: 'wait', target: 'find' },
          { id: 'e4', source: 'find', target: 'checkin' },
        ],
      },
    },
    {
      name: 'Quotation follow-up (draft)',
      template: 'lead-triage',
      perDay: 0,
      failRate: 0,
      retryRate: 0,
      payload: 'lead',
      status: 'draft',
      description: 'Work in progress: chase quotations that have not been answered in 5 days.',
    },
  ];

  const now = Date.now();
  const start = now - DAYS * 86_400_000;
  type Pending = {
    run: typeof schema.runs.$inferInsert;
    steps: (typeof schema.steps.$inferInsert)[];
    events: (typeof schema.runEvents.$inferInsert)[];
    dlq?: typeof schema.deadLetters.$inferInsert;
  };
  const all: Pending[] = [];

  for (const spec of specs) {
    const tpl = spec.template ? TEMPLATES.find((t) => t.id === spec.template)! : undefined;
    const graph: WorkflowGraph = structuredClone(spec.graph ?? tpl!.graph);
    fill(graph);
    spec.patch?.(graph);
    const wf = await createWorkflow(
      {
        name: spec.name,
        description: spec.description ?? tpl?.description,
        tags: spec.tags ?? tpl?.tags,
        graph,
      },
      uid,
    );
    await db
      .update(schema.workflows)
      .set({
        createdAt: new Date(start - 86_400_000 * 3),
        updatedAt: new Date(now - between(1, 72) * 3_600_000),
      })
      .where(sql`id = ${wf.id}`);
    if (spec.status === 'draft') continue;
    // Two published versions for history; runs before the midpoint use v1.
    const v1 = await publishWorkflow(wf.id, uid, 'Initial version');
    const v2 = await publishWorkflow(
      wf.id,
      uid,
      pick(['Tighter retry policy', 'Clearer email copy', 'Map extra fields', 'Use JSON mode']),
    );
    await db.execute(
      sql`update workflow_versions set created_at = ${new Date(start - 86_400_000).toISOString()} where id = ${v1.id}`,
    );
    await db.execute(
      sql`update workflow_versions set created_at = ${new Date(start + (now - start) / 2).toISOString()} where id = ${v2.id}`,
    );
    if (spec.status === 'paused')
      await db
        .update(schema.workflows)
        .set({ status: 'paused' })
        .where(sql`id = ${wf.id}`);

    const trigger = graph.nodes.find((n) => n.type.startsWith('trigger.'))!;
    const kind =
      trigger.type === 'trigger.cron'
        ? 'cron'
        : trigger.type === 'trigger.webhook'
          ? 'webhook'
          : 'manual';
    const total = Math.round(spec.perDay * DAYS);
    for (let i = 0; i < total; i++) {
      // Business-hours weighted timestamps (Muscat, UTC+4) with a weekly dip.
      let t: number;
      if (kind === 'cron') t = start + ((i + 0.5) / total) * (now - start - 3_600_000);
      else {
        do {
          t = start + rand() * (now - start - 60_000);
          const h = (new Date(t).getUTCHours() + 4) % 24;
          const dow = new Date(t).getUTCDay();
          const w =
            (h >= 8 && h <= 18 ? 1 : 0.25) *
            (dow === 5 ? 0.35 : 1) *
            (0.7 + 0.6 * ((t - start) / (now - start)));
          if (rand() < w) break;
        } while (t > 0);
      }
      all.push(
        simulate(
          wf.id,
          t < start + (now - start) / 2 ? v1.id : v2.id,
          graph,
          t,
          kind,
          payloadFor(spec.payload),
          spec,
        ),
      );
    }
  }

  all.sort((a, b) => (a.run.createdAt as Date).getTime() - (b.run.createdAt as Date).getTime());
  // Older dead letters were mostly handled; the recent ones are still open.
  for (const p of all) {
    if (!p.dlq) continue;
    const age = now - (p.run.createdAt as Date).getTime();
    if (age > 2 * 86_400_000) {
      p.dlq.status = rand() < 0.75 ? 'replayed' : 'discarded';
      p.dlq.resolvedAt = new Date((p.run.finishedAt as Date).getTime() + between(10, 300) * 60_000);
      p.dlq.resolvedBy = uid;
    }
  }

  for (let i = 0; i < all.length; i += 300) {
    const batch = all.slice(i, i + 300);
    const runs = await db
      .insert(schema.runs)
      .values(batch.map((b) => b.run))
      .returning({ id: schema.runs.id });
    batch.forEach((b, j) => {
      const id = runs[j]!.id;
      b.steps.forEach((s) => (s.runId = id));
      b.events.forEach((e) => (e.runId = id));
      if (b.dlq) b.dlq.runId = id;
    });
    const steps = batch.flatMap((b) => b.steps);
    for (let k = 0; k < steps.length; k += 1000)
      await db.insert(schema.steps).values(steps.slice(k, k + 1000));
    const events = batch.flatMap((b) => b.events);
    for (let k = 0; k < events.length; k += 1000)
      await db.insert(schema.runEvents).values(events.slice(k, k + 1000));
    const dlqs = batch.flatMap((b) => (b.dlq ? [b.dlq] : []));
    if (dlqs.length) await db.insert(schema.deadLetters).values(dlqs);
  }

  // Replayed dead letters point at a successful replay run.
  const replayed = await db.execute(
    sql`select d.id, d.run_id, d.workflow_id, d.resolved_at, r.version_id, r.payload from dead_letters d join runs r on r.id = d.run_id where d.status = 'replayed'`,
  );
  for (const row of replayed.rows as {
    id: string;
    run_id: string;
    workflow_id: string;
    resolved_at: Date;
    version_id: string;
    payload: unknown;
  }[]) {
    const at = new Date(row.resolved_at);
    const dur = between(200, 1800);
    const [r] = await db
      .insert(schema.runs)
      .values({
        workflowId: row.workflow_id,
        versionId: row.version_id,
        trigger: 'replay',
        payload: row.payload as object,
        replayOf: row.run_id,
        idempotencyKey: `replay:${row.id}`,
        status: 'succeeded',
        createdAt: at,
        availableAt: at,
        startedAt: at,
        finishedAt: new Date(at.getTime() + dur),
        durationMs: dur,
        claims: 1,
      })
      .returning();
    await db.insert(schema.runEvents).values([
      { runId: r!.id, level: 'info', message: 'Run queued by replay', createdAt: at },
      {
        runId: r!.id,
        level: 'info',
        message: 'Replay: reused completed steps; resuming at the failed step',
        createdAt: at,
      },
      {
        runId: r!.id,
        level: 'info',
        message: 'Run succeeded',
        createdAt: new Date(at.getTime() + dur),
      },
    ]);
    await db.execute(sql`update dead_letters set replay_run_id = ${r!.id} where id = ${row.id}`);
  }

  // Schedules resume from now.
  const sch = await db.select().from(schema.schedules);
  for (const s of sch)
    await db.execute(
      sql`update schedules set next_fire_at = ${nextFire(s.cron, s.timezone).toISOString()}, last_fired_at = ${new Date(now - 600_000).toISOString()} where workflow_id = ${s.workflowId}`,
    );

  // Outbox sample from the email steps of the last two days.
  const mails = await db.execute(sql`
    select s.run_id, s.node_id, s.output, r.created_at, r.payload from steps s join runs r on r.id = s.run_id
     where s.node_type = 'email.send' and s.status = 'succeeded' and r.created_at > now() - interval '2 days'
     order by r.created_at desc limit 60`);
  for (const m of mails.rows as {
    run_id: string;
    node_id: string;
    output: { to: string; subject?: string };
    created_at: Date;
    payload: Record<string, unknown>;
  }[]) {
    await db
      .insert(schema.mailbox)
      .values({
        idempotencyKey: `${m.run_id}:${m.node_id}`,
        runId: m.run_id,
        to: m.output.to,
        subject: m.output.subject ?? 'Notification',
        body: `Generated by RAYZA Flow for ${String(m.payload.company ?? m.payload.customer ?? 'a customer')}.`,
        transport: 'outbox',
        createdAt: new Date(m.created_at),
      })
      .onConflictDoNothing();
  }

  await db.insert(schema.auditLog).values([
    {
      actorId: uid,
      action: 'auth.login',
      target: 'admin@rayza.demo',
      createdAt: new Date(now - 3_600_000),
    },
    {
      actorId: uid,
      action: 'workflow.publish',
      target: 'Invoice sync to accounting',
      meta: { version: 2 },
      createdAt: new Date(now - 7_200_000),
    },
    {
      actorId: uid,
      action: 'dlq.replay_bulk',
      meta: { count: 6 },
      createdAt: new Date(now - 26 * 3_600_000),
    },
  ]);

  const { runs, steps, events } = (
    await db.execute(
      sql`select (select count(*) from runs)::int runs, (select count(*) from steps)::int steps, (select count(*) from run_events)::int events`,
    )
  ).rows[0] as { runs: number; steps: number; events: number };
  console.log(
    `seeded ${specs.length} workflows, ${runs} runs, ${steps} steps, ${events} events over ${DAYS} days`,
  );
  console.log(`sign in: admin@rayza.demo / ${PASSWORD}`);
  await pool.end();
}

function simulate(
  workflowId: string,
  versionId: string,
  graph: WorkflowGraph,
  t0raw: number,
  kind: string,
  trigPayload: Record<string, unknown>,
  spec: Spec,
) {
  const t0 = Math.round(t0raw);
  const created = new Date(t0);
  const payload =
    kind === 'cron' ? { scheduledFor: created.toISOString(), cron: 'schedule' } : trigPayload;
  const trigger = kind === 'cron' ? 'cron' : kind === 'webhook' ? 'webhook' : 'manual';
  const states: Record<string, NodeState> = {};
  const steps: (typeof schema.steps.$inferInsert)[] = [];
  const events: (typeof schema.runEvents.$inferInsert)[] = [
    { runId: '', level: 'info', message: `Run queued by ${trigger}`, createdAt: created },
  ];
  let t = t0 + between(4, 60);
  const failing = rand() < spec.failRate;
  const candidates = graph.nodes.filter((n) => ERRORS[n.type]);
  const failNode = failing && candidates.length ? pick(candidates).id : null;
  let failure: {
    nodeId: string;
    nodeName: string;
    message: string;
    code: string;
    attempts: number;
  } | null = null;

  for (let guard = 0; guard < 50; guard++) {
    const plan = planNext(graph, states);
    for (const id of plan.skip) {
      const n = graph.nodes.find((x) => x.id === id)!;
      states[id] = { status: 'skipped' };
      steps.push({
        runId: '',
        nodeId: id,
        nodeName: n.name,
        nodeType: n.type,
        status: 'skipped',
        attempt: 0,
        finishedAt: new Date(t),
      });
    }
    if (plan.complete || plan.ready.length === 0 || failure) break;
    for (const id of plan.ready) {
      const n = graph.nodes.find((x) => x.id === id)!;
      const [lo, hi] = LATENCY[n.type] ?? [5, 50];
      const startedAt = new Date(t);
      let attempt = 1;
      const retryable = ['http.request', 'ai.gemini', 'rayza.crm', 'rayza.erp'].includes(n.type);
      events.push({
        runId: '',
        nodeId: id,
        level: 'info',
        message: `${n.name}: started`,
        createdAt: new Date(t),
      });
      if (retryable && (rand() < spec.retryRate || id === failNode)) {
        const err = pick(ERRORS[n.type] ?? ERRORS['http.request']!).message;
        const max = id === failNode ? (n.retry?.maxAttempts ?? 3) : between(2, 3);
        for (; attempt < max; attempt++) {
          t += between(lo, hi);
          const wait = Math.min(60_000, 1000 * 2 ** (attempt - 1)) * (0.5 + rand() / 2);
          events.push({
            runId: '',
            nodeId: id,
            level: 'warn',
            message: `${n.name}: ${err}; retry ${attempt + 1}/${n.retry?.maxAttempts ?? 3} in ${(wait / 1000).toFixed(1)}s`,
            createdAt: new Date(t),
          });
          t += Math.round(wait);
          events.push({
            runId: '',
            nodeId: id,
            level: 'info',
            message: `${n.name}: attempt ${attempt + 1}`,
            createdAt: new Date(t),
          });
        }
      }
      if (n.type === 'flow.delay') {
        events.push({
          runId: '',
          nodeId: id,
          level: 'info',
          message: `${n.name}: Parking run for 48 hours`,
          createdAt: new Date(t),
        });
        t += 48 * 3_600_000;
        if (t > Date.now()) {
          // Still inside its durable wait: the real worker will resume it when due.
          steps.push({
            runId: '',
            nodeId: id,
            nodeName: n.name,
            nodeType: n.type,
            status: 'waiting',
            attempt: 1,
            output: trigPayload,
            startedAt,
            nextRetryAt: new Date(t),
          });
          return {
            run: {
              workflowId,
              versionId,
              trigger: trigger as 'manual',
              status: 'waiting' as const,
              payload,
              createdAt: created,
              availableAt: new Date(t),
              startedAt: new Date(t0 + 10),
              claims: 1,
            },
            steps,
            events,
            dlq: undefined,
          };
        }
      }
      t += between(lo, hi);
      if (id === failNode) {
        const e = pick(ERRORS[n.type]!);
        failure = {
          nodeId: id,
          nodeName: n.name,
          message: e.message,
          code: e.code,
          attempts: attempt,
        };
        states[id] = { status: 'failed' };
        steps.push({
          runId: '',
          nodeId: id,
          nodeName: n.name,
          nodeType: n.type,
          status: 'failed',
          attempt,
          error: { message: e.message, code: e.code, retryable: e.retryable },
          input: trigPayload,
          startedAt,
          finishedAt: new Date(t),
          durationMs: t - startedAt.getTime(),
        });
        events.push({
          runId: '',
          nodeId: id,
          level: 'error',
          message: `${n.name}: ${e.message} (${e.retryable ? `gave up after ${attempt} attempts` : 'not retryable'})`,
          createdAt: new Date(t),
        });
        break;
      }
      let branch: string | null = null;
      let output: unknown = { ok: true };
      if (n.type === 'logic.if') {
        branch =
          rand() < (n.name.includes('Healthy') ? 0.97 : n.name.includes('Hot') ? 0.3 : 0.6)
            ? 'true'
            : 'false';
        output = trigPayload;
      } else if (n.type === 'ai.gemini') {
        output =
          n.params.mode === 'json'
            ? {
                tier: pick(['hot', 'warm', 'cold']),
                reason: 'Model rationale',
                _usage: { inputTokens: between(80, 400), outputTokens: between(20, 120) },
              }
            : {
                text: 'Generated text',
                _usage: { inputTokens: between(80, 400), outputTokens: between(60, 300) },
              };
      } else if (n.type === 'email.send') {
        output = {
          to: String(trigPayload.email ?? n.params.to ?? 'ops@rayza.demo').replace(
            /\{\{.*\}\}/,
            'ops@rayza.demo',
          ),
          subject: String(n.params.subject ?? '').replace(
            /\{\{[^}]+\}\}/g,
            String(trigPayload.company ?? trigPayload.invoice ?? 'update'),
          ),
          transport: 'outbox',
          deduplicated: false,
        };
      } else if (n.type === 'http.request') {
        output = { status: 200, body: { ok: true } };
      } else if (n.type.startsWith('trigger.')) output = payload;
      states[id] = { status: 'succeeded', branch };
      steps.push({
        runId: '',
        nodeId: id,
        nodeName: n.name,
        nodeType: n.type,
        status: 'succeeded',
        attempt,
        branch,
        output,
        startedAt,
        finishedAt: new Date(t),
        durationMs: t - startedAt.getTime(),
      });
      events.push({
        runId: '',
        nodeId: id,
        level: 'info',
        message: `${n.name}: succeeded in ${t - startedAt.getTime()} ms${branch ? ` → ${branch}` : ''}`,
        createdAt: new Date(t),
      });
    }
    if (failure) break;
  }
  const finished = new Date(t + between(2, 15));
  const status = failure ? 'failed' : 'succeeded';
  events.push({
    runId: '',
    level: failure ? 'error' : 'info',
    message: failure
      ? `Run failed: ${failure.message}. Moved to the dead-letter queue.`
      : 'Run succeeded',
    createdAt: finished,
  });
  return {
    run: {
      workflowId,
      versionId,
      trigger: trigger as 'cron' | 'webhook' | 'manual',
      status: status as 'failed' | 'succeeded',
      payload,
      createdAt: created,
      availableAt: created,
      startedAt: new Date(t0 + between(4, 60)),
      finishedAt: finished,
      durationMs: finished.getTime() - t0,
      claims: 1,
      error: failure
        ? {
            message: failure.message,
            code: failure.code,
            nodeId: failure.nodeId,
            nodeName: failure.nodeName,
          }
        : null,
    },
    steps,
    events,
    dlq: failure
      ? {
          runId: '',
          workflowId,
          nodeId: failure.nodeId,
          nodeName: failure.nodeName,
          error: { message: failure.message, code: failure.code },
          attempts: failure.attempts,
          status: 'open' as const,
          createdAt: finished,
        }
      : undefined,
  };
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
