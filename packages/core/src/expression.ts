/**
 * A deliberately small, safe template language for node parameters.
 *
 *   {{ $json.customer.email }}
 *   {{ $node.Classify.label | upper }}
 *   {{ $trigger.items[0].sku | default:"n/a" }}
 *
 * It only reads own properties along a path and applies a fixed set of filters.
 * There is no `eval`, no function calls and no prototype access, so a workflow
 * author cannot run code on the worker (see docs/adr/0004-safe-expressions.md).
 */

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionError';
  }
}

export interface ExpressionContext {
  $json: unknown;
  $trigger: unknown;
  $node: Record<string, unknown>;
  $run: { id: string; attempt: number; workflowId: string };
  $now: string;
}

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const EXPR = /\{\{\s*([\s\S]+?)\s*\}\}/g;
const MAX_TEMPLATE = 20_000;

type Segment = string | number;

export function parsePath(path: string): { root: string; segments: Segment[] } {
  const src = path.trim();
  const rootMatch = /^\$[A-Za-z]+/.exec(src);
  if (!rootMatch)
    throw new ExpressionError(
      `Expression must start with $json, $trigger, $node, $run or $now: "${src}"`,
    );
  const root = rootMatch[0];
  const segments: Segment[] = [];
  let i = root.length;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '.') {
      const m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(src.slice(i + 1));
      if (!m) throw new ExpressionError(`Bad property after "." in "${src}"`);
      segments.push(m[0]);
      i += 1 + m[0].length;
    } else if (ch === '[') {
      const rest = src.slice(i);
      const num = /^\[(\d+)\]/.exec(rest);
      const str = /^\[\s*(["'])((?:(?!\1).)*)\1\s*\]/.exec(rest);
      if (num) {
        segments.push(Number(num[1]));
        i += num[0].length;
      } else if (str) {
        segments.push(str[2] ?? '');
        i += str[0].length;
      } else throw new ExpressionError(`Bad index in "${src}"`);
    } else {
      throw new ExpressionError(`Unexpected "${ch}" in "${src}"`);
    }
  }
  for (const s of segments) {
    if (typeof s === 'string' && FORBIDDEN.has(s))
      throw new ExpressionError(`"${s}" is not allowed`);
  }
  return { root, segments };
}

function resolve(path: string, ctx: ExpressionContext): unknown {
  const { root, segments } = parsePath(path);
  let value: unknown;
  switch (root) {
    case '$json':
      value = ctx.$json;
      break;
    case '$trigger':
      value = ctx.$trigger;
      break;
    case '$node':
      value = ctx.$node;
      break;
    case '$run':
      value = ctx.$run;
      break;
    case '$now':
      value = ctx.$now;
      break;
    default:
      throw new ExpressionError(`Unknown variable ${root}`);
  }
  for (const seg of segments) {
    if (value === null || value === undefined) return undefined;
    if (typeof seg === 'number') {
      value = Array.isArray(value) ? value[seg] : undefined;
    } else if (typeof value === 'object' && Object.hasOwn(value as object, seg)) {
      value = (value as Record<string, unknown>)[seg];
    } else if (typeof value === 'string' && seg === 'length') {
      value = value.length;
    } else if (Array.isArray(value) && seg === 'length') {
      value = value.length;
    } else {
      return undefined;
    }
  }
  return value;
}

function parseArg(raw: string | undefined): string | number | undefined {
  if (raw === undefined) return undefined;
  const t = raw.trim();
  const q = /^(["'])(.*)\1$/.exec(t);
  if (q) return q[2];
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  throw new ExpressionError(`Filter arguments must be quoted strings or numbers: ${t}`);
}

function applyFilter(value: unknown, name: string, arg: string | number | undefined): unknown {
  switch (name) {
    case 'upper':
      return toText(value).toUpperCase();
    case 'lower':
      return toText(value).toLowerCase();
    case 'trim':
      return toText(value).trim();
    case 'json':
      return JSON.stringify(value ?? null);
    case 'default':
      return value === undefined || value === null || value === '' ? arg : value;
    case 'length':
      return Array.isArray(value) || typeof value === 'string' ? value.length : 0;
    case 'number': {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }
    case 'round': {
      const digits = typeof arg === 'number' ? arg : 0;
      const n = Number(value);
      const f = 10 ** digits;
      return Number.isFinite(n) ? Math.round(n * f) / f : 0;
    }
    case 'first':
      return Array.isArray(value) ? value[0] : value;
    case 'truncate': {
      const max = typeof arg === 'number' ? arg : 80;
      const s = toText(value);
      return s.length > max ? `${s.slice(0, max - 1)}…` : s;
    }
    default:
      throw new ExpressionError(`Unknown filter "${name}"`);
  }
}

function evaluate(expr: string, ctx: ExpressionContext): unknown {
  const parts = splitPipes(expr);
  const head = parts.shift() ?? '';
  let value = resolve(head, ctx);
  for (const p of parts) {
    const idx = p.indexOf(':');
    const name = (idx === -1 ? p : p.slice(0, idx)).trim();
    const arg = idx === -1 ? undefined : parseArg(p.slice(idx + 1));
    value = applyFilter(value, name, arg);
  }
  return value;
}

/** Split on `|` that are not inside quotes. */
function splitPipes(expr: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (const ch of expr) {
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '|') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function toText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * Render a template string. When the whole string is one expression the raw
 * value is returned (so `{{ $json.items }}` stays an array); otherwise each
 * expression is interpolated as text.
 */
export function renderTemplate(template: string, ctx: ExpressionContext): unknown {
  if (template.length > MAX_TEMPLATE) throw new ExpressionError('Template is too long');
  const whole = /^\s*\{\{\s*([\s\S]+?)\s*\}\}\s*$/.exec(template);
  if (whole && !whole[1]!.includes('}}')) return evaluate(whole[1]!, ctx);
  return template.replace(EXPR, (_m, expr: string) => toText(evaluate(expr, ctx)));
}

/** Deep-render every string inside params. */
export function renderValue(value: unknown, ctx: ExpressionContext, depth = 0): unknown {
  if (depth > 20) throw new ExpressionError('Parameters are nested too deeply');
  if (typeof value === 'string') return value.includes('{{') ? renderTemplate(value, ctx) : value;
  if (Array.isArray(value)) return value.map((v) => renderValue(v, ctx, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = renderValue(v, ctx, depth + 1);
    return out;
  }
  return value;
}

/** Collect every expression in a template, for static validation in the editor. */
export function extractExpressions(template: string): string[] {
  return [...template.matchAll(EXPR)].map((m) => m[1]!.trim());
}

/** Validate syntax without data. Returns an error message or null. */
export function checkTemplate(template: string): string | null {
  try {
    for (const expr of extractExpressions(template)) {
      const [head, ...filters] = splitPipes(expr);
      parsePath(head ?? '');
      for (const f of filters) {
        const idx = f.indexOf(':');
        applyFilter(
          'x',
          (idx === -1 ? f : f.slice(0, idx)).trim(),
          idx === -1 ? undefined : parseArg(f.slice(idx + 1)),
        );
      }
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
