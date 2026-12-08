import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { nextFire, upcoming } from '../engine/scheduler.js';
import { notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { requireRole } from './auth.js';

export async function opsRoutes(app: FastifyInstance) {
  app.get('/api/schedules', { preHandler: requireRole('viewer') }, async () => {
    const rows = await db
      .select({ s: schema.schedules, name: schema.workflows.name, status: schema.workflows.status })
      .from(schema.schedules)
      .innerJoin(schema.workflows, eq(schema.workflows.id, schema.schedules.workflowId))
      .orderBy(schema.schedules.nextFireAt);
    return Promise.all(
      rows.map(async (r) => {
        const recent = await db
          .select({
            id: schema.runs.id,
            status: schema.runs.status,
            createdAt: schema.runs.createdAt,
            durationMs: schema.runs.durationMs,
          })
          .from(schema.runs)
          .where(
            sql`${schema.runs.workflowId} = ${r.s.workflowId} and ${schema.runs.trigger} = 'cron'`,
          )
          .orderBy(desc(schema.runs.createdAt))
          .limit(12);
        return {
          ...r.s,
          workflowName: r.name,
          workflowStatus: r.status,
          upcoming: r.s.enabled && r.status === 'active' ? upcoming(r.s.cron, r.s.timezone, 5) : [],
          lastRun: recent[0] ?? null,
          recent: recent.map((x) => x.status).reverse(),
        };
      }),
    );
  });

  app.post(
    '/api/schedules/:workflowId/toggle',
    { preHandler: requireRole('editor') },
    async (req) => {
      const { workflowId } = z.object({ workflowId: z.string().uuid() }).parse(req.params);
      const [s] = await db
        .select()
        .from(schema.schedules)
        .where(eq(schema.schedules.workflowId, workflowId));
      if (!s) throw notFound('Schedule');
      await db
        .update(schema.schedules)
        .set({ enabled: !s.enabled, nextFireAt: nextFire(s.cron, s.timezone) })
        .where(eq(schema.schedules.workflowId, workflowId));
      await audit(req.user!.id, s.enabled ? 'schedule.disable' : 'schedule.enable', workflowId);
      return { enabled: !s.enabled };
    },
  );

  app.get('/api/workers', { preHandler: requireRole('viewer') }, async () => {
    const { rows } = await db.execute(sql`
      select w.*, (w.stopped_at is null and w.last_heartbeat_at > now() - interval '30 seconds') as alive,
             (select count(*)::int from runs r where r.lease_owner = w.id and r.status = 'running') as active
        from workers w
       where w.last_heartbeat_at > now() - interval '7 days'
       order by alive desc, w.started_at desc limit 20`);
    return rows;
  });

  app.get('/api/outbox', { preHandler: requireRole('viewer') }, async () => {
    return db
      .select({ m: schema.mailbox, workflowName: schema.workflows.name })
      .from(schema.mailbox)
      .leftJoin(schema.runs, eq(schema.runs.id, schema.mailbox.runId))
      .leftJoin(schema.workflows, eq(schema.workflows.id, schema.runs.workflowId))
      .orderBy(desc(schema.mailbox.createdAt))
      .limit(100)
      .then((rows) => rows.map((r) => ({ ...r.m, workflowName: r.workflowName })));
  });

  app.get('/api/users', { preHandler: requireRole('viewer') }, async () => {
    return db
      .select({
        id: schema.users.id,
        name: schema.users.name,
        email: schema.users.email,
        role: schema.users.role,
        lastLoginAt: schema.users.lastLoginAt,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .orderBy(schema.users.createdAt);
  });

  app.get('/api/audit', { preHandler: requireRole('owner') }, async () => {
    return db
      .select({
        id: schema.auditLog.id,
        action: schema.auditLog.action,
        target: schema.auditLog.target,
        meta: schema.auditLog.meta,
        createdAt: schema.auditLog.createdAt,
        actor: schema.users.name,
      })
      .from(schema.auditLog)
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
      .orderBy(desc(schema.auditLog.id))
      .limit(100);
  });
}
