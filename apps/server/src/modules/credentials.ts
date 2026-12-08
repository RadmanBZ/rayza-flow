import { credentialCreateSchema, type CredentialType } from '@rayza-flow/core';
import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { seal } from '../lib/crypto.js';
import { badRequest, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { requireRole } from './auth.js';

/** Fields that are safe to show back in the UI; everything else is sealed. */
const PUBLIC_FIELDS: Record<CredentialType, string[]> = {
  http_bearer: [],
  http_header: ['name'],
  rayza_crm: ['baseUrl'],
  rayza_erp: ['baseUrl', 'email'],
  smtp: [],
  gemini: [],
};

const REQUIRED: Record<CredentialType, string[]> = {
  http_bearer: ['token'],
  http_header: ['name', 'value'],
  rayza_crm: ['baseUrl', 'token'],
  rayza_erp: ['baseUrl'],
  smtp: ['url'],
  gemini: ['apiKey'],
};

export async function createCredential(
  input: z.infer<typeof credentialCreateSchema>,
  userId: string | null,
) {
  for (const f of REQUIRED[input.type]) if (!input.data[f]) throw badRequest(`${f} is required`);
  if (
    input.type === 'rayza_erp' &&
    !input.data.token &&
    !(input.data.email && input.data.password)
  ) {
    throw badRequest('Provide a token or a service account email and password');
  }
  const publicData: Record<string, string> = {};
  const secret: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.data))
    (PUBLIC_FIELDS[input.type].includes(k) ? publicData : secret)[k] = v;
  const [row] = await db
    .insert(schema.credentials)
    .values({
      name: input.name,
      type: input.type,
      publicData,
      secret: seal(JSON.stringify(secret)),
      createdBy: userId,
    })
    .returning();
  return row!;
}

export async function credentialRoutes(app: FastifyInstance) {
  app.get('/api/credentials', { preHandler: requireRole('viewer') }, async () => {
    const rows = await db
      .select({
        id: schema.credentials.id,
        name: schema.credentials.name,
        type: schema.credentials.type,
        publicData: schema.credentials.publicData,
        createdAt: schema.credentials.createdAt,
        lastUsedAt: schema.credentials.lastUsedAt,
        usedBy: sql<number>`(select count(*)::int from workflows w where w.draft_graph::text like '%' || ${schema.credentials.id}::text || '%')`,
      })
      .from(schema.credentials)
      .orderBy(desc(schema.credentials.createdAt));
    return rows;
  });

  app.post('/api/credentials', { preHandler: requireRole('owner') }, async (req, reply) => {
    const body = credentialCreateSchema.parse(req.body);
    const row = await createCredential(body, req.user!.id);
    await audit(req.user!.id, 'credential.create', row.id, { type: row.type });
    return reply.status(201).send({ id: row.id });
  });

  app.delete('/api/credentials/:id', { preHandler: requireRole('owner') }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const rows = await db
      .delete(schema.credentials)
      .where(eq(schema.credentials.id, id))
      .returning({ id: schema.credentials.id });
    if (!rows[0]) throw notFound('Credential');
    await audit(req.user!.id, 'credential.delete', id);
    return { ok: true };
  });
}
