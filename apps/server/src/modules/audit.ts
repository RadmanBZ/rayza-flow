import { db, schema } from '../db/client.js';

export async function audit(
  actorId: string | null | undefined,
  action: string,
  target?: string | null,
  meta?: unknown,
): Promise<void> {
  await db
    .insert(schema.auditLog)
    .values({ actorId: actorId ?? null, action, target: target ?? null, meta: meta ?? null });
}
