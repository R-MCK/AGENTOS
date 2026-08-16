# Task 14 final remediation report

## Outcome

Remediated the three Important findings from the final Sol review without
changing the Phase 1 shadow/read-only boundary. Empty complete polls now carry
the stable scheduled poll identity through the Temporal activity and use it as
their canonical evaluation identity and timestamp. The HTTP snapshot route now
uses one store read contract for evaluation, decisions, open-episode count,
and reconnect cursor. README and `server/.env.example` no longer instruct or
imply startup against the default `agentos` database.

## TDD evidence

1. **RED — empty replay:** the new factory regression failed because the first
   and replayed empty evaluations differed only in `evaluatedAt` (`12:00` vs
   `12:01`). The green fix passes the stable scheduled identity into the
   activity, includes it in the empty evaluation identity, and returns that
   canonical timestamp. Existing store conflict coverage still rejects a
   same-ID evaluation with a genuinely different persisted timestamp/payload.
2. **RED — split snapshot read:** the new HTTP contract regression failed when
   the route ignored a store result containing `lastSequence: 77` and
   `openEpisodeCount: 7`. The route now consumes `FactoryStore.readSnapshot()`.
3. **RED/GREEN — deterministic concurrency:** the guarded PostgreSQL
   regression reproduces the old split-read race (evaluation read at sequence
   1, cursor read at sequence 2 after a commit), then holds a repeatable-read
   store query after its evaluation read while a second evaluation commits.
   The coherent result remains evaluation 1 with cursor 1, proving a client
   cannot skip the committed evaluation when reconnecting from the returned
   cursor.

## Implementation

- Added `FactoryStore.readSnapshot()` and `FactorySnapshotRead`.
- PostgreSQL implements the contract with `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` and reads the latest materialized evaluation, its decisions, open count, and maximum committed event sequence before commit.
- `GET /v1/factory/snapshot` no longer combines independent evaluation,
  decision, count, and recent-event reads for its response cursor.
- Shadow evaluation activities receive the workflow's canonical `scheduledAt`
  identity. Non-empty evaluations retain their existing frozen-fact timestamp;
  empty evaluations use the stable scheduled identity.
- README and `.env.example` require an explicitly prepared, separately
  reviewed non-default target and state that unmigrated/unledgered targets are
  not safe. Migration guards remain fail-closed.

## Validation

- Focused factory and HTTP tests: **22 passing tests** (factory 14, HTTP 8),
  plus the guarded PostgreSQL store regression suite (24 tests). Temporal
  workflow behavior is included in the full unit run.
- `npm test -- --reporter=dot`: **91 tests passed** across 14 files.
- `npm run test:integration -- --reporter=dot`: **33 tests passed** across 4
  files, using guarded disposable `agentos_test_*` databases.
- `npm run test:acceptance -- --reporter=dot`: **2 tests passed**.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test`:
  **123 tests passed** in 15 suites.
- `git diff --check`: passed.

## Explicitly NOT RUN

- No migration, reset, truncate, or write was run against the Compose default
  `agentos` database; integration/acceptance helpers created and removed only
  guarded disposable test databases.
- No live Linear reads or writes, claims, worker-host startup, runner
  dispatch, GitHub/PR work, activation, merge, deploy, production operation,
  capacity activation, or `Done` transition.

## Residual UNKNOWNs

The reviewed non-test target still requires separate preparation, migration
authority, backup/schema verification, and ledger handling. Provider/runtime
authority, runner isolation, GitHub/PR publication, canary/activation,
deployment, production evidence, merge, and post-PR/Done gates remain outside
this shadow-only slice.
