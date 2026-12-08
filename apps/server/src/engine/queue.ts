import { sql } from 'drizzle-orm';
import { db, pool, schema } from '../db/client.js';
import { logEvent, notify } from './events.js';

export type RunRow = typeof schema.runs.$inferSelect;

export interface EnqueueInput {
  workflowId: string;
  versionId: string;
  trigger: RunRow['trigger'];
  payload: unknown;
  idempotencyKey?: string | null;
  replayOf?: string | null;
  availableAt?: Date;
}

/**
 * Insert a run. A repeated idempotency key returns the existing run instead of
 * creating a second one (`created: false`).
 */
export async function enqueueRun(
  input: EnqueueInput,
  tx: { insert: typeof db.insert; select: typeof db.select } = db,
): Promise<{ run: RunRow; created: boolean }> {
  const rows = await tx
    .insert(schema.runs)
    .values({
      workflowId: input.workflowId,
      versionId: input.versionId,
      trigger: input.trigger,
      payload: (input.payload ?? {}) as object,
      idempotencyKey: input.idempotencyKey ?? null,
      replayOf: input.replayOf ?? null,
      availableAt: input.availableAt ?? new Date(),
    })
    .onConflictDoNothing({ target: [schema.runs.workflowId, schema.runs.idempotencyKey] })
    .returning();
  if (rows[0]) {
    return { run: rows[0], created: true };
  }
  const existing = await tx
    .select()
    .from(schema.runs)
    .where(
      sql`${schema.runs.workflowId} = ${input.workflowId} and ${schema.runs.idempotencyKey} = ${input.idempotencyKey ?? null}`,
    )
    .limit(1);
  return { run: existing[0]!, created: false };
}

/** Called after the enqueue transaction commits. */
export async function announce(run: RunRow): Promise<void> {
  await logEvent(run.id, 'info', `Run queued by ${run.trigger}`);
  await notify({ t: 'run', runId: run.id, workflowId: run.workflowId, status: run.status });
  await notify({ t: 'queue' });
}

/**
 * Claim one runnable run with a lease. `FOR UPDATE SKIP LOCKED` lets many
 * workers poll the same table without blocking each other or double-claiming.
 * A run whose lease expired (its worker died) is claimable again.
 */
export async function claimRun(
  workerId: string,
  leaseMs: number,
): Promise<(RunRow & { recovered: boolean }) | null> {
  const { rows } = await pool.query(
    `with next as (
        select id, status as prev from runs
         where (status in ('queued','waiting') and available_at <= now())
            or (status = 'running' and lease_expires_at < now())
         order by available_at
         for update skip locked
         limit 1)
     update runs set status = 'running',
            lease_owner = $1,
            lease_expires_at = now() + ($2 || ' milliseconds')::interval,
            claims = claims + 1,
            started_at = coalesce(started_at, now())
       from next
      where runs.id = next.id
      returning runs.id, next.prev`,
    [workerId, String(leaseMs)],
  );
  if (!rows[0]) return null;
  const [run] = await db
    .select()
    .from(schema.runs)
    .where(sql`${schema.runs.id} = ${rows[0].id}`);
  // `recovered`: the previous owner's lease expired mid-run (crash or partition).
  return run ? { ...run, recovered: rows[0].prev === 'running' } : null;
}

/** Extend the lease; false means another worker owns the run now. */
export async function heartbeat(
  runId: string,
  workerId: string,
  leaseMs: number,
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `update runs set lease_expires_at = now() + ($3 || ' milliseconds')::interval
      where id = $1 and lease_owner = $2 and status = 'running'`,
    [runId, workerId, String(leaseMs)],
  );
  return (rowCount ?? 0) > 0;
}

export async function queueDepth(): Promise<{ ready: number; scheduled: number; running: number }> {
  const { rows } = await pool.query(
    `select count(*) filter (where status in ('queued','waiting') and available_at <= now())::int as ready,
            count(*) filter (where status in ('queued','waiting') and available_at > now())::int as scheduled,
            count(*) filter (where status = 'running')::int as running
       from runs where status in ('queued','waiting','running')`,
  );
  return rows[0];
}
