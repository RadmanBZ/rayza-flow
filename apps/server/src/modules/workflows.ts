import {
  EMPTY_GRAPH,
  TEMPLATES,
  triggerNode,
  validateGraph,
  workflowCreateSchema,
  workflowGraphSchema,
  workflowUpdateSchema,
  type WorkflowGraph,
} from '@rayza-flow/core';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, pool, schema, type Tx } from '../db/client.js';
import { announce, enqueueRun } from '../engine/queue.js';
import { nextFire, upcoming } from '../engine/scheduler.js';
import { open, seal, token } from '../lib/crypto.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { requireRole } from './auth.js';

const idParam = z.object({ id: z.string().uuid() });

export function webhookUrl(path: string): string {
  return `${config.APP_ORIGIN.replace(/\/$/, '')}/hooks/${path}`;
}

async function getWorkflow(id: string) {
  const [wf] = await db.select().from(schema.workflows).where(eq(schema.workflows.id, id));
  if (!wf) throw notFound('Workflow');
  return wf;
}

async function syncSchedule(tx: Tx, workflowId: string, graph: WorkflowGraph, active: boolean) {
  const trigger = triggerNode(graph);
  if (trigger?.type !== 'trigger.cron') {
    await tx.delete(schema.schedules).where(eq(schema.schedules.workflowId, workflowId));
    return;
  }
  const cron = String(trigger.params.cron ?? '0 9 * * *');
  const timezone = String(trigger.params.timezone || 'UTC');
  let next: Date;
  try {
    next = nextFire(cron, timezone);
  } catch (e) {
    throw badRequest(`Invalid schedule: ${(e as Error).message}`);
  }
  await tx
    .insert(schema.schedules)
    .values({ workflowId, cron, timezone, nextFireAt: next, enabled: active })
    .onConflictDoUpdate({
      target: schema.schedules.workflowId,
      set: { cron, timezone, nextFireAt: next, enabled: active },
    });
}

export async function createWorkflow(
  input: { name: string; description?: string; tags?: string[]; graph?: WorkflowGraph },
  userId: string | null,
) {
  const [wf] = await db
    .insert(schema.workflows)
    .values({
      name: input.name,
      description: input.description ?? '',
      tags: input.tags ?? [],
      draftGraph: input.graph ?? EMPTY_GRAPH,
      webhookPath: token(18),
      webhookSecret: seal(`whsec_${token(24)}`),
      createdBy: userId,
    })
    .returning();
  return wf!;
}

export async function publishWorkflow(id: string, userId: string | null, note = '') {
  const wf = await getWorkflow(id);
  const issues = validateGraph(wf.draftGraph);
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length)
    throw new HttpError(
      422,
      'Fix the highlighted problems before publishing',
      'invalid_graph',
      errors,
    );
  return db.transaction(async (tx) => {
    // Serialise publishes of the same workflow so version numbers never collide.
    await tx.execute(sql`select 1 from workflows where id = ${id} for update`);
    const [maxRow] = (
      await tx.execute(
        sql`select coalesce(max(version), 0)::int as max from workflow_versions where workflow_id = ${id} and not is_test`,
      )
    ).rows as { max: number }[];
    const max = maxRow?.max ?? 0;
    const [version] = await tx
      .insert(schema.workflowVersions)
      .values({ workflowId: id, version: max + 1, graph: wf.draftGraph, note, createdBy: userId })
      .returning();
    await tx
      .update(schema.workflows)
      .set({ publishedVersionId: version!.id, status: 'active', updatedAt: new Date() })
      .where(eq(schema.workflows.id, id));
    await syncSchedule(tx, id, wf.draftGraph, true);
    return version!;
  });
}

