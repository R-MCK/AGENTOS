# FileCopia Factory shadow runbook

## Authority boundary

This is Phase 1, strictly **shadow** and **read-only**. It observes the fixed
FileCopia scope, records canonical evidence, and emits hypothetical decisions.
It makes **no claim**: no Linear assignment, comment, status update, runner
dispatch, repository change, branch, PR, merge, deploy, production action, or
`Done` transition is implemented or approved.

Do not start `npm run worker` as a factory launcher. It intentionally fails
closed until a separately approved host supplies read-only dependencies.

## Safe local start and shutdown

Start only the local dependencies:

```bash
docker compose -f compose.factory.yaml up -d postgres temporal
docker compose -f compose.factory.yaml ps
```

This runbook deliberately does **not** run `npm run migrate`. The CLI now
requires an explicit `DATABASE_URL` before creating a pool: guarded
`agentos_test_*` targets are permitted directly, while every non-test target
also requires the exact acknowledgement
`AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN=I_UNDERSTAND_THIS_IS_A_NON_TEST_DATABASE`.
Without both required inputs, including when `DATABASE_URL` is absent, it fails
closed before connecting. Never use that opt-in for local `agentos` in this
Phase 1 runbook; migration/reset/truncate of that database remains NOT RUN. A
future application-database bootstrap needs separate, reviewed authority and a
non-default target.

After that separate authority has prepared a non-production application target,
the read API may be started with `FACTORY_MODE=shadow`, `FACTORY_CAPACITY=3`,
`DATABASE_URL`, `TEMPORAL_ADDRESS`, and `LINEAR_TEAM_ID`; leave
`LINEAR_API_KEY` unset in this foundation. The process binds to `127.0.0.1` by
default and exposes only `GET /health`, `GET /v1/factory/snapshot`,
`GET /v1/factory/decisions/:id`, and `GET /v1/events`.

Use the following only after replacing the placeholder with that separately
reviewed non-production target; do not substitute `agentos`:

```bash
cd server
export FACTORY_MODE=shadow FACTORY_CAPACITY=3
export DATABASE_URL='postgresql://agentos:agentos@127.0.0.1:55432/reviewed_factory_target'
export TEMPORAL_ADDRESS=127.0.0.1:57233 LINEAR_TEAM_ID=team-filecopia
npm run dev
```

Stop a local API with `SIGINT`/`SIGTERM`, then stop dependencies when no other
local work needs them:

```bash
docker compose -f compose.factory.yaml down
```

## Guarded verification and Temporal recovery

All database integration and acceptance tests create and remove their own
validated `agentos_test_*` database on local Compose PostgreSQL. Run them from
`server` only; the helper rejects `agentos`, remote hosts, and non-Compose
ports.

```bash
npm test
npm run test:integration
npm run test:acceptance
npm run typecheck
npm run build
npm run test:integration -- temporal-shadow-recovery.test.ts
```

The last command is the Temporal recovery proof: it stops and restarts the
test worker around a gated activity and expects one terminal result and one
canonical decision event. See the [local incident record](../incidents/2026-08-16-factory-integration-runner-incident.md)
for the guard introduced after the earlier default-target test incident.

## Migrations and cursor interpretation

`agentos_factory_metadata.migration_ledger` is migration-runner metadata, not
a canonical domain table. It records the SQL filename, SHA-256 checksum, and
applied timestamp. Files are applied in filename order inside one transaction;
a changed checksum, removed applied source, or newly introduced out-of-order
filename fails closed and no migration runner drops metadata.

An older factory schema without ledger rows also fails closed. Do not infer
which SQL files ran or manufacture ledger entries. Preserve a backup, verify
the exact schema and migration sources, then perform a separately reviewed
one-time ledger backfill before any migration attempt.

`control_plane_event_cursor_metadata` is likewise metadata, not a canonical
domain table. Its one transactional row allocates the next event sequence in
the same transaction as the event insert. Therefore committed events are
unique, ascending, and contiguous; a rollback does not consume a permanent
cursor.

For `GET /v1/events?after=N`, `gapDetected: false` means the returned page
starts at `N + 1` and remains contiguous. `gapDetected: true` and
`reconnectRequired: true` mean do not advance a local projection from that
page: fetch a fresh snapshot and reconnect from its `lastSequence`. Event
`aggregateID` values are fixed-length opaque digests; never expect a raw issue
identifier in this transport.

## Incident safeguards and current unknowns

- Never bypass the `agentos_test_*` helper or run an unqualified migration.
- Treat failed checksums, missing ledger history, incomplete source polls, and
  `UNKNOWN` admission/overlap evidence as fail-closed.
- Keep Linear credentials unset; the current code has no write adapter or
  mutation route.
- Live Linear authority, worker-host operations, runner isolation, GitHub/PR
  publication, canary activation, capacity activation, provider/IAM changes,
  merge, deployment, production evidence, and `Done` remain UNKNOWN/deferred.
