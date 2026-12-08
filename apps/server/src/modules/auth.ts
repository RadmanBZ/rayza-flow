import argon2 from 'argon2';
import { loginSchema, type Role } from '@rayza-flow/core';
import { and, eq, gt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { sha256, token } from '../lib/crypto.js';
import { forbidden, HttpError } from '../lib/errors.js';
import { audit } from './audit.js';

export const SESSION_COOKIE = 'rf_session';
const SESSION_TTL_MS = 12 * 3600_000;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

// Verifying against a real hash keeps the unknown-email path as slow as a wrong password.
const DUMMY_HASH = argon2.hash('not-a-real-password-0000', { type: argon2.argon2id });

const cache = new Map<string, { user: AuthUser; until: number; expires: number }>();

async function loadSession(raw: string | undefined): Promise<AuthUser | null> {
  if (!raw) return null;
  const id = sha256(raw);
  const hit = cache.get(id);
  const now = Date.now();
  if (hit && hit.until > now && hit.expires > now) return hit.user;
  const [row] = await db
    .select({ user: schema.users, expiresAt: schema.sessions.expiresAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, id), gt(schema.sessions.expiresAt, new Date())));
  if (!row) {
    cache.delete(id);
    return null;
  }
  const user: AuthUser = {
    id: row.user.id,
    email: row.user.email,
    name: row.user.name,
    role: row.user.role,
  };
  // Short cache: a role change or logout takes effect within 10 seconds.
  cache.set(id, { user, until: now + 10_000, expires: row.expiresAt.getTime() });
  return user;
}

export function requireRole(min: Role) {
  return async (req: FastifyRequest) => {
    const user = await loadSession(req.cookies[SESSION_COOKIE]);
    if (!user) throw new HttpError(401, 'Sign in to continue', 'unauthenticated');
    if (RANK[user.role] < RANK[min]) throw forbidden(`Requires the ${min} role`);
    req.user = user;
  };
}

function setCookie(reply: FastifyReply, value: string, expires: Date) {
  reply.setCookie(SESSION_COOKIE, value, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
    expires,
  });
}

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = loginSchema.parse(req.body);
      const [user] = await db.select().from(schema.users).where(eq(schema.users.email, body.email));
      if (!user) {
        await argon2.verify(await DUMMY_HASH, body.password).catch(() => false);
        throw new HttpError(401, 'Email or password is incorrect', 'bad_credentials');
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        throw new HttpError(423, 'Too many failed attempts. Try again in a few minutes.', 'locked');
      }
      const ok = await argon2.verify(user.passwordHash, body.password);
      if (!ok) {
        const failed = user.failedLogins + 1;
        await db
          .update(schema.users)
          .set({
            failedLogins: failed >= LOCK_AFTER ? 0 : failed,
            lockedUntil: failed >= LOCK_AFTER ? new Date(Date.now() + LOCK_MS) : null,
          })
          .where(eq(schema.users.id, user.id));
        await audit(user.id, 'auth.login_failed', user.email);
        throw new HttpError(401, 'Email or password is incorrect', 'bad_credentials');
      }
      const raw = token();
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
      await db.insert(schema.sessions).values({
        id: sha256(raw),
        userId: user.id,
        expiresAt,
        ip: req.ip,
        userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200),
      });
      await db
        .update(schema.users)
        .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
        .where(eq(schema.users.id, user.id));
      await audit(user.id, 'auth.login', user.email);
      setCookie(reply, raw, expiresAt);
      return { id: user.id, email: user.email, name: user.name, role: user.role };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    const raw = req.cookies[SESSION_COOKIE];
    if (raw) {
      cache.delete(sha256(raw));
      await db.delete(schema.sessions).where(eq(schema.sessions.id, sha256(raw)));
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireRole('viewer') }, async (req) => req.user);
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}
