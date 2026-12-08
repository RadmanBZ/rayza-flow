# 3. Idempotency at every boundary

- Status: accepted
- Date: 2026-12-08

At-least-once execution (ADR 2) is only safe if repeats are harmless. Keys are applied at each edge
of the system:

| Boundary | Key | Enforced by |
|---|---|---|
| Inbound webhook | `Idempotency-Key` header, stored as `hook:<key>` | unique `(workflow_id, idempotency_key)` on `runs`; a repeat returns the original run with `200` and `deduplicated: true` |
| Cron tick | `cron:<scheduled instant>` | same unique index; three schedulers firing the same tick create one run |
| DLQ replay | `replay:<dead letter id>` | same index; a double click does not start two replays |
| Outbound HTTP, CRM, ERP | `Idempotency-Key: <run id>:<node id>` | the receiving API (RAYZA ERP honours it on every write) |
| Email | `<run id>:<node id>` | unique key on `mailbox`; the row is written before SMTP and removed if SMTP fails, so a retry can deliver but never twice |

The key is stable across retries of a step and changes for a replay (new run), which is the
behaviour you want: a replay is a deliberate new attempt, while a retry is the same attempt again.
