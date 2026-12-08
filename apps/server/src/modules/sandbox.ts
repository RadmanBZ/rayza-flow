import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

/**
 * Local test endpoints so templates and the retry/DLQ machinery can be
 * demonstrated without outside services. Disabled in production.
 *
 *   /sandbox/flaky?fails=2&status=503&p=1   fails N times per Idempotency-Key (for a share p of keys), then succeeds
 *   /sandbox/crm/api/v1/crm/...         minimal RAYZA CRM emulator
 *   /sandbox/erp/api/v1/...             minimal RAYZA ERP emulator
 */
const attempts = new Map<string, number>();

const contacts = [
  {
    id: '7d1c2a5e-0000-4000-8000-000000000001',
    name: 'Layla Al Harthy',
    email: 'layla@muscatlogistics.om',
    score: 82,
    stage: 'qualified',
  },
  {
    id: '7d1c2a5e-0000-4000-8000-000000000002',
    name: 'Omar Al Balushi',
    email: 'omar@gulfmarine.om',
    score: 64,
    stage: 'lead',
  },
  {
    id: '7d1c2a5e-0000-4000-8000-000000000003',
    name: 'Priya Nair',
    email: 'priya@desertfoods.com',
    score: 47,
    stage: 'lead',
  },
];
const stock = [
  {
    sku: 'BRG-6204',
    name: 'Ball bearing 6204-2RS',
    available: 14,
    reorderLevel: 40,
    warehouse: 'Muscat Central',
  },
  {
    sku: 'OIL-15W40-5L',
    name: 'Engine oil 15W-40 5L',
    available: 220,
    reorderLevel: 80,
    warehouse: 'Muscat Central',
  },
  {
    sku: 'FLT-AIR-220',
    name: 'Air filter AF-220',
    available: 9,
    reorderLevel: 25,
    warehouse: 'Sohar',
  },
  {
    sku: 'TYR-2055516',
    name: 'Tyre 205/55 R16',
    available: 64,
    reorderLevel: 30,
    warehouse: 'Sohar',
  },
  {
    sku: 'BAT-12V-70',
    name: 'Battery 12V 70Ah',
    available: 6,
    reorderLevel: 12,
    warehouse: 'Salalah',
  },
];

export async function sandboxRoutes(app: FastifyInstance) {
  app.all('/sandbox/flaky', async (req, reply) => {
    const q = z
      .object({
        fails: z.coerce.number().int().min(0).max(50).default(2),
        status: z.coerce.number().int().min(400).max(599).default(503),
        p: z.coerce.number().min(0).max(1).default(1),
      })
      .parse(req.query);
    const key = String(req.headers['idempotency-key'] ?? req.ip);
    // `p`: share of keys that misbehave at all (stable per key), so some runs heal and some dead-letter.
    const bad = createHash('sha1').update(key).digest()[0]! / 255 < q.p;
    if (!bad) return { ok: true, attempt: 1, echo: req.body ?? null };
    const n = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, n);
    if (attempts.size > 10_000) attempts.clear();
    if (n <= q.fails)
      return reply.status(q.status).send({ error: 'temporarily unavailable', attempt: n });
    return { ok: true, attempt: n, echo: req.body ?? null };
  });

  app.all('/sandbox/echo', async (req) => ({
    method: req.method,
    query: req.query,
    body: req.body ?? null,
    idempotencyKey: req.headers['idempotency-key'] ?? null,
  }));

  app.get('/sandbox/status/:code', async (req, reply) => {
    const { code } = z
      .object({ code: z.coerce.number().int().min(200).max(599) })
      .parse(req.params);
    return reply.status(code).send({ status: code });
  });

  // RAYZA CRM emulator
  app.get('/sandbox/crm/api/v1/crm/contacts', async (req) => {
    const q = String((req.query as { q?: string }).q ?? '').toLowerCase();
    return contacts.filter((c) => !q || c.email.includes(q) || c.name.toLowerCase().includes(q));
  });
  app.patch('/sandbox/crm/api/v1/crm/contacts/:id', async (req) => ({
    ...contacts.find((c) => c.id === (req.params as { id: string }).id),
    ...(req.body as object),
  }));
  app.post('/sandbox/crm/api/v1/crm/contacts/:id/score', async (req) => ({
    ...contacts.find((c) => c.id === (req.params as { id: string }).id),
    score: 91,
  }));
  app.patch('/sandbox/crm/api/v1/crm/deals/:id', async (req) => ({
    id: (req.params as { id: string }).id,
    ...(req.body as object),
  }));
  app.put('/sandbox/crm/api/v1/crm/orders', async (req) => ({
    upserted: Array.isArray(req.body) ? req.body.length : 0,
  }));

  // RAYZA ERP emulator
  app.post('/sandbox/erp/api/v1/auth/login', async (_req, reply) => {
    reply.header('set-cookie', 'rayza_at=sandbox-token; Path=/api; HttpOnly');
    return { ok: true };
  });
  app.get('/sandbox/erp/api/v1/stock', async (req) => {
    const s = String((req.query as { search?: string }).search ?? '').toLowerCase();
    return {
      items: stock.filter(
        (i) => !s || i.sku.toLowerCase().includes(s) || i.name.toLowerCase().includes(s),
      ),
    };
  });
  app.get('/sandbox/erp/api/v1/receivables', async () => ({
    items: [
      { customer: 'Al Noor Trading LLC', balance: 1840.5, daysOverdue: 34, bucket: '31-60' },
      { customer: 'Seeb Auto Parts', balance: 612.25, daysOverdue: 12, bucket: '1-30' },
      { customer: 'Nizwa Fleet Services', balance: 0, daysOverdue: 0, bucket: 'current' },
    ],
  }));
  app.post('/sandbox/erp/api/v1/customers', async (req) => ({
    id: crypto.randomUUID(),
    ...(req.body as object),
  }));
  app.post('/sandbox/erp/api/v1/quotations', async (req) => ({
    id: crypto.randomUUID(),
    number: 'QT-2026-0148',
    ...(req.body as object),
  }));
}
