import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/client.js';
import { queueDepth } from '../engine/queue.js';
import { requireRole } from './auth.js';

export async function dashboardRoutes(app: FastifyInstance) {
  app.get('/api/dashboard', { preHandler: requireRole('viewer') }, async (req) => {
    const { days } = z
      .object({ days: z.coerce.number().int().min(1).max(90).default(7) })
      .parse(req.query);
    const bucket = days <= 2 ? 'hour' : 'day';
    const p = [String(days)];
    const [
      kpi,
      prev,
      series,
      byWorkflow,
      byNode,
      triggers,
      failures,
      dlq,
      workflows,
      queue,
      workers,
    ] = await Promise.all([
      pool.query(
        `select count(*)::int as runs,
                count(*) filter (where status='succeeded')::int as succeeded,
                count(*) filter (where status='failed')::int as failed,
                coalesce(percentile_cont(0.5) within group (order by duration_ms) filter (where status='succeeded'), 0)::int as p50,
                coalesce(percentile_cont(0.95) within group (order by duration_ms) filter (where status='succeeded'), 0)::int as p95
           from runs where created_at > now() - ($1 || ' days')::interval`,
        p,
      ),
      pool.query(
        `select count(*)::int as runs, count(*) filter (where status='failed')::int as failed,
                count(*) filter (where status='succeeded')::int as succeeded
           from runs where created_at > now() - ($1 || ' days')::interval * 2 and created_at <= now() - ($1 || ' days')::interval`,
        p,
      ),
      pool.query(
        `select b as at,
                count(r.id) filter (where r.status='succeeded')::int as succeeded,
                count(r.id) filter (where r.status='failed')::int as failed,
                count(r.id) filter (where r.trigger='replay')::int as replayed,
                coalesce(percentile_cont(0.5) within group (order by r.duration_ms) filter (where r.status='succeeded'), 0)::int as "p50Ms"
           from generate_series(date_trunc('${bucket}', now() - ($1 || ' days')::interval) + interval '1 ${bucket}', date_trunc('${bucket}', now()), interval '1 ${bucket}') b
           left join runs r on r.created_at >= b and r.created_at < b + interval '1 ${bucket}'
          group by b order by b`,
        p,
      ),
      pool.query(
        `select w.id, w.name, count(r.id)::int as runs,
                count(r.id) filter (where r.status='failed')::int as failed,
                coalesce(percentile_cont(0.95) within group (order by r.duration_ms), 0)::int as p95
           from workflows w join runs r on r.workflow_id = w.id and r.created_at > now() - ($1 || ' days')::interval
          group by w.id order by runs desc limit 6`,
        p,
      ),
      pool.query(
        `select s.node_type as type, count(*)::int as executions,
                count(*) filter (where s.status='failed')::int as failed,
                sum(greatest(s.attempt - 1, 0))::int as retries,
                coalesce(avg(s.duration_ms) filter (where s.status='succeeded'), 0)::int as "avgMs"
           from steps s join runs r on r.id = s.run_id
          where r.created_at > now() - ($1 || ' days')::interval and s.status <> 'skipped'
          group by s.node_type order by executions desc`,
        p,
      ),
      pool.query(
        `select trigger, count(*)::int as runs from runs where created_at > now() - ($1 || ' days')::interval group by trigger`,
        p,
      ),
      pool.query(
        `select r.id, r.created_at as "createdAt", r.error, w.name as "workflowName"
           from runs r join workflows w on w.id = r.workflow_id
          where r.status = 'failed' order by r.created_at desc limit 5`,
      ),
      pool.query(`select count(*)::int as open from dead_letters where status = 'open'`),
      pool.query(
        `select count(*) filter (where status='active')::int as active, count(*)::int as total from workflows`,
      ),
      queueDepth(),
      pool.query(
        `select id, hostname, concurrency, runs_processed as "runsProcessed", last_heartbeat_at as "lastHeartbeatAt", started_at as "startedAt"
           from workers where stopped_at is null and last_heartbeat_at > now() - interval '30 seconds' order by started_at`,
      ),
    ]);
    const k = kpi.rows[0];
    const pr = prev.rows[0];
    const retries = byNode.rows.reduce((s, r) => s + Number(r.retries), 0);
    return {
      days,
      bucket,
      kpis: {
        runs: k.runs,
        runsPrev: pr.runs,
        successRate: k.runs ? k.succeeded / Math.max(1, k.succeeded + k.failed) : 1,
        successRatePrev: pr.runs ? pr.succeeded / Math.max(1, pr.succeeded + pr.failed) : 1,
        failed: k.failed,
        p50Ms: k.p50,
        p95Ms: k.p95,
        retries,
        openDeadLetters: dlq.rows[0].open,
        activeWorkflows: workflows.rows[0].active,
        totalWorkflows: workflows.rows[0].total,
      },
      queue,
      series: series.rows,
      byWorkflow: byWorkflow.rows,
      byNode: byNode.rows,
      triggers: triggers.rows,
      recentFailures: failures.rows,
      workers: workers.rows,
    };
  });
}
