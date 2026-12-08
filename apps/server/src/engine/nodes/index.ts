import { toText } from '@rayza-flow/core';
import { NodeError, type NodeExecutor, type NodeResult } from '../types.js';
import { asRecord, httpCall, parseJsonParam } from './http.js';
import { crmNode, erpNode } from './rayza.js';

const http: NodeExecutor = async (ctx) => {
  const p = ctx.params;
  const method = String(p.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
    throw new NodeError(`Unsupported method ${method}`, false);
  const headers = asRecord(p.headers);
  const cred = await ctx.credential(p.credential, ['http_bearer', 'http_header']);
  if (cred?.type === 'http_bearer') headers.authorization = `Bearer ${cred.data.token}`;
  if (cred?.type === 'http_header' && cred.data.name)
    headers[cred.data.name.toLowerCase()] = cred.data.value ?? '';
  const res = await httpCall(
    ctx,
    { method, url: toText(p.url), headers, body: parseJsonParam(p.body, 'Body') },
    { failOnStatus: p.failOnStatus !== false },
  );
  return { output: res };
};

const gemini: NodeExecutor = async (ctx) => {
  const p = ctx.params;
  const cred = await ctx.credential(p.credential, ['gemini']);
  const res = await ctx.services.llm.generate({
    model: String(p.model ?? 'gemini-2.5-flash'),
    system: p.system ? toText(p.system) : undefined,
    prompt: toText(p.prompt),
    json: p.mode === 'json',
    apiKey: cred?.data.apiKey,
    signal: ctx.signal,
  });
  await ctx.log(
    'info',
    `${res.provider} ${String(p.model ?? 'gemini-2.5-flash')}: ${res.usage.inputTokens} in / ${res.usage.outputTokens} out tokens`,
  );
  const output =
    p.mode === 'json' && res.json && typeof res.json === 'object'
      ? { ...(res.json as object), _usage: res.usage }
      : { text: res.text, _usage: res.usage };
  return { output };
};

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const email: NodeExecutor = async (ctx) => {
  const to = toText(ctx.params.to).trim();
  if (!EMAIL.test(to))
    throw new NodeError(`"${to}" is not a valid email address`, false, 'bad_email');
  const cred = await ctx.credential(ctx.params.credential, ['smtp']);
  const res = await ctx.services.mailer.send({
    to,
    subject: toText(ctx.params.subject).slice(0, 300),
    body: toText(ctx.params.body).slice(0, 50_000),
    idempotencyKey: ctx.idempotencyKey,
    runId: ctx.runId,
    smtpUrl: cred?.data.url,
  });
  await ctx.log(
    'info',
    res.deduplicated
      ? `Email to ${to} already sent by an earlier attempt; skipped`
      : `Email to ${to} via ${res.transport}`,
  );
  return {
    output: { to, messageId: res.id, deduplicated: res.deduplicated, transport: res.transport },
  };
};

function compare(op: string, left: unknown, right: unknown): boolean {
  const l = toText(left);
  const r = toText(right);
  switch (op) {
    case 'equals':
      return l === r;
    case 'not_equals':
      return l !== r;
    case 'contains':
      return Array.isArray(left) ? left.map(toText).includes(r) : l.includes(r);
    case 'gt':
      return Number(left) > Number(right);
    case 'lt':
      return Number(left) < Number(right);
    case 'exists':
      return (
        left !== undefined &&
        left !== null &&
        l !== '' &&
        !(Array.isArray(left) && left.length === 0)
      );
    case 'matches':
      if (r.length > 200) throw new NodeError('Regex is too long', false);
      try {
        return new RegExp(r).test(l.slice(0, 10_000));
      } catch {
        throw new NodeError(`Invalid regex ${r}`, false);
      }
    default:
      throw new NodeError(`Unknown operator ${op}`, false);
  }
}

const ifNode: NodeExecutor = async (ctx) => {
  const op = String(ctx.params.operator ?? 'equals');
  const result = compare(op, ctx.params.left, ctx.params.right);
  await ctx.log(
    'info',
    `${toText(ctx.params.left) || '(empty)'} ${op} ${toText(ctx.params.right)} → ${result}`,
  );
  return { output: ctx.input, branch: result ? 'true' : 'false' };
};

const transform: NodeExecutor = async (ctx) => {
  const fields = (ctx.params.fields ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') {
      const t = v.trim();
      if (/^(\{|\[|-?\d|true$|false$|null$)/.test(t)) {
        try {
          out[k] = JSON.parse(t);
          continue;
        } catch {
          /* fall through to string */
        }
      }
    }
    out[k] = v;
  }
  return { output: out };
};

const UNIT_MS: Record<string, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000 };

const delay: NodeExecutor = async (ctx) => {
  const amount = Math.max(0, Number(ctx.params.amount ?? 0));
  const ms = Math.min(amount * (UNIT_MS[String(ctx.params.unit)] ?? 1000), 30 * 86_400_000);
  await ctx.log('info', `Parking run for ${amount} ${String(ctx.params.unit ?? 'seconds')}`);
  return { output: ctx.input, waitUntil: new Date(Date.now() + ms) };
};

const trigger: NodeExecutor = async (ctx) => ({ output: ctx.trigger });

export const EXECUTORS: Record<string, NodeExecutor> = {
  'trigger.webhook': trigger,
  'trigger.cron': trigger,
  'trigger.manual': trigger,
  'http.request': http,
  'ai.gemini': gemini,
  'email.send': email,
  'logic.if': ifNode,
  'data.transform': transform,
  'flow.delay': delay,
  'rayza.crm': crmNode,
  'rayza.erp': erpNode,
};

export type { NodeResult };
