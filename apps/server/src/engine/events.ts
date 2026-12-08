import { db, pool, schema } from '../db/client.js';

export type FlowNotice =
  | { t: 'event'; runId: string }
  | { t: 'run'; runId: string; workflowId: string; status: string }
  | { t: 'queue' };

export const CHANNEL = 'rayza_flow';

/** Fire-and-forget NOTIFY; payloads stay tiny, listeners re-read from the DB. */
export async function notify(n: FlowNotice): Promise<void> {
  await pool.query('select pg_notify($1, $2)', [CHANNEL, JSON.stringify(n)]);
}

export async function logEvent(
  runId: string,
  level: 'debug' | 'info' | 'warn' | 'error',
  message: string,
  nodeId?: string | null,
  data?: unknown,
): Promise<void> {
  await db.insert(schema.runEvents).values({
    runId,
    level,
    message: message.slice(0, 2000),
    nodeId: nodeId ?? null,
    data: data ?? null,
  });
  await notify({ t: 'event', runId });
}
