#!/usr/bin/env node
/**
 * Records the static live-demo snapshot (public/demo-data) from a running stack.
 *
 *   server on :4000 (`pnpm db:seed`, then `pnpm dev`), web on :5173 (`pnpm dev`), then:
 *   node scripts/demo-record.mjs [--web http://localhost:5173]
 *
 * Signs in through the real form, visits every page in a real browser and clicks every tab, opens every
 * workflow and every linked run, and saves each GET. Run logs are read from the real SSE endpoint.
 * Keys and FNV-1a file names match src/lib/demo.ts.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const WEB = process.argv.includes('--web') ? process.argv[process.argv.indexOf('--web') + 1] : 'http://localhost:5173';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'demo-data');
const PAGES = ['/', '/workflows', '/runs', '/dead-letters', '/schedules', '/connections', '/templates', '/outbox', '/workers', '/settings'];
const RUNS_PER_WORKFLOW = 6;

function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
function key(method, url) {
  const [path, qs = ''] = url.split('?');
  const params = [...new URLSearchParams(qs)].filter(([, v]) => v !== '').sort(([a], [b]) => a.localeCompare(b));
  return `${method} ${path}${params.length ? `?${new URLSearchParams(params).toString()}` : ''}`;
}

const store = new Map();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
ctx.on('response', async (res) => {
  const url = new URL(res.url());
  if (!url.pathname.startsWith('/api/') || url.pathname.endsWith('/stream') || res.request().method() !== 'GET' || !res.ok()) return;
  try { store.set(key('GET', url.pathname.slice(4) + url.search), await res.json()); } catch { /* aborted */ }
});
const page = await ctx.newPage();
const settle = () => page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
const api = (path) => page.evaluate(async (p) => (await fetch(`/api${p}`)).json(), path);
const get = async (path) => store.set(key('GET', path), await api(path));

await page.goto(`${WEB}/login`);
await page.fill('input[type=email]', 'admin@rayza.demo');
await page.fill('input[type=password]', 'Rayza-Demo-2026');
await page.press('input[type=password]', 'Enter');
await page.waitForURL(`${WEB}/`);
await settle();

const runIds = new Set();
const workflowIds = new Set();
async function collect() {
  for (const h of await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')))) {
    const m = h?.match(/^\/(runs|workflows)\/([0-9a-f-]{36})$/);
    if (m) (m[1] === 'runs' ? runIds : workflowIds).add(m[2]);
  }
}
for (const p of PAGES) {
  await page.goto(`${WEB}${p}`);
  await settle();
  await collect();
  const tabs = page.locator('div.inline-flex.rounded-xl > button:visible');
  const n = await tabs.count();
  for (let i = 0; i < n; i++) { await tabs.nth(i).click().catch(() => {}); await settle(); await collect(); }
  console.log(`${p} (${n} tabs)`);
}

// Per workflow: its recent runs, every status filter, and the latest succeeded run for "Test run".
const workflows = await api('/workflows');
for (const w of workflows) workflowIds.add(w.id);
const latest = {};
for (const st of ['', 'running', 'waiting', 'succeeded', 'failed']) {
  for (const tr of ['', 'webhook', 'cron', 'manual', 'replay']) await get(`/runs?limit=40${st ? `&status=${st}` : ''}${tr ? `&trigger=${tr}` : ''}`);
}
for (const w of workflows) {
  for (const st of ['', 'succeeded', 'failed']) {
    const r = await api(`/runs?limit=40&workflowId=${w.id}${st ? `&status=${st}` : ''}`);
    store.set(key('GET', `/runs?limit=40&workflowId=${w.id}${st ? `&status=${st}` : ''}`), r);
    r.items.slice(0, RUNS_PER_WORKFLOW).forEach((x) => runIds.add(x.id));
    if (st === 'succeeded' && r.items[0]) latest[w.id] = r.items[0].id;
  }
}
store.set('DEMO latest-runs', latest);

for (const id of workflowIds) { await page.goto(`${WEB}/workflows/${id}`); await settle(); }
console.log(`workflows: ${workflowIds.size}`);
for (const id of runIds) {
  await get(`/runs/${id}`);
  // Read the run's log from the real SSE endpoint (it replays the backlog on connect).
  const events = await page.evaluate(async (rid) => {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 900);
    const out = [];
    try {
      const res = await fetch(`/api/runs/${rid}/stream`, { signal: ctl.signal });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (/^event: log$/m.test(block)) out.push(JSON.parse(block.match(/^data: (.*)$/m)[1]));
        }
      }
    } catch { /* aborted after the backlog */ }
    return out;
  }, id);
  store.set(`SSE /runs/${id}`, events);
}
console.log(`runs: ${runIds.size}`);
await browser.close();

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const [k, json] of store) await writeFile(join(OUT, `${hash(k)}.json`), JSON.stringify(json));
await writeFile(join(OUT, 'index.json'), JSON.stringify([...store.keys()].sort()));
console.log(`wrote ${store.size} responses to ${OUT}`);