export async function workflowRoutes(app: FastifyInstance) {
  app.get('/api/workflows', { preHandler: requireRole('viewer') }, async () => {
    const { rows } = await pool.query(`
      select w.id, w.name, w.description, w.tags, w.status, w.updated_at as "updatedAt", w.created_at as "createdAt",
             w.draft_graph as graph, v.version as "publishedVersion",
             (select status from runs r where r.workflow_id = w.id order by created_at desc limit 1) as "lastStatus",
             (select max(created_at) from runs r where r.workflow_id = w.id) as "lastRunAt",
             s.next_fire_at as "nextFireAt",
             coalesce(st.total, 0)::int as "runs7d",
             coalesce(st.ok, 0)::int as "succeeded7d",
             coalesce(st.failed, 0)::int as "failed7d",
             coalesce(st.p50, 0)::int as "p50Ms",
             coalesce(spark.series, '[]'::json) as spark
        from workflows w
        left join workflow_versions v on v.id = w.published_version_id
        left join schedules s on s.workflow_id = w.id and s.enabled
        left join lateral (
          select count(*) total, count(*) filter (where status = 'succeeded') ok, count(*) filter (where status = 'failed') failed,
                 percentile_cont(0.5) within group (order by duration_ms) p50
            from runs r where r.workflow_id = w.id and r.created_at > now() - interval '7 days') st on true
        left join lateral (
          select json_agg(c order by d) series from (
            select d, (select count(*) from runs r where r.workflow_id = w.id and r.created_at >= d and r.created_at < d + interval '1 day')::int c
              from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d) x) spark on true
       order by w.updated_at desc`);
    return rows.map((r) => ({
      ...r,
      nodeCount: (r.graph as WorkflowGraph).nodes.length,
      triggerType: triggerNode(r.graph as WorkflowGraph)?.type ?? null,
      graph: undefined,
    }));
  });

  app.post('/api/workflows', { preHandler: requireRole('editor') }, async (req, reply) => {
    const body = workflowCreateSchema.parse(req.body);
    const tpl = body.templateId ? TEMPLATES.find((t) => t.id === body.templateId) : undefined;
    if (body.templateId && !tpl) throw badRequest('Unknown template');
    const wf = await createWorkflow(
      {
        name: body.name,
        description: body.description || tpl?.description,
        tags: body.tags.length ? body.tags : tpl?.tags,
        graph: body.graph ?? tpl?.graph,
      },
      req.user!.id,
    );
    await audit(req.user!.id, 'workflow.create', wf.id, { template: body.templateId });
    return reply.status(201).send({ id: wf.id });
  });

  app.get('/api/workflows/:id', { preHandler: requireRole('viewer') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const wf = await getWorkflow(id);
    const [published] = wf.publishedVersionId
      ? await db
          .select()
          .from(schema.workflowVersions)
          .where(eq(schema.workflowVersions.id, wf.publishedVersionId))
      : [];
    const [schedule] = await db
      .select()
      .from(schema.schedules)
      .where(eq(schema.schedules.workflowId, id));
    return {
      id: wf.id,
      name: wf.name,
      description: wf.description,
      tags: wf.tags,
      status: wf.status,
      graph: wf.draftGraph,
      publishedVersion: published?.version ?? null,
      publishedGraph: published?.graph ?? null,
      dirty: published ? JSON.stringify(published.graph) !== JSON.stringify(wf.draftGraph) : true,
      webhookUrl: webhookUrl(wf.webhookPath),
      schedule: schedule
        ? {
            ...schedule,
            upcoming: schedule.enabled ? upcoming(schedule.cron, schedule.timezone, 3) : [],
          }
        : null,
      issues: validateGraph(wf.draftGraph),
      updatedAt: wf.updatedAt,
    };
  });

  app.put('/api/workflows/:id', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = workflowUpdateSchema.parse(req.body);
    await getWorkflow(id);
    const [wf] = await db
      .update(schema.workflows)
      .set({
        ...body,
        ...(body.graph ? { draftGraph: workflowGraphSchema.parse(body.graph) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.workflows.id, id))
      .returning();
    return { ok: true, issues: validateGraph(wf!.draftGraph), updatedAt: wf!.updatedAt };
  });

  app.post('/api/workflows/:id/publish', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { note } = z.object({ note: z.string().max(200).default('') }).parse(req.body ?? {});
    const version = await publishWorkflow(id, req.user!.id, note);
    await audit(req.user!.id, 'workflow.publish', id, { version: version.version });
    return { version: version.version };
  });

  app.post('/api/workflows/:id/status', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.enum(['active', 'paused']) }).parse(req.body);
    const wf = await getWorkflow(id);
    if (status === 'active' && !wf.publishedVersionId)
      throw badRequest('Publish the workflow first');
    await db.transaction(async (tx) => {
      await tx
        .update(schema.workflows)
        .set({ status, updatedAt: new Date() })
        .where(eq(schema.workflows.id, id));
      await tx
        .update(schema.schedules)
        .set({
          enabled: status === 'active',
          ...(status === 'active' ? { nextFireAt: await nextFireFor(tx, id) } : {}),
        })
        .where(eq(schema.schedules.workflowId, id));
    });
    await audit(req.user!.id, `workflow.${status === 'active' ? 'resume' : 'pause'}`, id);
    return { status };
  });

  app.get('/api/workflows/:id/versions', { preHandler: requireRole('viewer') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const rows = await db
      .select({
        id: schema.workflowVersions.id,
        version: schema.workflowVersions.version,
        note: schema.workflowVersions.note,
        createdAt: schema.workflowVersions.createdAt,
        author: schema.users.name,
      })
      .from(schema.workflowVersions)
      .leftJoin(schema.users, eq(schema.users.id, schema.workflowVersions.createdBy))
      .where(
        and(eq(schema.workflowVersions.workflowId, id), eq(schema.workflowVersions.isTest, false)),
      )
      .orderBy(desc(schema.workflowVersions.version));
    return rows;
  });

  app.post(
    '/api/workflows/:id/restore/:version',
    { preHandler: requireRole('editor') },
    async (req) => {
      const { id, version } = z
        .object({ id: z.string().uuid(), version: z.coerce.number().int() })
        .parse(req.params);
      const [v] = await db
        .select()
        .from(schema.workflowVersions)
        .where(
          and(
            eq(schema.workflowVersions.workflowId, id),
            eq(schema.workflowVersions.version, version),
            eq(schema.workflowVersions.isTest, false),
          ),
        );
      if (!v) throw notFound('Version');
      await db
        .update(schema.workflows)
        .set({ draftGraph: v.graph, updatedAt: new Date() })
        .where(eq(schema.workflows.id, id));
      return { ok: true };
    },
  );

  /** Manual run. `draft: true` snapshots the current draft as a test version. */
  app.post('/api/workflows/:id/run', { preHandler: requireRole('editor') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z
      .object({ payload: z.unknown().default({}), draft: z.boolean().default(false) })
      .parse(req.body ?? {});
    const wf = await getWorkflow(id);
    let versionId = wf.publishedVersionId;
    if (body.draft || !versionId) {
      const errors = validateGraph(wf.draftGraph).filter((i) => i.level === 'error');
      if (errors.length)
        throw new HttpError(
          422,
          'Fix the highlighted problems before running',
          'invalid_graph',
          errors,
        );
      const [v] = await db
        .insert(schema.workflowVersions)
        .values({
          workflowId: id,
          version: 0,
          graph: wf.draftGraph,
          isTest: true,
          note: 'test run',
          createdBy: req.user!.id,
        })
        .returning();
      versionId = v!.id;
    }
    const { run } = await enqueueRun({
      workflowId: id,
      versionId,
      trigger: 'manual',
      payload: body.payload ?? {},
    });
    await announce(run);
    return reply.status(202).send({ runId: run.id });
  });

  app.get('/api/workflows/:id/webhook', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const wf = await getWorkflow(id);
    return { url: webhookUrl(wf.webhookPath), secret: open(wf.webhookSecret) };
  });

  app.post(
    '/api/workflows/:id/webhook/rotate',
    { preHandler: requireRole('editor') },
    async (req) => {
      const { id } = idParam.parse(req.params);
      await getWorkflow(id);
      const secret = `whsec_${token(24)}`;
      await db
        .update(schema.workflows)
        .set({ webhookSecret: seal(secret), webhookPath: token(18) })
        .where(eq(schema.workflows.id, id));
      await audit(req.user!.id, 'workflow.webhook_rotate', id);
      return { ok: true };
    },
  );

  app.post(
    '/api/workflows/:id/duplicate',
    { preHandler: requireRole('editor') },
    async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const wf = await getWorkflow(id);
      const copy = await createWorkflow(
        {
          name: `${wf.name} (copy)`.slice(0, 80),
          description: wf.description,
          tags: wf.tags,
          graph: wf.draftGraph,
        },
        req.user!.id,
      );
      return reply.status(201).send({ id: copy.id });
    },
  );

  app.delete('/api/workflows/:id', { preHandler: requireRole('editor') }, async (req) => {
    const { id } = idParam.parse(req.params);
    await getWorkflow(id);
    await db.delete(schema.workflows).where(eq(schema.workflows.id, id));
    await audit(req.user!.id, 'workflow.delete', id);
    return { ok: true };
  });
}

async function nextFireFor(tx: Tx, id: string): Promise<Date> {
  const [s] = await tx.select().from(schema.schedules).where(eq(schema.schedules.workflowId, id));
  return s ? nextFire(s.cron, s.timezone) : new Date();
}
