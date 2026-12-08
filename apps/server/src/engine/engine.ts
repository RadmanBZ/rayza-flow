import {
  effectiveRetry,
  ExpressionError,
  getNodeDefinition,
  isTrigger,
  planNext,
  primaryParent,
  renderValue,
  retryDelay,
  type CredentialType,
  type ExpressionContext,
  type NodeState,
  type WorkflowGraph,
  type WorkflowNode,
} from '@rayza-flow/core';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { open } from '../lib/crypto.js';
import { logEvent, notify } from './events.js';
import { EXECUTORS } from './nodes/index.js';
import { heartbeat, type RunRow } from './queue.js';
import { NodeError, type ResolvedCredential, type Services } from './types.js';

type StepRow = typeof schema.steps.$inferSelect;

const MAX_OUTPUT_BYTES = 512 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;

type Outcome =
  | { kind: 'ok' }
  | { kind: 'park'; at: Date; reason: 'retry' | 'delay' }
  | { kind: 'fail'; node: WorkflowNode; error: { message: string; code?: string } };

export interface EngineOptions {
  workerId: string;
  services: Services;
  leaseMs?: number;
  /** Aborted on shutdown: in-flight steps stop and the lease is released. */
  shutdown?: AbortSignal;
}

/** Cap stored payloads so one chatty API cannot bloat the database. */
function capped(value: unknown): unknown {
  const json = JSON.stringify(value ?? null);
  if (json.length <= MAX_OUTPUT_BYTES) return value ?? null;
  return { _truncated: true, bytes: json.length, preview: json.slice(0, 4096) };
}

/**
 * Execute a claimed run until it finishes, parks (retry backoff or durable
 * delay) or loses its lease. Every step result is checkpointed before the next
 * step is planned, so any worker can resume the run from the database alone.
 */
