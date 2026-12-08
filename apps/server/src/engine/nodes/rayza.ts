import { toText } from '@rayza-flow/core';
import { NodeError, type NodeContext, type NodeExecutor } from '../types.js';
import { httpCall, parseJsonParam } from './http.js';

/**
 * Connectors for the two sibling products. Both are plain HTTP clients over
 * their public APIs (no shared database), so they get the same retry,
 * timeout, SSRF and idempotency behaviour as the generic HTTP node.
 */

function base(url: string | undefined): string {
  if (!url) throw new NodeError('Connection has no base URL', false, 'bad_credential');
  return url.replace(/\/+$/, '');
}

export const crmNode: NodeExecutor = async (ctx) => {
  const cred = await ctx.credential(ctx.params.credential, ['rayza_crm']);
  if (!cred) throw new NodeError('Pick a RAYZA CRM connection', false, 'no_credential');
  const root = `${base(cred.data.baseUrl)}/api/v1/crm`;
  const headers = { authorization: `Bearer ${cred.data.token ?? ''}` };
  const action = String(ctx.params.action ?? 'find_contact');
  const call = (method: string, path: string, body?: unknown) =>
    httpCall(ctx, { method, url: `${root}${path}`, headers, body }, { allowPrivate: true });

  switch (action) {
    case 'find_contact': {
      const email = toText(ctx.params.email).trim();
      if (!email) throw new NodeError('Email is required', false);
      const res = await call('GET', `/contacts?q=${encodeURIComponent(email)}&limit=5`);
      const list = Array.isArray(res.body) ? (res.body as Record<string, unknown>[]) : [];
      const match = list.find((c) => toText(c.email).toLowerCase() === email.toLowerCase()) ?? null;
      return { output: { found: Boolean(match), contact: match } };
    }
    case 'update_contact':
      return {
        output: (
          await call('PATCH', `/contacts/${id(ctx.params.contactId)}`, ctx.params.fields ?? {})
        ).body,
      };
    case 'score_contact':
      return { output: (await call('POST', `/contacts/${id(ctx.params.contactId)}/score`)).body };
    case 'move_deal':
      return {
        output: (
          await call('PATCH', `/deals/${id(ctx.params.dealId)}`, {
            stage: toText(ctx.params.stage),
          })
        ).body,
      };
    case 'sync_orders': {
      const orders = parseJsonParam(ctx.params.orders, 'Orders');
      if (!Array.isArray(orders)) throw new NodeError('Orders must be a JSON array', false);
      return { output: (await call('PUT', '/orders', orders)).body };
    }
    default:
      throw new NodeError(`Unknown CRM action ${action}`, false);
  }
};

function id(v: unknown): string {
  const s = toText(v).trim();
  if (!/^[A-Za-z0-9-]{1,64}$/.test(s)) throw new NodeError(`Invalid id "${s}"`, false, 'bad_id');
  return s;
}

/** RAYZA ERP accepts Bearer tokens for server-to-server calls (no CSRF on that path). */
async function erpToken(
  ctx: NodeContext,
  root: string,
  data: Record<string, string>,
): Promise<string> {
  if (data.token) return data.token;
  const res = await ctx.services.fetch(`${root}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: data.email, password: data.password }),
    signal: ctx.signal,
  });
  if (!res.ok)
    throw new NodeError(`ERP login failed (${res.status})`, res.status >= 500, 'erp_login');
  const cookie = res.headers.getSetCookie?.().find((c) => c.startsWith('rayza_at='));
  const tokenValue = cookie?.split(';')[0]?.slice('rayza_at='.length);
  if (!tokenValue) throw new NodeError('ERP login returned no access token', false, 'erp_login');
  return tokenValue;
}

export const erpNode: NodeExecutor = async (ctx) => {
  const cred = await ctx.credential(ctx.params.credential, ['rayza_erp']);
  if (!cred) throw new NodeError('Pick a RAYZA ERP connection', false, 'no_credential');
  const root = `${base(cred.data.baseUrl)}/api/v1`;
  const token = await erpToken(ctx, root, cred.data);
  const headers = { authorization: `Bearer ${token}` };
  const call = (method: string, path: string, body?: unknown) =>
    httpCall(ctx, { method, url: `${root}${path}`, headers, body }, { allowPrivate: true });
  const action = String(ctx.params.action ?? 'stock_lookup');

  switch (action) {
    case 'stock_lookup': {
      const search = toText(ctx.params.search).trim();
      const res = await call(
        'GET',
        `/stock?limit=200${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      );
      const items = extractItems(res.body);
      const low = items.filter(
        (i) =>
          Number(i.available ?? i.onHand ?? 0) <= Number(i.reorderLevel ?? i.reorderPoint ?? 0),
      );
      return { output: { count: items.length, low, items: items.slice(0, 50) } };
    }
    case 'create_customer':
      return {
        output: (await call('POST', '/customers', parseJsonParam(ctx.params.customer, 'Customer')))
          .body,
      };
    case 'create_quotation':
      return {
        output: (
          await call('POST', '/quotations', parseJsonParam(ctx.params.quotation, 'Quotation'))
        ).body,
      };
    case 'list_receivables': {
      const res = await call('GET', '/receivables');
      const rows = extractItems(res.body);
      const overdue = rows.filter(
        (r) => Number(r.overdue ?? r.daysOverdue ?? 0) > 0 || r.bucket !== 'current',
      );
      return {
        output: {
          overdue,
          total: overdue.reduce((s, r) => s + Number(r.balance ?? r.amount ?? 0), 0),
        },
      };
    }
    default:
      throw new NodeError(`Unknown ERP action ${action}`, false);
  }
};

function extractItems(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body as Record<string, unknown>[];
  if (body && typeof body === 'object') {
    for (const k of ['items', 'data', 'rows', 'customers']) {
      const v = (body as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v as Record<string, unknown>[];
    }
  }
  return [];
}
