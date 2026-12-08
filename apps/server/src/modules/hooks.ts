import { triggerNode } from '@rayza-flow/core';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { db, schema } from '../db/client.js';
import { logEvent } from '../engine/events.js';
import { announce, enqueueRun } from '../engine/queue.js';
import { hmacHex, open, safeEqual } from '../lib/crypto.js';
import { HttpError, notFound } from '../lib/errors.js';

const TOLERANCE_S = 300;

/**
 * `X-Rayza-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`
 * The timestamp is signed too, so a captured request cannot be replayed later.
 */
export function verifySignature(
  header: string | undefined,
  secret: string,
  raw: Buffer,
  now = Date.now(),
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => p.trim().split('=') as [string, string]),
  );
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(now / 1000 - t) > TOLERANCE_S) return false;
  return safeEqual(hmacHex(secret, Buffer.concat([Buffer.from(`${t}.`), raw])), parts.v1);
}

export function signPayload(
  secret: string,
  raw: string,
  t = Math.floor(Date.now() / 1000),
): string {
  return `t=${t},v1=${hmacHex(secret, `${t}.${raw}`)}`;
}

export async function hookRoutes(app: FastifyInstance) {
  const handler = async (
    req: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    const { path } = req.params as { path: string };
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(path)) throw notFound('Webhook');
    const [wf] = await db
      .select()
      .from(schema.workflows)
      .where(eq(schema.workflows.webhookPath, path));
    if (!wf || !wf.publishedVersionId) throw notFound('Webhook');
    const [version] = await db
      .select()
      .from(schema.workflowVersions)
      .where(eq(schema.workflowVersions.id, wf.publishedVersionId));
    const trigger = version && triggerNode(version.graph);
    if (trigger?.type !== 'trigger.webhook') throw notFound('Webhook');
    if (wf.status !== 'active') throw new HttpError(409, 'Workflow is paused', 'paused');

    const raw = (req as { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    if (
      trigger.params.requireSignature &&
      !verifySignature(
        req.headers['x-rayza-signature'] as string | undefined,
        open(wf.webhookSecret),
        raw,
      )
    ) {
      throw new HttpError(401, 'Invalid or missing X-Rayza-Signature', 'bad_signature');
    }
    const key = req.headers['idempotency-key'];
    if (key !== undefined && (typeof key !== 'string' || key.length === 0 || key.length > 200)) {
      throw new HttpError(
        400,
        'Idempotency-Key must be 1 to 200 characters',
        'bad_idempotency_key',
      );
    }
    const payload =
      req.body && typeof req.body === 'object' ? req.body : { body: req.body ?? null };
    const { run, created } = await enqueueRun({
      workflowId: wf.id,
      versionId: wf.publishedVersionId,
      trigger: 'webhook',
      payload,
      idempotencyKey: key ? `hook:${key}` : null,
    });
    if (created) {
      await announce(run);
      await logEvent(run.id, 'debug', `Webhook from ${req.ip}`, trigger.id, {
        contentType: req.headers['content-type'] ?? null,
        bytes: raw.length,
      });
    }
    return reply.status(created ? 202 : 200).send({ runId: run.id, deduplicated: !created });
  };

  app.post(
    '/hooks/:path',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    handler,
  );
  app.put('/hooks/:path', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, handler);
}
