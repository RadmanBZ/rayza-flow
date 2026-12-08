import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { WorkflowGraph } from '@rayza-flow/core';
import { db, schema } from '../db/client.js';
import { logEvent } from '../engine/events.js';
import { announce, enqueueRun, type RunRow } from '../engine/queue.js';
import { conflict, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { requireRole } from './auth.js';

/** Every node reachable from `start`, including itself. */
function downstream(graph: WorkflowGraph, start: string): Set<string> {
  const out = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const e of graph.edges) if (e.source === id) stack.push(e.target);
  }
  return out;
}

/**
 * Replay a dead-lettered run. By default the new run resumes at the failed
 * step: checkpoints of steps that already succeeded are copied, so their side
 * effects (emails, CRM writes) are not repeated. `fromStart` re-runs it all.
 * `latest` uses the currently published version (after a fix) instead of the
 * version the run failed on.
 */
export async function replayDeadLetter(
  dlqId: string,
  userId: string | null,
  opts: { fromStart?: boolean; latest?: boolean } = {},
): Promise<RunRow> {
  const result = await db.transaction(async (tx) => {
    const [dl] = await tx
      .select()
      .from(schema.deadLetters)
      .where(eq(schema.deadLetters.id, dlqId))
      .for('update');
    if (!dl) throw notFound('Dead letter');
    if (dl.status !== 'open') throw conflict(`Already ${dl.status}`);
    const [old] = await tx.select().from(schema.runs).where(eq(schema.runs.id, dl.runId));
    const [wf] = await tx
      .select()
      .from(schema.workflows)
      .where(eq(schema.workflows.id, dl.workflowId));
    const versionId =
      opts.latest && wf?.publishedVersionId ? wf.publishedVersionId : old!.versionId;
    const [version] = await tx
      .select()
      .from(schema.workflowVersions)
      .where(eq(schema.workflowVersions.id, versionId));
    const { run, created } = await enqueueRun(
      {
        workflowId: dl.workflowId,
        versionId,
        trigger: 'replay',
        payload: old!.payload,
        replayOf: old!.id,
        idempotencyKey: `replay:${dl.id}`,
      },
      tx,
    );
    let copied = 0;
    if (created && !opts.fromStart && dl.nodeId) {
      const graph = version!.graph as WorkflowGraph;
      const redo = downstream(graph, dl.nodeId);
      const nodeIds = new Set(graph.nodes.map((n) => n.id));
      const prior = await tx
        .select()
        .from(schema.steps)
        .where(and(eq(schema.steps.runId, old!.id), eq(schema.steps.status, 'succeeded')));
      const keep = prior.filter((s) => !redo.has(s.nodeId) && nodeIds.has(s.nodeId));
      if (keep.length) {
        await tx.insert(schema.steps).values(
          keep.map((s) => ({
            runId: run.id,
            nodeId: s.nodeId,
            nodeName: s.nodeName,
            nodeType: s.nodeType,
            status: s.status,
            attempt: s.attempt,
            branch: s.branch,
            input: s.input,
            output: s.output,
            startedAt: s.startedAt,
            finishedAt: s.finishedAt,
            durationMs: 0,
          })),
        );
        copied = keep.length;
      }
    }
    await tx
      .update(schema.deadLetters)
      .set({ status: 'replayed', replayRunId: run.id, resolvedBy: userId, resolvedAt: new Date() })
      .where(eq(schema.deadLetters.id, dl.id));
    return { run, copied, nodeName: dl.nodeName };
  });
  await announce(result.run);
  if (result.copied)
    await logEvent(
      result.run.id,
      'info',
      `Replay: reused ${result.copied} completed step(s); resuming at ${result.nodeName}`,
    );
  return result.run;
}

export async function deadLetterRoutes(app: FastifyInstance) {
  app.get('/api/dead-letters', { preHandler: requireRole('viewer') }, async (req) => {
    const q = z
      .object({
        status: z.enum(['open', 'replayed', 'discarded']).default('open'),
        workflowId: z.string().uuid().optional(),
      })
      .parse(req.query);
    const rows = await db
      .select({
        id: schema.deadLetters.id,
        runId: schema.deadLetters.runId,
        workflowId: schema.deadLetters.workflowId,
        workflowName: schema.workflows.name,
        nodeId: schema.deadLetters.nodeId,
        nodeName: schema.deadLetters.nodeName,
        nodeType: sql<
          string | null
        >`(select node_type from steps s where s.run_id = ${schema.deadLetters.runId} and s.node_id = ${schema.deadLetters.nodeId})`,
        error: schema.deadLetters.error,
        attempts: schema.deadLetters.attempts,
        status: schema.deadLetters.status,
        replayRunId: schema.deadLetters.replayRunId,
        replayStatus: sql<
          string | null
        >`(select status from runs r where r.id = ${schema.deadLetters.replayRunId})`,
        trigger: schema.runs.trigger,
        payload: schema.runs.payload,
        createdAt: schema.deadLetters.createdAt,
        resolvedAt: schema.deadLetters.resolvedAt,
      })
      .from(schema.deadLetters)
      .innerJoin(schema.workflows, eq(schema.workflows.id, schema.deadLetters.workflowId))
      .innerJoin(schema.runs, eq(schema.runs.id, schema.deadLetters.runId))
      .where(
        and(
          eq(schema.deadLetters.status, q.status),
          q.workflowId ? eq(schema.deadLetters.workflowId, q.workflowId) : undefined,
        ),
      )
      .orderBy(desc(schema.deadLetters.createdAt))
      .limit(200);
    const [counts] = (
      await db.execute(
        sql`select count(*) filter (where status='open')::int as open, count(*) filter (where status='replayed')::int as replayed, count(*) filter (where status='discarded')::int as discarded from dead_letters`,
      )
    ).rows as { open: number; replayed: number; discarded: number }[];
    return { items: rows, counts };
  });

  app.post(
    '/api/dead-letters/:id/replay',
    { preHandler: requireRole('editor') },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      const body = z
        .object({ fromStart: z.boolean().default(false), latest: z.boolean().default(false) })
        .parse(req.body ?? {});
      const run = await replayDeadLetter(id, req.user!.id, body);
      await audit(req.user!.id, 'dlq.replay', id, { run: run.id, ...body });
      return reply.status(202).send({ runId: run.id });
    },
  );

  app.post('/api/dead-letters/replay', { preHandler: requireRole('editor') }, async (req) => {
    const body = z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(100),
        latest: z.boolean().default(false),
      })
      .parse(req.body);
    const results: { id: string; runId?: string; error?: string }[] = [];
    for (const id of body.ids) {
      try {
        const run = await replayDeadLetter(id, req.user!.id, { latest: body.latest });
        results.push({ id, runId: run.id });
      } catch (e) {
        results.push({ id, error: (e as Error).message });
      }
    }
    await audit(req.user!.id, 'dlq.replay_bulk', null, { count: body.ids.length });
    return { results };
  });

  app.post('/api/dead-letters/discard', { preHandler: requireRole('editor') }, async (req) => {
    const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).parse(req.body);
    const rows = await db
      .update(schema.deadLetters)
      .set({ status: 'discarded', resolvedBy: req.user!.id, resolvedAt: new Date() })
      .where(and(inArray(schema.deadLetters.id, body.ids), eq(schema.deadLetters.status, 'open')))
      .returning({ id: schema.deadLetters.id });
    await audit(req.user!.id, 'dlq.discard', null, { count: rows.length });
    return { discarded: rows.length };
  });
}
