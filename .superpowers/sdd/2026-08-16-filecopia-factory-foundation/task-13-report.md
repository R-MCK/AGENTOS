# Task 13 remediation report

## Outcome

Implemented the final bounded remediation at base `5197bb5` without changing
the Phase 1 shadow/read-only authority. The resulting migration runner uses a
durable namespaced metadata ledger, committed events use a transactional
single-row cursor, HTTP event aggregate IDs are opaque digests, and the new
runbook records operational safeguards and deferred authority.

## Delivered

- `agentos_factory_metadata.migration_ledger` records filename, SHA-256
  checksum, and applied time. Migrations are ordered and applied once inside
  one transaction; checksum changes, removed history, out-of-order insertion,
  and unledgered legacy canonical schemas fail closed. The ledger and canonical
  tables are never dropped by the runner.
- `004_transactional_event_cursor.sql` initializes metadata from committed
  `max(sequence) + 1`; the store increments that row and inserts the event in
  the same transaction. Rollbacks do not consume cursors and committed writers
  receive contiguous sequences.
- `GET /v1/events` now emits fixed-length SHA-256 `aggregateID` values and
  preserves existing gap/reconnect semantics.
- Added `docs/runbooks/filecopia-factory-shadow.md` and linked it from the
  README. It explicitly documents safe dependencies, guarded tests, Temporal
  recovery, cursor interpretation, legacy migration backfill, safeguards, and
  deferred no-authority boundaries.

## TDD evidence

The first RED pass failed as intended: the HTTP DTO exposed the long sensitive
aggregate ID directly. After hashing it, the focused HTTP test passed. The
focused guarded integration pass then proved migration-ledger, rollback-cursor,
and concurrent-contiguity regressions; the initial sandbox could not connect
to local PostgreSQL, so the unchanged guarded test was rerun with approved
local-service access only.

## Validation run

- `npm test -- --reporter=dot` — PASS, 13 files / 84 tests.
- `npm run test:integration -- --reporter=dot` — PASS, 4 files / 31 tests,
  all using generated guarded `agentos_test_*` databases.
- `npm run test:acceptance -- --reporter=dot` — PASS, 1 file / 2 tests.
- `npm run typecheck` — PASS.
- `npm run build` — PASS.
- `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test` —
  PASS, 123 tests in 15 suites.
- `git diff --check` — PASS. Static route audit found no HTTP mutation verb;
  credential-string matches are pre-existing configuration/adapter/test code,
  not a newly added value.

## Explicitly NOT RUN

- `npm ci` (existing pinned dependencies were present).
- **Historical pre-Task-13 / pre-Fix-Round-1 evidence:** unqualified `npm run migrate` was not
  run because it then defaulted to non-disposable `agentos`. The current CLI
  instead rejects a missing `DATABASE_URL` before connection.
- Any migration/reset against the local `agentos` database; all migration tests
  used guarded isolated databases.
- Live Linear claim/mutation, worker host startup, runner dispatch, GitHub/PR
  work, merge, deploy, production operation, capacity activation, or `Done`.

## Residual UNKNOWNs

Live migration-backfill execution is intentionally deferred: an existing
unledgered factory schema now fails closed until a separately reviewed backup,
schema verification, and ledger backfill occur. Provider authority, host
operation, runner isolation, GitHub/PR, canary, deployment, production
evidence, and all post-PR/Done authority remain outside Phase 1.

## Fix Round 1

The migration CLI no longer has a default database target. It validates the
environment before constructing `pg.Pool`: `DATABASE_URL` is mandatory,
strictly guarded `agentos_test_*` targets proceed directly, and every other
target requires the exact explicit non-test acknowledgement. No URL or
credential is included in a guard error.

The store integration suite now installs a temporary trigger that rejects the
real `control_plane_events` insert after the cursor metadata update. The
transaction rolls back; after the trigger is removed, retrying the same store
operation commits event sequence 1 rather than a burned sequence 2.

Plan status is now mechanically reconciled: completed Tasks 1–10 Phase 1
steps are checked, while all live/deferred authority remains explicitly NOT
RUN/deferred/UNKNOWN. Final Fix Round 1 validation evidence follows this
change's complete verification pass.

- `npm test -- --reporter=dot` — PASS, 14 files / 88 tests.
- `npm run test:integration -- --reporter=dot` — PASS, 4 files / 32 guarded
  `agentos_test_*` tests.
- `npm run test:acceptance -- --reporter=dot` — PASS, 1 file / 2 tests.
- `npm run typecheck` and `npm run build` — PASS.
- `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test` —
  PASS, 123 tests in 15 suites.
- `git diff --check` and documentation link/status checks — PASS.

**Still NOT RUN:** `npm ci`; migration against any application database;
non-test opt-in usage; local `agentos` migration/reset; Linear mutation, worker
host, runner, PR, merge, deploy, production, capacity activation, and Done.

## Fix Round 2

Documentation-only reconciliation corrects the completed task set to
Foundation Tasks 1–10 plus integrated remediation Tasks 11–13. The Task 10
acceptance note is explicitly historical pre-Task-13 evidence and is
superseded by the current no-default migration CLI guard. No code or live
migration was run.
