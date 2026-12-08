/**
 * Fire realistic, signed webhook traffic at every active webhook workflow so
 * the dashboard, live logs, retries and dead-letter queue have something to
 * show. usage: pnpm demo:traffic [count]
 */
import { triggerNode } from '@rayza-flow/core';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db, pool, schema } from '../db/client.js';
import { open } from '../lib/crypto.js';
import { signPayload } from '../modules/hooks.js';

const BASE = process.env.TRAFFIC_BASE ?? `http://localhost:${config.PORT}`;
const N = Number(process.argv[2] ?? 12);

const samples = [
  {
    name: 'Layla',
    email: 'layla@muscatlogistics.om',
    company: 'Muscat Logistics',
    message: 'Enterprise rollout next month, budget: 12000',
    budget: 12000,
  },
  {
    name: 'Omar',
    email: 'omar@gulfmarine.om',
    company: 'Gulf Marine Supply',
    message: 'Can we book a demo?',
    budget: null,
  },
  {
    name: 'Priya',
    email: 'priya@desertfoods.com',
    company: 'Desert Foods',
    message: 'Just browsing',
    budget: null,
  },
];

async function main() {
  const wfs = await db.select().from(schema.workflows).where(eq(schema.workflows.status, 'active'));
  let sent = 0;
  for (let i = 0; i < N; i++) {
    for (const wf of wfs) {
      if (!wf.publishedVersionId) continue;
      const [v] = await db
        .select()
        .from(schema.workflowVersions)
        .where(eq(schema.workflowVersions.id, wf.publishedVersionId));
      if (triggerNode(v!.graph)?.type !== 'trigger.webhook') continue;
      const s = samples[i % samples.length]!;
      const body = JSON.stringify({
        ...s,
        number: `SO-2026-${1100 + i}`,
        status: ['Confirmed', 'Delivered', 'Invoiced'][i % 3],
        total: 250 + i * 37,
        body:
          i % 2
            ? 'Our dashboard is down since morning, urgent'
            : 'Could you resend invoice INV-2026-0412?',
        invoice: `INV-2026-${700 + i}`,
        amount: 120 + i * 11,
        currency: 'OMR',
        customer: s.company,
      });
      const res = await fetch(`${BASE}/hooks/${wf.webhookPath}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-rayza-signature': signPayload(open(wf.webhookSecret), body),
          'idempotency-key': `traffic-${Date.now()}-${i}`,
        },
        body,
      });
      if (res.ok) sent++;
      else console.warn(wf.name, res.status, await res.text());
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  console.log(`sent ${sent} webhooks`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
