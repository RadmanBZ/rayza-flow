import { CronExpressionParser } from 'cron-parser';
import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { announce, enqueueRun } from './queue.js';

export function nextFire(cron: string, timezone: string, after: Date = new Date()): Date {
  return CronExpressionParser.parse(cron, { currentDate: after, tz: timezone }).next().toDate();
}

export function upcoming(cron: string, timezone: string, count = 5, after = new Date()): Date[] {
  const it = CronExpressionParser.parse(cron, { currentDate: after, tz: timezone });
  return Array.from({ length: count }, () => it.next().toDate());
}

/**
 * Turn due schedules into runs. Safe to call from every worker at once:
 * rows are locked with SKIP LOCKED and each tick has a unique idempotency key
 * (`cron:<tick>`), so a tick produces exactly one run. Missed ticks while the
 * system was down collapse into a single catch-up run.
 */
export async function fireDueSchedules(now = new Date()): Promise<number> {
  const fired = await db.transaction(async (tx) => {
    const due = await tx
      .select({ s: schema.schedules, w: schema.workflows })
      .from(schema.schedules)
      .innerJoin(schema.workflows, eq(schema.workflows.id, schema.schedules.workflowId))
      .where(
        and(
          eq(schema.schedules.enabled, true),
          lte(schema.schedules.nextFireAt, now),
          eq(schema.workflows.status, 'active'),
        ),
      )
      .for('update', { of: schema.schedules, skipLocked: true })
      .limit(50);
    const runs = [];
    for (const { s, w } of due) {
      if (!w.publishedVersionId) continue;
      const tick = s.nextFireAt.toISOString();
      const { run, created } = await enqueueRun(
        {
          workflowId: w.id,
          versionId: w.publishedVersionId,
          trigger: 'cron',
          payload: {
            scheduledFor: tick,
            firedAt: now.toISOString(),
            cron: s.cron,
            timezone: s.timezone,
          },
          idempotencyKey: `cron:${tick}`,
        },
        tx,
      );
      if (created) runs.push(run);
      await tx
        .update(schema.schedules)
        .set({ lastFiredAt: now, nextFireAt: nextFire(s.cron, s.timezone, now) })
        .where(eq(schema.schedules.workflowId, s.workflowId));
    }
    return runs;
  });
  for (const run of fired) await announce(run);
  return fired.length;
}
