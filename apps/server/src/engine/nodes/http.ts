import { toText } from '@rayza-flow/core';
import { assertSafeUrl } from '../../lib/ssrf.js';
import { NodeError, type NodeContext } from '../types.js';

const MAX_BODY = 256 * 1024;

export function parseJsonParam(value: unknown, label: string): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new NodeError(`${label} is not valid JSON after rendering`, false, 'bad_json');
  }
}

export function asRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, toText(val)]));
}

/** Shared HTTP helper used by the HTTP node and the RAYZA connectors. */
export async function httpCall(
  ctx: NodeContext,
  req: { method: string; url: string; headers?: Record<string, string>; body?: unknown },
  opts: { failOnStatus?: boolean; allowPrivate?: boolean } = {},
): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
  let url: URL;
  try {
    url = await assertSafeUrl(req.url, opts.allowPrivate);
  } catch (e) {
    throw new NodeError((e as Error).message, false, 'url_blocked');
  }
  const headers: Record<string, string> = {
    'user-agent': 'RAYZA-Flow/1.0',
    accept: 'application/json, text/plain;q=0.9, */*;q=0.5',
    // Same key on every retry of this step, so a well-behaved API applies it once.
    'idempotency-key': ctx.idempotencyKey,
    ...(req.headers ?? {}),
  };
  let body: string | undefined;
  if (req.body !== undefined && req.method !== 'GET') {
    body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    headers['content-type'] ??= 'application/json';
  }
  let res: Response;
  const started = Date.now();
  try {
    res = await ctx.services.fetch(url, {
      method: req.method,
      headers,
      body,
      signal: ctx.signal,
      redirect: 'manual',
    });
  } catch (e) {
    if (ctx.signal.aborted) throw new NodeError('Request timed out', true, 'timeout');
    throw new NodeError(`Network error: ${(e as Error).message}`, true, 'network');
  }
  const text = (await res.text()).slice(0, MAX_BODY);
  let parsed: unknown = text;
  if ((res.headers.get('content-type') ?? '').includes('json')) {
    try {
      parsed = JSON.parse(text);
    } catch {
      /* keep text */
    }
  }
  const out = {
    status: res.status,
    headers: Object.fromEntries(
      ['content-type', 'x-request-id', 'retry-after', 'location'].flatMap((h) =>
        res.headers.get(h) ? [[h, res.headers.get(h)!]] : [],
      ),
    ),
    body: parsed,
  };
  await ctx.log(
    'info',
    `${req.method} ${url.origin}${url.pathname} → ${res.status} in ${Date.now() - started} ms`,
  );
  if (opts.failOnStatus !== false && res.status >= 400) {
    const retryable = res.status >= 500 || res.status === 429 || res.status === 408;
    throw new NodeError(`HTTP ${res.status} from ${url.host}`, retryable, `http_${res.status}`, {
      status: res.status,
      body: toText(parsed).slice(0, 500),
    });
  }
  return out;
}
