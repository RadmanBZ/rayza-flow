# RAYZA Flow · Durable Workflow Automation

**A self-hosted workflow automation engine for teams that need their integrations to be reliable.**
Build flows in a visual editor, trigger them from signed webhooks or cron, and let a Postgres-backed
engine run every step with checkpoints, retries with backoff, idempotency keys and a dead-letter queue
you can replay from the failed step. Ships with HTTP, Gemini, email, If, Transform and Delay nodes,
plus connectors for the RAYZA CRM and RAYZA ERP APIs.

[![Live demo](https://img.shields.io/badge/%E2%96%B6%20Live%20demo-open%20in%20browser-3b82f6?style=for-the-badge)](https://radmanbz.github.io/rayza-flow/)

[![CI](https://github.com/RadmanBZ/rayza-flow/actions/workflows/ci.yml/badge.svg)](https://github.com/RadmanBZ/rayza-flow/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)
![Fastify](https://img.shields.io/badge/Fastify-5-black)
![React](https://img.shields.io/badge/React-19-61dafb)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-336791)
![License](https://img.shields.io/badge/license-AGPL--3.0-green)

> **Status:** feature-complete, runs locally with one command (`docker compose up`).
> **[Live demo](https://radmanbz.github.io/rayza-flow/)** on GitHub Pages, read-only (see [How the live demo works](#how-the-live-demo-works)). The demo data is three weeks of run history for nine workflows of a fictional Muscat
> distributor, including real failures, retries, dead letters and replays, so every screen has
> something honest to show.

## Screens

<p align="center"><img src="docs/media/0-hero.png" alt="RAYZA Flow on laptop and phone" width="100%"></p>

### Laptop

| Operations dashboard | Visual workflow editor |
|---|---|
| ![Dashboard](docs/media/1-dashboard.png) | ![Editor](docs/media/2-editor.png) |
| **Run detail with live logs** | **Dead-letter queue and replay** |
| ![Run](docs/media/3-run.png) | ![Dead letters](docs/media/4-dlq.png) |
| **Workflows** | **Templates** |
| ![Workflows](docs/media/5-workflows.png) | ![Templates](docs/media/6-templates.png) |
| **Cron schedules** | **Sign in** |
| ![Schedules](docs/media/7-schedules.png) | ![Login](docs/media/8-login.png) |

### Phone

Every screen works on a phone: a bottom tab bar, a drawer for the rest, card layouts instead of wide
tables, and an editor that lays the graph out top to bottom so nodes stay readable on a narrow screen.

<p align="center"><img src="docs/media/9-mobile.png" alt="Mobile: dashboard, editor, run detail, dead letters and workflows" width="100%"></p>

## What it does

| Area | Features |
|---|---|
| **Editor** | Drag-and-drop canvas (React Flow), node palette, inspector with per-field validation, `{{ expression }}` hints, If branches, autosave of drafts, test runs on the draft with a live step panel, publish to an immutable version, restore any version |
| **Triggers** | Webhooks signed with HMAC-SHA256 (`t=…,v1=…`, 5-minute window) and deduplicated by `Idempotency-Key`; cron with time zones (ticks missed during downtime collapse into one catch-up run); manual runs |
| **Engine** | Postgres queue with `SKIP LOCKED` and leases, every step checkpointed, exponential backoff with jitter per node, Delay node that parks a run without holding a worker, crash recovery when a lease expires, graceful shutdown, poison-run protection |
| **Dead letters** | Runs that exhaust retries land in the DLQ with the failing step, error and input. Replay from the failed step (succeeded steps are reused) or from the start, on the same or latest version; bulk replay or discard |
| **Nodes** | HTTP request, Gemini (generate or classify, JSON mode), send email, If, Transform, Delay, RAYZA CRM (upsert contact, create lead, log activity, sync order) and RAYZA ERP (stock levels, low stock, invoices, receivables) |
| **Observability** | Dashboard with throughput, success rate, p95, retries absorbed, busiest workflows, node latency and trigger mix; live run logs over SSE; run list with filters; worker heartbeats and queue depth |
| **Admin** | Encrypted connections (credential vault), users and roles (owner, editor, viewer), append-only audit log, email outbox |
| **Languages** | UI in English and Persian (فارسی) with a full right-to-left layout on laptop and mobile, Vazirmatn font, one-tap EN / فا switch that remembers your choice, Western digits in both; the workflow canvas keeps its left-to-right coordinates |
| **UX** | 13 screens, 6 templates, command palette (⌘K), skeleton loading everywhere, motion with reduced-motion support, dark neon theme |

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React 19 · Vite · React Flow] -- /api + SSE --> API
  EXT[External systems] -- signed webhook --> API
  subgraph API[Fastify 5 API]
    direction TB
    G[Session · RBAC · CSRF] --> M[workflows · runs · dead letters<br/>connections · schedules · audit]
    H[Hook verifier<br/>HMAC · replay window · dedupe] --> Q
    M --> Q[enqueueRun]
  end
  Q --> PG[(PostgreSQL<br/>runs · steps · versions<br/>append-only triggers)]
  PG -- LISTEN/NOTIFY + poll --> W
  subgraph W[Workers · scale horizontally]
    direction TB
    C[claim · SKIP LOCKED · lease] --> E[planner → node → checkpoint]
    E --> R{retry?}
    R -- backoff --> PG
    R -- exhausted --> DLQ[dead letter]
  end
  S[Scheduler<br/>cron ticks · idempotent] --> PG
  E --> N[HTTP · Gemini · Email<br/>RAYZA CRM · RAYZA ERP]
  CORE[packages/core<br/>graph · planner · expressions · zod] -.-> B & API & W
```

- **Postgres is the queue.** No Redis or broker to run. A run is claimed with
  `FOR UPDATE SKIP LOCKED` and a lease that the worker renews; if the worker dies the lease expires and
  another worker resumes from the last checkpoint.
- **A pure planner.** `packages/core` decides what to run next from the graph and the step results
  (including branch skips), so the same logic is unit-tested without a database and shared with the
  editor's validation.
- **Idempotency everywhere.** Webhooks dedupe on their key, cron ticks on `cron:<tick>`, replays on
  `replay:<id>`, and every outbound call carries `Idempotency-Key: <run>:<node>` so a retried step
  never double-books a lead or an email.
- **Versions are immutable.** Runs always point at the exact version they started with; drafts are
  autosaved separately and test runs never touch production versions.

Decisions are written up as ADRs in [`docs/adr`](docs/adr):
[Postgres as the queue](docs/adr/0001-postgres-as-the-queue.md) ·
[durable execution](docs/adr/0002-durable-execution-and-leases.md) ·
[idempotency](docs/adr/0003-idempotency-everywhere.md) ·
[safe expressions](docs/adr/0004-safe-expressions.md) ·
[versions and dead letters](docs/adr/0005-versions-and-dead-letters.md) ·
[security model](docs/adr/0006-security-model.md)

## Security

| Concern | How it is handled |
|---|---|
| Sessions | Opaque token in an `httpOnly` `SameSite=Strict` cookie, stored as SHA-256, 12-hour expiry, revoked on logout |
| CSRF | `Origin` check plus a required custom header on every write |
| Passwords | argon2id, constant-time path for unknown emails, lockout after repeated failures, login rate limit |
| Authorization | Role checked on every route (owner, editor, viewer); the UI hides what a role cannot use |
| Secrets | Connection credentials sealed with AES-256-GCM using a key derived by HKDF; never returned to the browser |
| Webhooks | HMAC-SHA256 over `timestamp.body`, 5-minute replay window, constant-time compare, per-workflow secret rotation |
| Outbound calls | SSRF guard blocks private, loopback and link-local addresses (after DNS resolution) unless explicitly allowed; timeouts and a 256 KB response cap |
| Expressions | A small template language, not `eval`: fixed roots, fixed filters, prototype keys rejected |
| Integrity | Append-only audit and run-event tables enforced by triggers, `CHECK` constraints on statuses and attempts |
| Headers | Strict CSP, HSTS, `frame-ancestors 'none'`, `nosniff`; production refuses to start with insecure cookies or a default vault key |

## Run it

**Docker (production-like):** one API and two workers.

```bash
docker compose up --build -d
docker compose run --rm --entrypoint "node dist/seed.js" migrate   # optional demo data
open http://localhost:4000                                         # admin@rayza.demo / Rayza-Demo-2026
docker compose up -d --scale worker=4                              # more workers, no config change
```

**Local development** (Node 22, pnpm 10, Postgres 16+):

```bash
pnpm install
cp apps/server/.env.example apps/server/.env     # set DATABASE_URL
pnpm --filter @rayza-flow/core build
pnpm db:migrate && pnpm db:seed
pnpm dev                                         # web :5173, api + worker :4000
pnpm --filter @rayza-flow/server demo:traffic    # send signed webhooks and watch runs go live
```

The demo connections point at built-in sandbox emulators of the CRM and ERP APIs (including a
deliberately flaky endpoint), so retries and dead letters happen for real without any external
service. To use Gemini set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY`; without a key a deterministic
fake provider is used, which is also what CI uses. Set `SMTP_URL` to send real email; otherwise
messages go to the built-in outbox.

Demo users (same password): `admin@` (owner), `khalid@` (editor), `maryam@` (viewer), all `@rayza.demo`.

## Performance

Measured on the demo dataset (about 5,000 runs and 20,000 steps) in a small cloud container, API
called directly, 15 requests each:

| Endpoint | p50 | p95 |
|---|---|---|
| `GET /api/dashboard?days=7` (KPIs and 5 charts) | 21 ms | 28 ms |
| `GET /api/workflows` (with 7-day stats and sparklines) | 5 ms | 6 ms |
| `GET /api/runs` (page of 50) | 2 ms | 3 ms |
| `GET /api/dead-letters` | 2 ms | 2 ms |

Partial indexes on runnable runs keep the claim query flat as history grows, and the web app splits
the editor and charts into lazy chunks.

## Tests and CI

- `packages/core`: graph validation, planner (branches, skips, joins), retry backoff and the
  expression language (vitest).
- `apps/server`: an end-to-end suite against a real Postgres with real workers: webhook signatures and
  deduplication, branching, retries that heal, retries that dead-letter, replay from the failed step,
  Delay parking, lease expiry recovery, cancellation, concurrent cron ticks, RBAC, CSRF, SSRF, secrets never leaving the API and the
  append-only triggers.
- CI runs lint, typecheck, all tests, a migration drift check, a 7-day seed, the production build and
  the Docker image on every push.

## How the live demo works

The [live demo](https://radmanbz.github.io/rayza-flow/) is free to host because it has no server.
`VITE_DEMO=1` builds the SPA with an adapter at the API boundary that answers from a snapshot of real API
responses (`apps/web/src/lib/demo.ts`):

- reads come from the snapshot; run logs replay through a stand-in `EventSource` at a readable pace;
- **Test run** in the editor replays the workflow's latest recorded run, and the editor stays fully playable
  (draft autosave is a no-op), while publish, replay and other writes show a read-only notice;
- deep links work through a `404.html` fallback with the router's basename.

Nothing about the product code is forked for the demo: the same UI is built with a demo flag, and a small
adapter at the API boundary answers from the snapshot. To refresh it, run the stack locally with the seed and
`pnpm --filter @rayza-flow/web demo:record`, which signs in, crawls every page, tab and linked record in a real browser and writes
`apps/web/public/demo-data`. The [Live demo workflow](.github/workflows/pages.yml) builds and deploys it on every push to `main`.

## Project layout

```
packages/core  Contract: zod schemas, node catalog, graph planner, expressions, templates
apps/server    Fastify API, worker, scheduler, Drizzle schema and migrations, seed, e2e tests
apps/web       React app (Vite), design system in src/components, editor in src/editor
docs/adr       Architecture decision records
```

## Roadmap

- Loop and sub-workflow nodes
- Per-workflow concurrency limits and rate limits
- OAuth2 connections (Google, Microsoft)
- WhatsApp and Slack nodes
- OpenTelemetry traces per run

## License

[AGPL-3.0](LICENSE). Commercial licensing available on request.