export async function processRun(
  run: RunRow & { recovered?: boolean },
  opts: EngineOptions,
): Promise<void> {
  const leaseMs = opts.leaseMs ?? config.LEASE_MS;
  const [version] = await db
    .select()
    .from(schema.workflowVersions)
    .where(eq(schema.workflowVersions.id, run.versionId));
  if (!version)
    return finalize(run, opts.workerId, 'failed', {
      message: 'Workflow version missing',
      code: 'missing_version',
    });
  const graph = version.graph as WorkflowGraph;

  if (run.claims > config.MAX_CLAIMS) {
    await logEvent(
      run.id,
      'error',
      `Run was claimed ${run.claims} times without finishing; giving up`,
    );
    return finalize(run, opts.workerId, 'failed', {
      message: 'Too many claims (poison run)',
      code: 'poison',
    });
  }
  if (run.recovered) {
    await logEvent(
      run.id,
      'warn',
      `Resuming after lease expiry (claim #${run.claims}); completed steps are reused`,
    );
  }

  let lost = false;
  const stop = new AbortController();
  const beat = setInterval(
    () => {
      heartbeat(run.id, opts.workerId, leaseMs)
        .then((ok) => {
          if (!ok) {
            lost = true;
            stop.abort();
          }
        })
        .catch(() => undefined);
    },
    Math.max(500, Math.floor(leaseMs / 3)),
  );
  const onShutdown = () => stop.abort();
  opts.shutdown?.addEventListener('abort', onShutdown);

  try {
    const steps = new Map<string, StepRow>();
    for (const s of await db.select().from(schema.steps).where(eq(schema.steps.runId, run.id)))
      steps.set(s.nodeId, s);

    for (let guard = 0; guard < 500; guard++) {
      if (lost || stop.signal.aborted) break;
      const [fresh] = await db
        .select({ cancel: schema.runs.cancelRequested })
        .from(schema.runs)
        .where(eq(schema.runs.id, run.id));
      if (fresh?.cancel) {
        await logEvent(run.id, 'warn', 'Cancelled by user');
        return await finalize(run, opts.workerId, 'cancelled', null);
      }

      const now = Date.now();
      const states: Record<string, NodeState> = {};
      for (const [id, s] of steps) {
        if (s.status === 'waiting' && s.nextRetryAt && s.nextRetryAt.getTime() <= now) {
          // A durable delay has elapsed: the step completes with its input.
          const done = await saveStep(run.id, graph, id, {
            status: 'succeeded',
            finishedAt: new Date(),
            durationMs: s.startedAt ? now - s.startedAt.getTime() : null,
          });
          steps.set(id, done);
          await logEvent(run.id, 'info', 'Delay finished', id);
          states[id] = { status: 'succeeded' };
        } else if (
          (s.status === 'retrying' && (!s.nextRetryAt || s.nextRetryAt.getTime() <= now)) ||
          s.status === 'running'
        ) {
          // Due retry, or a step interrupted by a crashed worker: run it again.
          states[id] = { status: 'pending' };
        } else {
          states[id] = { status: s.status, branch: s.branch };
        }
      }

      const plan = planNext(graph, states);
      for (const id of plan.skip) {
        steps.set(
          id,
          await saveStep(run.id, graph, id, { status: 'skipped', finishedAt: new Date() }),
        );
        states[id] = { status: 'skipped' };
      }
      if (plan.complete) return await finalize(run, opts.workerId, 'succeeded', null);

      if (plan.ready.length === 0) {
        const parked = [...steps.values()].filter(
          (s) => (s.status === 'retrying' || s.status === 'waiting') && s.nextRetryAt,
        );
        const at = parked.reduce<Date | null>(
          (m, s) => (!m || s.nextRetryAt! < m ? s.nextRetryAt! : m),
          null,
        );
        if (at) return await park(run, opts.workerId, at);
        return await finalize(run, opts.workerId, 'failed', {
          message: 'Workflow stalled: no runnable steps',
          code: 'stalled',
        });
      }

      const outcomes = await Promise.all(
        plan.ready.map((nodeId) => runStep(run, graph, nodeId, steps, states, opts, stop.signal)),
      );
      if (lost) break;
      const failure = outcomes.find((o) => o.kind === 'fail');
      if (failure && failure.kind === 'fail') {
        return await finalize(run, opts.workerId, 'failed', {
          ...failure.error,
          nodeId: failure.node.id,
          nodeName: failure.node.name,
        });
      }
      const parks = outcomes.filter(
        (o): o is Extract<Outcome, { kind: 'park' }> => o.kind === 'park',
      );
      if (parks.length && parks.length === outcomes.length) {
        const at = parks.reduce((m, p) => (p.at < m ? p.at : m), parks[0]!.at);
        return await park(run, opts.workerId, at);
      }
      // Otherwise at least one step finished: plan again.
    }
    if (lost) {
      await logEvent(run.id, 'warn', 'Lease lost; another worker continues this run');
    } else if (stop.signal.aborted) {
      // Graceful shutdown: hand the run back immediately instead of waiting for the lease to expire.
      await db
        .update(schema.runs)
        .set({ status: 'queued', leaseOwner: null, leaseExpiresAt: null, availableAt: new Date() })
        .where(and(eq(schema.runs.id, run.id), eq(schema.runs.leaseOwner, opts.workerId)));
      await logEvent(run.id, 'warn', 'Worker shutting down; run handed back to the queue');
      await notify({ t: 'queue' });
    }
  } finally {
    clearInterval(beat);
    opts.shutdown?.removeEventListener('abort', onShutdown);
  }
}

