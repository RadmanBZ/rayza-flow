import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { WorkflowGraph } from '@rayza-flow/core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const now = (name: string) => ts(name).notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['owner', 'editor', 'viewer'] })
    .notNull()
    .default('editor'),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: ts('locked_until'),
  lastLoginAt: ts('last_login_at'),
  createdAt: now('created_at'),
});

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the opaque cookie token; the token itself is never stored. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: now('created_at'),
    expiresAt: ts('expires_at').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const workflows = pgTable(
  'workflows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: text('status', { enum: ['draft', 'active', 'paused'] })
      .notNull()
      .default('draft'),
    draftGraph: jsonb('draft_graph').$type<WorkflowGraph>().notNull(),
    publishedVersionId: uuid('published_version_id'),
    webhookPath: text('webhook_path').notNull().unique(),
    /** HMAC secret, encrypted with the vault key. */
    webhookSecret: text('webhook_secret').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: now('created_at'),
    updatedAt: now('updated_at'),
  },
  (t) => [index('workflows_status_idx').on(t.status)],
);

export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    graph: jsonb('graph').$type<WorkflowGraph>().notNull(),
    note: text('note').notNull().default(''),
    /** Snapshot of the draft taken for a test run; not a published version. */
    isTest: boolean('is_test').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: now('created_at'),
  },
  (t) => [
    uniqueIndex('workflow_versions_uq')
      .on(t.workflowId, t.version)
      .where(sql`not is_test`),
  ],
);

export const schedules = pgTable('schedules', {
  workflowId: uuid('workflow_id')
    .primaryKey()
    .references(() => workflows.id, { onDelete: 'cascade' }),
  cron: text('cron').notNull(),
  timezone: text('timezone').notNull().default('UTC'),
  nextFireAt: ts('next_fire_at').notNull(),
  lastFiredAt: ts('last_fired_at'),
  enabled: boolean('enabled').notNull().default(true),
});

export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id')
      .notNull()
      .references(() => workflowVersions.id),
    status: text('status', {
      enum: ['queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled'],
    })
      .notNull()
      .default('queued'),
    trigger: text('trigger', { enum: ['manual', 'webhook', 'cron', 'replay'] }).notNull(),
    payload: jsonb('payload').notNull().default({}),
    /** Webhook Idempotency-Key, cron tick or replay key. Unique per workflow. */
    idempotencyKey: text('idempotency_key'),
    replayOf: uuid('replay_of'),
    availableAt: now('available_at'),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: ts('lease_expires_at'),
    /** How many times a worker has claimed this run; guards against poison runs. */
    claims: integer('claims').notNull().default(0),
    cancelRequested: boolean('cancel_requested').notNull().default(false),
    error: jsonb('error').$type<{
      message: string;
      nodeId?: string;
      nodeName?: string;
      code?: string;
    } | null>(),
    createdAt: now('created_at'),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    durationMs: integer('duration_ms'),
  },
  (t) => [
    uniqueIndex('runs_idempotency_uq').on(t.workflowId, t.idempotencyKey),
    index('runs_ready_idx')
      .on(t.availableAt)
      .where(sql`status in ('queued','waiting')`),
    index('runs_lease_idx')
      .on(t.leaseExpiresAt)
      .where(sql`status = 'running'`),
    index('runs_workflow_created_idx').on(t.workflowId, t.createdAt),
    index('runs_created_idx').on(t.createdAt),
    index('runs_status_created_idx').on(t.status, t.createdAt),
  ],
);

export const steps = pgTable(
  'steps',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    nodeName: text('node_name').notNull(),
    nodeType: text('node_type').notNull(),
    status: text('status', {
      enum: ['pending', 'running', 'retrying', 'waiting', 'succeeded', 'failed', 'skipped'],
    }).notNull(),
    attempt: integer('attempt').notNull().default(0),
    branch: text('branch'),
    input: jsonb('input'),
    output: jsonb('output'),
    error: jsonb('error').$type<{ message: string; code?: string; retryable?: boolean } | null>(),
    nextRetryAt: ts('next_retry_at'),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    durationMs: integer('duration_ms'),
  },
  (t) => [uniqueIndex('steps_run_node_uq').on(t.runId, t.nodeId)],
);

export const runEvents = pgTable(
  'run_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    nodeId: text('node_id'),
    level: text('level', { enum: ['debug', 'info', 'warn', 'error'] }).notNull(),
    message: text('message').notNull(),
    data: jsonb('data'),
    createdAt: now('created_at'),
  },
  (t) => [index('run_events_run_idx').on(t.runId, t.id)],
);

export const deadLetters = pgTable(
  'dead_letters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .unique()
      .references(() => runs.id, { onDelete: 'cascade' }),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    nodeId: text('node_id'),
    nodeName: text('node_name'),
    error: jsonb('error').$type<{ message: string; code?: string }>().notNull(),
    attempts: integer('attempts').notNull(),
    status: text('status', { enum: ['open', 'replayed', 'discarded'] })
      .notNull()
      .default('open'),
    replayRunId: uuid('replay_run_id'),
    resolvedBy: uuid('resolved_by').references(() => users.id),
    resolvedAt: ts('resolved_at'),
    createdAt: now('created_at'),
  },
  (t) => [index('dead_letters_status_idx').on(t.status, t.createdAt)],
);

export const credentials = pgTable('credentials', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  /** AES-256-GCM envelope: v1.iv.tag.ciphertext (base64url). */
  secret: text('secret').notNull(),
  /** Non-secret fields (e.g. base URL) shown in the UI. */
  publicData: jsonb('public_data').$type<Record<string, string>>().notNull().default({}),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: now('created_at'),
  lastUsedAt: ts('last_used_at'),
});

export const mailbox = pgTable(
  'mailbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** run:node, so a retried step never sends the same email twice. */
    idempotencyKey: text('idempotency_key').notNull().unique(),
    runId: uuid('run_id').references(() => runs.id, { onDelete: 'set null' }),
    to: text('to').notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    transport: text('transport').notNull(),
    createdAt: now('created_at'),
  },
  (t) => [index('mailbox_created_idx').on(t.createdAt)],
);

export const workers = pgTable('workers', {
  id: text('id').primaryKey(),
  hostname: text('hostname').notNull(),
  pid: integer('pid').notNull(),
  concurrency: integer('concurrency').notNull(),
  version: text('version').notNull(),
  startedAt: now('started_at'),
  lastHeartbeatAt: now('last_heartbeat_at'),
  runsProcessed: integer('runs_processed').notNull().default(0),
  stoppedAt: ts('stopped_at'),
});

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    target: text('target'),
    meta: jsonb('meta'),
    createdAt: now('created_at'),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)],
);
