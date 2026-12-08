import { and, asc, desc, eq, gt, lt, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { RUN_STATUSES } from '@rayza-flow/core';
import { db, schema } from '../db/client.js';
import { logEvent, notify } from '../engine/events.js';
import { announce, enqueueRun } from '../engine/queue.js';
import { badRequest, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { requireRole } from './auth.js';

const idParam = z.object({ id: z.string().uuid() });

export async function runRoutes(app: FastifyInstance) {
  /** Keyset pagination on (created_at, id) keeps deep pages as fast as the first. */
  app.get('/api/runs', { preHandler: requireRole('viewer') }, async (req) => {
    const q = z
      .object({
        status: z.enum(RUN_STATUSES).optional(),
        workflowId: z.string().uuid().optional(),
        trigger: z.enum(['manual', 'webhook', 'cron', 'replay']).optional(),
        cursor: z.string().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(40),
      })
      .parse(req.query);
    const where: SQL[] = [];
    if (q.status) where.push(eq(schema.runs.status, q.status));
    if (q.workflowId) where.push(eq(schema.runs.workflowId, q.workflowId));
    if (q.trigger) where.push(eq(schema.runs.trigger, q.trigger));
    if (q.cursor) {
      const [ts, id] = q.cursor.split('_');
      const at = new Date(ts ?? '');
      if (Number.isNaN(at.getTime()) || !id) throw badRequest('Bad cursor');
      where.push(
        or(
          lt(schema.runs.createdAt, at),
          and(eq(schema.runs.createdAt, at), lt(schema.runs.id, id)),
        )!,
      );
    }
    const rows = await db
      .select({
        id: schema.runs.id,
        status: schema.runs.status,
        trigger: schema.runs.trigger,
        workflowId: schema.runs.workflowId,
        workflowName: schema.workflows.name,
        version: schema.workflowVersions.version,
        isTest: schema.workflowVersions.isTest,
        createdAt: schema.runs.createdAt,
        startedAt: schema.runs.startedAt,
        finishedAt: schema.runs.finishedAt,
        durationMs: schema.runs.durationMs,
        error: schema.runs.error,
        replayOf: schema.runs.replayOf,
        steps: sql<number>`(select count(*)::int from steps s where s.run_id = ${schema.runs.id} and s.status = 'succeeded')`,
        attempts: sql<number>`(select coalesce(sum(greatest(s.attempt - 1, 0)), 0)::int from steps s where s.run_id = ${schema.runs.id})`,
      })
      .from(schema.runs)
      .innerJoin(schema.workflows, eq(schema.workflows.id, schema.runs.workflowId))
      .innerJoin(schema.workflowVersions, eq(schema.workflowVersions.id, schema.runs.versionId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(schema.runs.createdAt), desc(schema.runs.id))
      .limit(q.limit + 1);
    const more = rows.length > q.limit;
    const items = rows.slice(0, q.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor: more && last ? `${last.createdAt.toISOString()}_${last.id}` : null,
    };
  });

  app.get('/api/runs/:id', { preHandler: requireRole('viewer') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db
      .select({
        run: schema.runs,
        workflowName: schema.workflows.name,
        version: schema.workflowVersions,
      })
      .from(schema.runs)
      .innerJoin(schema.workflows, eq(schema.workflows.id, schema.runs.workflowId))
      .innerJoin(schema.workflowVersions, eq(schema.workflowVersions.id, schema.runs.versionId))
      .where(eq(schema.runs.id, id));
    if (!row) throw notFound('Run');
    const steps = await db
      .select()
      .from(schema.steps)
      .where(eq(schema.steps.runId, id))
      .orderBy(asc(schema.steps.startedAt), asc(schema.steps.id));
    const [dlq] = await db
      .select()
      .from(schema.deadLetters)
      .where(eq(schema.deadLetters.runId, id));
    return {
      ...row.run,
      workflowName: row.workflowName,
      version: row.version.isTest ? null : row.version.version,
      isTest: row.version.isTest,
      graph: row.version.graph,
      steps,
      deadLetter: dlq ?? null,
    };
  });

  app.get('/api/runs/:id/events', { preHandler: requireRole('viewer') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { after } = z.object({ after: z.coerce.number().int().default(0) }).parse(req.query);
    return db
      .select()
      .from(schema.runEvents)
      .where(and(eq(schema.runEvents.runId, id), gt(schema.runEvents.id, after)))
      .orderBy(asc(schema.runEvents.id))
      .limit(1000);
  });

  app.post('/api/runs/:id/cancel', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
    if (!run) throw notFound('Run');
    if (['succeeded', 'failed', 'cancelled'].includes(run.status))
      throw badRequest('Run already finished');
    if (run.status === 'running') {
      // The worker checks this flag between steps and finalises the run.
      await db.update(schema.runs).set({ cancelRequested: true }).where(eq(schema.runs.id, id));
    } else {
      await db
        .update(schema.runs)
        .set({ status: 'cancelled', cancelRequested: true, finishedAt: new Date() })
        .where(and(eq(schema.runs.id, id), sql`status in ('queued','waiting')`));
      await logEvent(id, 'warn', `Cancelled by ${req.user!.name}`);
      await notify({ t: 'run', runId: id, workflowId: run.workflowId, status: 'cancelled' });
    }
    await audit(req.user!.id, 'run.cancel', id);
    return { ok: true };
  });

  /** Start a fresh run with the same version and payload. */
  app.post('/api/runs/:id/rerun', { preHandler: requireRole('editor') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
    if (!run) throw notFound('Run');
    const { run: next } = await enqueueRun({
      workflowId: run.workflowId,
      versionId: run.versionId,
      trigger: 'replay',
      payload: run.payload,
      replayOf: run.id,
    });
    await announce(next);
    await audit(req.user!.id, 'run.rerun', id, { newRun: next.id });
    return reply.status(202).send({ runId: next.id });
  });
}
