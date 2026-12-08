import { and, asc, eq, gt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { db, pool, schema } from '../db/client.js';
import { CHANNEL, type FlowNotice } from '../engine/events.js';
import { requireRole } from './auth.js';

type Listener = (n: FlowNotice) => void;
const listeners = new Set<Listener>();
let client: pg.PoolClient | null = null;
let connecting: Promise<void> | null = null;

/** One LISTEN connection per API process, fanned out to every SSE client. */
async function ensureListening(): Promise<void> {
  if (client) return;
  connecting ??= (async () => {
    const c = await pool.connect();
    c.on('notification', (msg) => {
      if (!msg.payload) return;
      let n: FlowNotice;
      try {
        n = JSON.parse(msg.payload) as FlowNotice;
      } catch {
        return;
      }
      for (const l of listeners) l(n);
    });
    c.on('error', () => {
      client = null;
      connecting = null;
    });
    await c.query(`listen ${CHANNEL}`);
    client = c;
  })();
  await connecting;
}

export async function closeStream(): Promise<void> {
  if (client) {
    await client.query(`unlisten ${CHANNEL}`).catch(() => undefined);
    client.release();
    client = null;
    connecting = null;
  }
}

function open(req: FastifyRequest, reply: FastifyReply) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  const send = (event: string, data: unknown, id?: number) => {
    res.write(
      `${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    );
  };
  const cleanup: (() => void)[] = [() => clearInterval(ping)];
  req.raw.on('close', () => cleanup.forEach((f) => f()));
  return { send, onClose: (f: () => void) => cleanup.push(f) };
}

export async function streamRoutes(app: FastifyInstance) {
  /** Global feed of run status changes for the dashboard and lists. */
  app.get('/api/stream', { preHandler: requireRole('viewer') }, async (req, reply) => {
    await ensureListening();
    const s = open(req, reply);
    const l: Listener = (n) => {
      if (n.t === 'run') s.send('run', n);
    };
    listeners.add(l);
    s.onClose(() => listeners.delete(l));
  });

  /** Live log of one run. Resumes from Last-Event-ID after a reconnect. */
  app.get('/api/runs/:id/stream', { preHandler: requireRole('viewer') }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const q = z.object({ after: z.coerce.number().int().default(0) }).parse(req.query);
    let last = Number(req.headers['last-event-id'] ?? q.after) || 0;
    await ensureListening();
    const s = open(req, reply);
    let busy = false;
    let again = false;
    const flush = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          const rows = await db
            .select()
            .from(schema.runEvents)
            .where(and(eq(schema.runEvents.runId, id), gt(schema.runEvents.id, last)))
            .orderBy(asc(schema.runEvents.id))
            .limit(500);
          for (const r of rows) {
            s.send('log', r, r.id);
            last = r.id;
          }
        } while (again);
      } finally {
        busy = false;
      }
    };
    const l: Listener = (n) => {
      if (n.t === 'event' && n.runId === id) void flush();
      if (n.t === 'run' && n.runId === id) s.send('status', { status: n.status });
    };
    listeners.add(l);
    s.onClose(() => listeners.delete(l));
    await flush();
  });
}