async function runStep(
  run: RunRow,
  graph: WorkflowGraph,
  nodeId: string,
  steps: Map<string, StepRow>,
  states: Record<string, NodeState>,
  opts: EngineOptions,
  runSignal: AbortSignal,
): Promise<Outcome> {
  const node = graph.nodes.find((n) => n.id === nodeId)!;
  const prev = steps.get(nodeId);
  const attempt = (prev?.attempt ?? 0) + 1;
  const parentId = primaryParent(graph, nodeId, states);
  const input = isTrigger(node.type)
    ? run.payload
    : parentId
      ? (steps.get(parentId)?.output ?? null)
      : null;
  const startedAt = new Date();
  steps.set(
    nodeId,
    await saveStep(run.id, graph, nodeId, {
      status: 'running',
      attempt,
      startedAt,
      input: capped(input),
      error: null,
      nextRetryAt: null,
    }),
  );
  await logEvent(
    run.id,
    'info',
    attempt > 1 ? `${node.name}: attempt ${attempt}` : `${node.name}: started`,
    nodeId,
  );
  await notify({ t: 'run', runId: run.id, workflowId: run.workflowId, status: 'running' });

  const byName: Record<string, unknown> = {};
  for (const s of steps.values()) if (s.status === 'succeeded') byName[s.nodeName] = s.output;
  const exprCtx: ExpressionContext = {
    $json: input,
    $trigger: run.payload,
    $node: byName,
    $run: { id: run.id, attempt, workflowId: run.workflowId },
    $now: new Date().toISOString(),
  };

  const timeout = AbortSignal.timeout(node.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = AbortSignal.any([timeout, runSignal]);
  try {
    if (node.disabled) {
      await logEvent(run.id, 'info', `${node.name}: disabled, passing input through`, nodeId);
      steps.set(
        nodeId,
        await saveStep(run.id, graph, nodeId, {
          status: 'succeeded',
          output: capped(input),
          finishedAt: new Date(),
          durationMs: 0,
        }),
      );
      return { kind: 'ok' };
    }
    const exec = EXECUTORS[node.type];
    if (!exec) throw new NodeError(`No executor for ${node.type}`, false, 'unknown_node');
    let params: Record<string, unknown>;
    try {
      params = renderValue(node.params, exprCtx) as Record<string, unknown>;
    } catch (e) {
      if (e instanceof ExpressionError)
        throw new NodeError(`Expression error: ${e.message}`, false, 'expression');
      throw e;
    }
    const result = await exec({
      runId: run.id,
      workflowId: run.workflowId,
      nodeId,
      nodeName: node.name,
      attempt,
      idempotencyKey: `${run.id}:${nodeId}`,
      params,
      input,
      trigger: run.payload,
      signal,
      services: opts.services,
      log: (level, message, data) =>
        logEvent(run.id, level, `${node.name}: ${message}`, nodeId, data),
      credential: (id, allowed) => loadCredential(id, allowed),
    });
    const finishedAt = new Date();
    if (result.waitUntil) {
      steps.set(
        nodeId,
        await saveStep(run.id, graph, nodeId, {
          status: 'waiting',
          output: capped(result.output),
          nextRetryAt: result.waitUntil,
        }),
      );
      return { kind: 'park', at: result.waitUntil, reason: 'delay' };
    }
    steps.set(
      nodeId,
      await saveStep(run.id, graph, nodeId, {
        status: 'succeeded',
        output: capped(result.output),
        branch: result.branch ?? null,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
      }),
    );
    await logEvent(
      run.id,
      'info',
      `${node.name}: succeeded in ${finishedAt.getTime() - startedAt.getTime()} ms${result.branch ? ` → ${result.branch}` : ''}`,
      nodeId,
    );
    return { kind: 'ok' };
  } catch (e) {
    if (runSignal.aborted && !timeout.aborted) {
      // Shutdown or lost lease, not a step failure: leave the step to be re-run.
      return { kind: 'park', at: new Date(), reason: 'retry' };
    }
    const err =
      e instanceof NodeError
        ? e
        : timeout.aborted
          ? new NodeError(
              `Timed out after ${node.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`,
              true,
              'timeout',
            )
          : new NodeError((e as Error)?.message ?? String(e), true, 'unexpected');
    const policy = effectiveRetry(node);
    const finishedAt = new Date();
    const base = {
      error: { message: err.message, code: err.code, retryable: err.retryable },
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };
    if (err.retryable && attempt < policy.maxAttempts) {
      const at = new Date(Date.now() + retryDelay(policy, attempt));
      steps.set(
        nodeId,
        await saveStep(run.id, graph, nodeId, { ...base, status: 'retrying', nextRetryAt: at }),
      );
      await logEvent(
        run.id,
        'warn',
        `${node.name}: ${err.message}; retry ${attempt + 1}/${policy.maxAttempts} in ${Math.round((at.getTime() - Date.now()) / 100) / 10}s`,
        nodeId,
        err.data,
      );
      return { kind: 'park', at, reason: 'retry' };
    }
    steps.set(nodeId, await saveStep(run.id, graph, nodeId, { ...base, status: 'failed' }));
    const why = err.retryable
      ? `gave up after ${attempt} attempt${attempt > 1 ? 's' : ''}`
      : 'not retryable';
    await logEvent(run.id, 'error', `${node.name}: ${err.message} (${why})`, nodeId, err.data);
    return { kind: 'fail', node, error: { message: err.message, code: err.code } };
  }
}

async function saveStep(
  runId: string,
  graph: WorkflowGraph,
  nodeId: string,
  patch: Partial<typeof schema.steps.$inferInsert>,
): Promise<StepRow> {
  const node = graph.nodes.find((n) => n.id === nodeId)!;
  const [row] = await db
    .insert(schema.steps)
    .values({
      runId,
      nodeId,
      nodeName: node.name,
      nodeType: node.type,
      status: 'pending',
      ...patch,
    })
    .onConflictDoUpdate({ target: [schema.steps.runId, schema.steps.nodeId], set: patch })
    .returning();
  return row!;
}

async function park(run: RunRow, workerId: string, at: Date): Promise<void> {
  await db
    .update(schema.runs)
    .set({ status: 'waiting', availableAt: at, leaseOwner: null, leaseExpiresAt: null })
    .where(and(eq(schema.runs.id, run.id), eq(schema.runs.leaseOwner, workerId)));
  await notify({ t: 'run', runId: run.id, workflowId: run.workflowId, status: 'waiting' });
}

async function finalize(
  run: RunRow,
  workerId: string,
  status: 'succeeded' | 'failed' | 'cancelled',
  error: { message: string; code?: string; nodeId?: string; nodeName?: string } | null,
): Promise<void> {
  const finishedAt = new Date();
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(schema.runs)
      .set({
        status,
        error,
        finishedAt,
        leaseOwner: null,
        leaseExpiresAt: null,
        durationMs: sql`(extract(epoch from (${finishedAt.toISOString()}::timestamptz - coalesce(${schema.runs.startedAt}, ${schema.runs.createdAt}))) * 1000)::int`,
      })
      .where(and(eq(schema.runs.id, run.id), eq(schema.runs.leaseOwner, workerId)))
      .returning({ id: schema.runs.id });
    if (!rows[0]) return false;
    if (status === 'failed') {
      const [step] = error?.nodeId
        ? await tx
            .select({ attempt: schema.steps.attempt })
            .from(schema.steps)
            .where(and(eq(schema.steps.runId, run.id), eq(schema.steps.nodeId, error.nodeId)))
        : [];
      await tx
        .insert(schema.deadLetters)
        .values({
          runId: run.id,
          workflowId: run.workflowId,
          nodeId: error?.nodeId ?? null,
          nodeName: error?.nodeName ?? null,
          error: { message: error?.message ?? 'Unknown error', code: error?.code },
          attempts: step?.attempt ?? 1,
        })
        .onConflictDoNothing();
    }
    return true;
  });
  if (!updated) return;
  await logEvent(
    run.id,
    status === 'succeeded' ? 'info' : status === 'failed' ? 'error' : 'warn',
    status === 'succeeded'
      ? 'Run succeeded'
      : status === 'failed'
        ? `Run failed: ${error?.message}. Moved to the dead-letter queue.`
        : 'Run cancelled',
  );
  await notify({ t: 'run', runId: run.id, workflowId: run.workflowId, status });
}

async function loadCredential(
  id: unknown,
  allowed: CredentialType[],
): Promise<ResolvedCredential | null> {
  if (typeof id !== 'string' || !id) return null;
  if (!/^[0-9a-f-]{36}$/i.test(id))
    throw new NodeError('Invalid credential reference', false, 'bad_credential');
  const [row] = await db.select().from(schema.credentials).where(eq(schema.credentials.id, id));
  if (!row)
    throw new NodeError('Credential not found (was it deleted?)', false, 'missing_credential');
  if (!allowed.includes(row.type as CredentialType))
    throw new NodeError(`Credential type ${row.type} cannot be used here`, false, 'bad_credential');
  await db
    .update(schema.credentials)
    .set({ lastUsedAt: new Date() })
    .where(eq(schema.credentials.id, id));
  return {
    id: row.id,
    type: row.type as CredentialType,
    data: { ...row.publicData, ...(JSON.parse(open(row.secret)) as Record<string, string>) },
  };
}

export function nodeLabel(type: string): string {
  return getNodeDefinition(type)?.label ?? type;
}
