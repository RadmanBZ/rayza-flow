# 5. Immutable versions, replay from the failed step

- Status: accepted
- Date: 2026-12-08

## Versions

The editor always edits a **draft** (`workflows.draft_graph`, autosaved). Publishing validates the
graph and snapshots it into `workflow_versions` with a gap-free number taken under a row lock.
Every run references the exact version it started on, so editing or republishing never changes a
run in flight, and a run's graph view always matches what actually executed. Test runs from the
editor snapshot the draft as a `is_test` version that does not consume a version number.

## Dead letters

A run that fails (non-retryable error, or retries exhausted) is finalised and a `dead_letters` row
is written in the same transaction. Operators can:

- **Replay** (default): a new run is created and every step that succeeded *before* the failed node
  and is not downstream of it is copied as a checkpoint. Execution resumes at the failed node with the
  original payload. Emails and CRM writes that already happened are not repeated.
- **Replay on latest version**: same, but on the currently published version, for when the fix was
  a change to the workflow.
- **Replay from the start** or **Discard**.

Each dead letter is replayable once (`replay:<id>` idempotency key); bulk replay of up to 100 is
supported. The database enforces that a resolved dead letter has a resolution time.
