# 1. Postgres is the queue

- Status: accepted
- Date: 2026-12-08

## Context

A workflow engine needs a durable queue, a scheduler, run history and live logs. The common
setup is Postgres for state plus Redis (BullMQ) for the queue. That is two stores that can
disagree: a job can be in Redis while its run row failed to commit, or the other way around.

## Decision

Runs live in one `runs` table that is also the queue. Workers claim with

```sql
with next as (
  select id, status as prev from runs
   where (status in ('queued','waiting') and available_at <= now())
      or (status = 'running' and lease_expires_at < now())
   order by available_at
   for update skip locked limit 1)
update runs set status = 'running', lease_owner = $1, lease_expires_at = now() + $2, claims = claims + 1
  from next where runs.id = next.id returning runs.id, next.prev
```

- `SKIP LOCKED` lets any number of workers poll without blocking each other or double-claiming.
- `available_at` doubles as the retry backoff timer and the durable delay timer.
- Two partial indexes (`status in ('queued','waiting')` on `available_at`, `status = 'running'` on
  `lease_expires_at`) keep the claim query an index scan as history grows.
- `LISTEN/NOTIFY` wakes idle workers within milliseconds; a 1 s poll is the fallback.

## Consequences

- One dependency to run, back up and reason about. Enqueue happens in the same transaction as
  the work that caused it (a replay copies checkpoints and enqueues atomically).
- Throughput is bounded by Postgres write capacity, comfortably thousands of runs a minute on
  modest hardware, which fits the target (SME automations, not event streaming). If that ever
  changes, the claim/lease interface is small enough to move behind a broker.
