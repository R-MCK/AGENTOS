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
- Unqualified `npm run migrate` (default target is non-disposable `agentos`).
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
