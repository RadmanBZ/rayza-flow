import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './lib/errors.js';
import { authRoutes } from './modules/auth.js';
import { credentialRoutes } from './modules/credentials.js';
import { dashboardRoutes } from './modules/dashboard.js';
import { deadLetterRoutes } from './modules/dead-letters.js';
import { hookRoutes } from './modules/hooks.js';
import { opsRoutes } from './modules/ops.js';
import { runRoutes } from './modules/runs.js';
import { sandboxRoutes } from './modules/sandbox.js';
import { streamRoutes } from './modules/stream.js';
import { workflowRoutes } from './modules/workflows.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function buildApp(
  opts: { logger?: boolean; sandbox?: boolean } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : {
            level: config.LOG_LEVEL,
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'req.headers["x-rayza-signature"]',
              'res.headers["set-cookie"]',
            ],
          },
    bodyLimit: 1024 * 1024,
    trustProxy: true,
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        // Only force HTTPS subresources when the deployment is actually served over HTTPS.
        upgradeInsecureRequests: config.cookieSecure ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(rateLimit, { global: false });

  // Keep the raw body for webhook HMAC verification.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    (req as { rawBody?: Buffer }).rawBody = body as Buffer;
    if ((body as Buffer).length === 0) return done(null, {});
    try {
      done(null, JSON.parse((body as Buffer).toString('utf8')));
    } catch {
      done(new HttpError(400, 'Body is not valid JSON', 'bad_json'), undefined);
    }
  });

  /**
   * CSRF for the cookie-authenticated API: browsers will not send a custom
   * header cross-site without a CORS preflight, which this API never grants,
   * and any Origin that is sent must be our own.
   */
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/') || SAFE.has(req.method)) return;
    const origin = req.headers.origin;
    if (origin && origin !== config.APP_ORIGIN)
      throw new HttpError(403, 'Cross-origin request blocked', 'csrf');
    if (req.headers['x-rayza-csrf'] !== '1')
      throw new HttpError(403, 'Missing CSRF header', 'csrf');
  });

  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .type('application/problem+json')
        .send({
          type: 'about:blank',
          title: 'Invalid request',
          status: 400,
          code: 'validation',
          issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
    }
    const e = err as Error & { statusCode?: number; status?: number; code?: string };
    const status = err instanceof HttpError ? err.status : (e.statusCode ?? 500);
    if (status >= 500) req.log.error({ err }, 'request failed');
    return reply
      .status(status)
      .type('application/problem+json')
      .send({
        type: 'about:blank',
        title: status >= 500 ? 'Internal error' : e.message,
        status,
        code:
          err instanceof HttpError
            ? err.code
            : status === 429
              ? 'rate_limited'
              : (e.code ?? 'error'),
        ...(err instanceof HttpError && err.details ? { details: err.details } : {}),
        requestId: req.id,
      });
  });

  app.get('/health/live', async () => ({ ok: true }));
  app.get('/health/ready', async () => {
    const { pool } = await import('./db/client.js');
    await pool.query('select 1');
    return { ok: true };
  });

  await app.register(authRoutes);
  await app.register(workflowRoutes);
  await app.register(runRoutes);
  await app.register(deadLetterRoutes);
  await app.register(credentialRoutes);
  await app.register(dashboardRoutes);
  await app.register(opsRoutes);
  await app.register(streamRoutes);
  await app.register(hookRoutes);
  if (opts.sandbox ?? config.NODE_ENV !== 'production') await app.register(sandboxRoutes);

  const webDist = config.WEB_DIST ? path.resolve(config.WEB_DIST) : null;
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false, maxAge: '1h' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/hooks/')) {
        return reply.header('cache-control', 'no-cache').sendFile('index.html');
      }
      return reply.status(404).send({ title: 'Not found', status: 404, code: 'not_found' });
    });
  }
  return app;
}
