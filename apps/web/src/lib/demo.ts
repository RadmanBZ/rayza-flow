/**
 * Static live-demo mode (GitHub Pages).
 *
 * `VITE_DEMO=1` builds the SPA with no backend. Every GET is answered from a snapshot recorded against
 * the real API (`pnpm demo:record`); run logs replay through a stand-in EventSource at a readable pace,
 * and "Test run" in the editor replays the workflow's latest recorded run. Writes are refused with a
 * clear message, so the demo never pretends to persist anything.
 */
export const IS_DEMO = import.meta.env.VITE_DEMO === '1';
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const READ_ONLY_MSG = 'Live demo is read-only. Run it locally (docker compose up) to save, publish and replay.';

/** FNV-1a, shared with scripts/demo-record.mjs so both sides derive the same file name. */
export function demoHash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function demoKey(method: string, url: string) {
  const [path, qs = ''] = url.split('?');
  const params = [...new URLSearchParams(qs)].filter(([, v]) => v !== '').sort(([a], [b]) => a.localeCompare(b));
  return `${method} ${path}${params.length ? `?${new URLSearchParams(params).toString()}` : ''}`;
}

let index: Promise<string[]> | null = null;
const loadIndex = () => (index ??= fetch(`${BASE}/demo-data/index.json`).then((r) => r.json() as Promise<string[]>));

async function file<T = unknown>(key: string): Promise<T | undefined> {
  if (!(await loadIndex()).includes(key)) return undefined;
  const res = await fetch(`${BASE}/demo-data/${demoHash(key)}.json`);
  return res.ok ? ((await res.json()) as T) : undefined;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function nearest(keys: string[], key: string) {
  const [path, qs = ''] = key.slice(4).split('?');
  const want = new URLSearchParams(qs);
  let best: { key: string; score: number } | null = null;
  for (const k of keys) {
    if (!k.startsWith('GET ')) continue;
    const [p, q = ''] = k.slice(4).split('?');
    if (p !== path) continue;
    const have = new URLSearchParams(q);
    let score = 0;
    want.forEach((v, n) => {
      score += have.get(n) === v ? 2 : have.has(n) ? -1 : 0;
    });
    have.forEach((_, n) => {
      if (!want.has(n)) score -= 1;
    });
    if (!best || score > best.score) best = { key: k, score };
  }
  return best?.key;
}

export class DemoError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function demoRequest(method: string, path: string): Promise<unknown> {
  await delay(method === 'GET' ? 120 : 500); // keep skeletons and spinners visible, like the real thing
  if (path === '/auth/login') return file('GET /auth/me');
  if (path === '/auth/logout') return undefined;

  // Draft autosave: edits stay in this tab, so the editor is fully playable without persisting anything.
  if (method === 'PUT' && /^\/workflows\/[^/]+$/.test(path)) return {};
  // "Test run" in the editor: replay the workflow's most recent recorded run.
  const run = path.match(/^\/workflows\/([^/]+)\/run$/);
  if (method === 'POST' && run?.[1]) {
    const runId = (await file<Record<string, string>>('DEMO latest-runs'))?.[run[1]];
    if (runId) return { runId };
  }
  if (method !== 'GET') throw new DemoError(403, READ_ONLY_MSG);

  const key = demoKey('GET', path);
  const exact = await file(key);
  if (exact !== undefined) return exact;
  const qs = new URLSearchParams(path.split('?')[1] ?? '');
  if (qs.has('cursor')) return { items: [], nextCursor: null }; // end of a list beyond the recorded page
  const near = nearest(await loadIndex(), key);
  console.info(`[demo] ${key} is not in the snapshot; serving ${near ?? 'nothing'}`);
  if (near) return file(near);
  throw new DemoError(404, 'Not part of the recorded demo snapshot');
}

type Handler = (e: MessageEvent) => void;

/** Stand-in for EventSource: replays a run's recorded log, then its final status. */
class DemoEventSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private handlers = new Map<string, Handler[]>();
  private closed = false;

  constructor(url: string) {
    setTimeout(() => this.onopen?.(), 50);
    const m = url.match(/\/api\/runs\/([^/?]+)\/stream/);
    if (m?.[1]) void this.replay(m[1]);
  }

  private emit(type: string, data: unknown) {
    if (this.closed) return;
    for (const h of this.handlers.get(type) ?? []) h(new MessageEvent(type, { data: JSON.stringify(data) }));
  }

  private async replay(runId: string) {
    const [events, run] = await Promise.all([
      file<unknown[]>(`SSE /runs/${runId}`),
      file<{ status: string }>(`GET /runs/${runId}`),
    ]);
    for (const ev of events ?? []) {
      await delay(140);
      this.emit('log', ev);
    }
    if (run) this.emit('status', { status: run.status });
  }

  addEventListener(type: string, h: Handler) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), h]);
  }

  close() {
    this.closed = true;
  }
}

/** `new EventSource(url)` in production, the replaying stand-in in the demo build. */
export function openEventSource(url: string): EventSource {
  return IS_DEMO ? (new DemoEventSource(url) as unknown as EventSource) : new EventSource(url);
}
