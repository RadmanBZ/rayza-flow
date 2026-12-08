# 2. Durable execution: checkpoints, leases and at-least-once steps

- Status: accepted
- Date: 2026-12-08

## Context

Workers crash, deploys restart processes, and a step can take a minute. A run must never be lost
and must not redo work it already finished.

## Decision

- **Checkpoint every step.** Each step's status, attempt, input, output and branch are written to
  `steps` before the next step is planned. The planner (`planNext` in `packages/core`) is a pure
  function of the graph and those rows, so any worker can resume a run from the database alone.
- **Leases, not locks.** A claimed run carries `lease_owner` and `lease_expires_at`. The worker
  renews it every `LEASE_MS / 3`. If renewal fails the worker stops; if the worker dies the lease
  expires and another worker reclaims the run (`recovered = true`, logged as "Resuming after lease
  expiry"). Finalisation is guarded by `lease_owner = me`, so a stale worker cannot overwrite a
  newer owner's result.
- **Parking.** Retry backoff and the Delay node do not sleep in memory: the step is marked
  `retrying`/`waiting` with `next_retry_at`, the run goes back to the queue with that
  `available_at`, and the lease is released. A two-day delay costs nothing while it waits.
- **Graceful shutdown.** On SIGTERM in-flight runs are handed back to the queue immediately rather
  than waiting for lease expiry.
- **Poison runs.** A run claimed more than `MAX_CLAIMS` times is failed and dead-lettered.

## Consequences

Steps are executed at least once. A crash between a side effect and its checkpoint will repeat
that step, which is why every step gets a stable idempotency key (ADR 3).
