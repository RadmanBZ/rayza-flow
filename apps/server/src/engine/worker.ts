import os from 'node:os';
import type pg from 'pg';
import { eq, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, pool, schema } from '../db/client.js';
import { token } from '../lib/crypto.js';
import { processRun } from './engine.js';
import { CHANNEL } from './events.js';
import { createLlm } from './llm.js';
import { DbMailer } from './mailer.js';
import { claimRun } from './queue.js';
import { fireDueSchedules } from './scheduler.js';
import type { Services } from './types.js';

export interface WorkerHandle {
  id: string;
  stop(): Promise<void>;
}

export interface WorkerOptions {
  concurrency?: number;
  pollMs?: number;
  services?: Partial<Services>;
  log?: Pick<Console, 'info' | 'error'>;
  /** Disable the scheduler loop (tests drive it directly). */
  scheduler?: boolean;
}

/**
 * A worker is N claim loops plus a scheduler tick and a heartbeat. Loops sleep
 * on LISTEN/NOTIFY with a polling fallback, so new runs start in milliseconds
 * without hammering the database.
 */
export async function startWorker(opts: WorkerOptions = {}): Promise<WorkerHandle> {
  const id = `${os.hostname()}-${process.pid}-${token(4)}`;
  const concurrency = opts.concurrency ?? config.WORKER_CONCURRENCY;
  const pollMs = opts.pollMs ?? config.WORKER_POLL_MS;
  const log = opts.log ?? console;
  const services: Services = {
    llm: createLlm(),
    mailer: new DbMailer(),
    fetch: globalThis.fetch,
    ...opts.services,
  };
  const shutdown = new AbortController();
  let processed = 0;

  await db
    .insert(schema.workers)
    .values({ id, hostname: os.hostname(), pid: process.pid, concurrency, version: '1.0.0' });

  const waiters = new Set<() => void>();
  const wakeAll = () => {
    for (const w of waiters) w();
    waiters.clear();
  };
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(done, ms);
      function done() {
        clearTimeout(t);
        waiters.delete(done);
        resolve();
      }
      waiters.add(done);
    });

  let listener: pg.PoolClient | null = null;
  try {
    listener = await pool.connect();
    await listener.query(`listen ${CHANNEL}`);
    listener.on('notification', (msg) => {
      if (msg.payload?.includes('"queue"')) wakeAll();
    });
  } catch (e) {
    log.error('LISTEN failed, polling only', e);
  }

  const loop = async (slot: number) => {
    while (!shutdown.signal.aborted) {
      try {
        const run = await claimRun(id, config.LEASE_MS);
        if (!run) {
          await sleep(pollMs);
          continue;
        }
        await processRun(run, { workerId: id, services, shutdown: shutdown.signal });
        processed++;
      } catch (e) {
        log.error(`worker slot ${slot} error`, e);
        await sleep(pollMs);
      }
    }
  };

  const loops = Array.from({ length: concurrency }, (_, i) => loop(i));
  const timers: NodeJS.Timeout[] = [];
  timers.push(
    setInterval(() => {
      db.update(schema.workers)
        .set({ lastHeartbeatAt: new Date(), runsProcessed: processed })
        .where(eq(schema.workers.id, id))
        .catch(() => undefined);
    }, 5000),
  );
  if (opts.scheduler !== false) {
    timers.push(
      setInterval(() => {
        fireDueSchedules().catch((e) => log.error('scheduler', e));
      }, 5000),
    );
  }
  log.info(`worker ${id} started with ${concurrency} slots`);

  return {
    id,
    async stop() {
      shutdown.abort();
      wakeAll();
      timers.forEach(clearInterval);
      await Promise.race([Promise.all(loops), new Promise((r) => setTimeout(r, 20_000))]);
      if (listener) {
        await listener.query(`unlisten ${CHANNEL}`).catch(() => undefined);
        listener.release();
      }
      await db
        .update(schema.workers)
        .set({ stoppedAt: new Date(), runsProcessed: processed, lastHeartbeatAt: sql`now()` })
        .where(eq(schema.workers.id, id));
    },
  };
}
