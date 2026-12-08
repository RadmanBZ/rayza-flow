import { config } from './config.js';
import { buildApp } from './app.js';
import { pool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { startWorker, type WorkerHandle } from './engine/worker.js';
import { closeStream } from './modules/stream.js';

/**
 * One binary, three roles: `api`, `worker`, or `all` (both, for local dev and
 * small installs). In production run them as separate processes and scale the
 * workers horizontally; they coordinate only through Postgres.
 */
async function main() {
  const mode = (process.argv[2] ?? 'all') as 'api' | 'worker' | 'all';
  if (process.env.MIGRATE_ON_START === 'true') await runMigrations();
  let worker: WorkerHandle | null = null;
  const app = mode === 'worker' ? null : await buildApp();
  if (app) await app.listen({ port: config.PORT, host: config.HOST });
  if (mode !== 'api') worker = await startWorker();

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`${signal} received, draining`);
    await app?.close();
    await closeStream();
    await worker?.stop();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
