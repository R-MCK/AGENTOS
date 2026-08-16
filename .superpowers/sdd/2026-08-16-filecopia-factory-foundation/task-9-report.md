# Task 9 report: read-only control-plane API and ordered event stream

## Outcome

Implemented the Fastify read-only control-plane boundary in the requested four
paths. The API reads only through `FactoryStore` read methods and does not
expose claim, start, retry, cancel, approve, publish, or other mutation routes.

## RED evidence

The Task 9 starting head (`cad35ec`) had no `server/src/http` or
`server/test/http` files. The requested route test therefore had no app module
or route implementation to import and was expected to fail until the HTTP
composition was added. A separate pre-implementation test run was not captured
before creating the new test file; this is recorded as a TDD evidence gap rather
than represented as an executed result.

## GREEN evidence

`server/test/http/factory-routes.test.ts` passes three focused tests covering:

- shadow snapshot metadata, safe candidate fields, decision/snapshot
  reconstruction, and the absence of POST/PUT/PATCH/DELETE factory routes;
- cursor filtering (`sequence > after`), ascending ordering, `nextAfter`, and
  reconnect signalling when a sequence gap is observed;
- rejection of unsafe cursors and whitelist redaction of token, description,
  path, and other non-DTO event payload fields.

The snapshot returns `mode: "shadow"`, `authority: "read_only"`,
`generatedAt`, `lastSequence`, candidates, decisions, open episode count,
admission outcome, overlap findings, hypothetical slot, and evidence digest.
Decision and event DTOs omit descriptions, raw finding summaries/evidence,
adapter errors, environment variables, and internal paths. Event responses are
ordered, cursor-based, capped at 250 records, and include `gapDetected` and
`reconnectRequired` flags.

## Changed files

- `server/src/http/app.ts`: Fastify composition entry point.
- `server/src/http/server.ts`: PostgreSQL-backed process bootstrap and graceful
  shutdown.
- `server/src/http/factory-routes.ts`: health, snapshot, decision, and ordered
  event endpoints plus safe DTO mapping.
- `server/test/http/factory-routes.test.ts`: injected-route, redaction, cursor,
  gap, and mutation-surface tests.

## Verification

- `cd server && npm test -- factory-routes.test.ts` — PASS (3 tests).
- `cd server && npm run typecheck` — PASS.
- `cd server && npm run build` — PASS.
- `cd server && npm test` — 11 files / 65 tests PASS; 5 existing workflow tests
  fail before execution because Temporal testing cannot start its ephemeral
  server in this restricted environment (`Operation not permitted (os error
  1)`). The failures are unrelated to the HTTP files.

## Self-review and review fixes

The initial review found that admission outcome should come from the canonical
admission snapshot checks rather than always mirroring the scheduling outcome;
the DTO now loads snapshot records from their canonical event IDs and computes
PASS/FAIL/UNKNOWN fail-closed. TypeScript JSON narrowing was also tightened.
No external mutation adapter, Temporal read, raw payload passthrough, or
unbounded response body was added.

## Concerns / bounded unknowns

1. The existing `FactoryStore` has no observation-list method and its canonical
   events do not carry Linear titles/identifiers. The API returns `issueID` and
   uses safe identifier/title metadata when present in event payloads; a later
   title-backed projection must be added at the store boundary before claiming
   complete Linear title coverage.
2. `eventsAfter` has no limit parameter, so the route caps serialized output
   after the read. A future store contract should support a database-level page
   size if event history becomes large.
3. `/v1/events` is cursor polling rather than a long-lived SSE/WebSocket stream;
   reconnect semantics are explicit in the cursor and gap flags and can be
   upgraded without adding mutation routes.
4. Thinkbox capture was attempted but the configured Google Drive vault denied
   the write (`Operation not permitted`); no alternative notes store was used.

## Fix Round 1 evidence

Addressed the three Important review findings:

1. **Canonical identity/title.** `FactoryStore` now exposes the typed
   `latestIssueObservations` read. PostgreSQL selects the latest canonical
   observation per requested issue, and the API requires both canonical
   `identifier` and `title` for successful snapshot/decision DTOs. Event
   payload identity/title is no longer used. Missing canonical identity is
   omitted from snapshots with `incomplete` and `omittedCandidateIDs`, or
   returns `503 canonical_identity_unavailable` for direct decision lookup.
2. **Database-level bounds.** `eventsAfter` and `recentEvents` accept validated
   limits up to 251 (page size plus one). PostgreSQL uses parameterized `LIMIT`
   clauses. `/v1/events` enforces default page size 100, hard maximum 250,
   advertises `hasMore`/`truncated`, and requests `pageSize + 1`. Snapshots use
   a bounded recent 101-event window and retain only the latest 100; decision
   lookup uses direct canonical reads and never scans event history.
3. **Gap detection.** The cursor response now checks the first event against
   `after + 1` and every adjacent sequence. The regression `[2, 4]` after `1`
   reports both `gapDetected: true` and `reconnectRequired: true`.

### Fix Round 1 verification

- `cd server && npm test -- factory-routes.test.ts shadow-factory.test.ts` —
  PASS (13 tests).
- `cd server && npm run typecheck` — PASS.
- `cd server && npm run build` — PASS.
- `cd server && npm test` — 12 files; 66 tests PASS and the same 5 existing
  Temporal workflow tests fail before execution with
  `Failed to start ephemeral server: Operation not permitted (os error 1)`.
- `cd server && npm run test:integration -- postgres-factory-store.test.ts` —
  blocked by the restricted environment (`connect EPERM 127.0.0.1:55432`), so
  the 10 PostgreSQL tests were skipped by setup. The new integration coverage
  is committed but not claimed as executed.

### Fix Round 1 self-review

The focused tests capture store page limits, snapshot recent-window limits,
direct decision lookup without event reads, required canonical identity/title,
missing-identity fail-closed behavior, truncation metadata, and full-page gap
detection. Read-only routing and safe event/finding whitelists remain intact.
At this round boundary, `openEpisodes()` remained an existing unbounded read for
the API count path; Fix Round 2 below replaces that path with a direct count.

## Fix Round 2 evidence

Added the typed `FactoryStore.openEpisodeCount(): Promise<number>` read and a
PostgreSQL implementation using `SELECT count(*)::text` over open eligibility
episodes. The adapter validates the driver string as a non-negative safe
integer. The snapshot route now calls only `openEpisodeCount()` and no longer
loads every open episode payload; `openEpisodes()` remains available for domain
flows that need the records.

Focused verification:

- `cd server && npm test -- factory-routes.test.ts shadow-factory.test.ts` —
  PASS (13 tests), including assertions that snapshot calls the count method
  and does not call `openEpisodes()`.
- `cd server && npm run typecheck` — PASS.
- `cd server && npm run build` — PASS.
- PostgreSQL integration coverage now asserts zero/one count results alongside
  the existing open-episode payload checks. Execution remains environment
  blocked by the previously recorded `connect EPERM 127.0.0.1:55432` setup
  failure; no integration result is claimed.
