# Task 11 — Canonical shadow evaluation identity and coherent snapshot

## Status

Completed in the Task 11 implementation/report commits on `codex/filecopia-factory`. The factory remains strictly `shadow` and read-only; no provider, Linear, GitHub, runner, Swift, or activation capability changed.

## RED → GREEN evidence

1. **RED:** `npm test -- shadow-evaluation-identity.test.ts` failed because `shadow-evaluation-identity` did not exist.
2. **GREEN:** the focused identity, factory, and HTTP suites pass: `19` tests across `3` files.
3. **GREEN:** full unit suite: `77` tests across `13` files.
4. **GREEN:** guarded PostgreSQL/Temporal integration suite: `14` tests across `3` files; each PostgreSQL suite used a fresh guarded `agentos_test_*` database.
5. **GREEN:** guarded acceptance: `1` test passed. `npm run typecheck`, `npm run build`, and `git diff --check` passed.

## Data model and behaviour

- Added `shadow_evaluations`, with a durable ordered admission-snapshot set, fixed capacity, active-reservation digest, and canonical ID.
- Added required `evaluation_id`, `admission_snapshot_id`, and ordered position to every `shadow_decisions` row, with exact snapshot and evaluation foreign-key constraints.
- Admission IDs now digest all scheduling-relevant frozen facts, excluding only provider IDs and volatile timestamps. Evaluation and decision IDs include ordered competition/capacity and exact snapshot identity.
- Persistence rejects a same canonical ID with a different logical payload digest; identical replays are idempotent and emit no duplicate decision event.
- The snapshot API reads exactly one latest complete evaluation, each linked decision, that decision's exact snapshot, and its exact source observation; it no longer uses historical event windows as current state. Admission outcome now calls `evaluateAdmission`, preserving synthetic required-evidence `UNKNOWN` findings.

## Changed files

`server/src/domain/{ids,factory-records,shadow-evaluation-identity}.ts`; `server/src/factory/shadow-factory.ts`; `server/src/store/{factory-store,postgres-factory-store}.ts`; `server/src/http/factory-routes.ts`; `server/migrations/002_shadow_evaluations.sql`; affected factory, HTTP, PostgreSQL integration, fixture-support, and identity tests.

## Self-review and concerns

- Reviewed the committed diff against Task 11 and the approved foundation boundaries: no mutation route or live adapter was added; transport IDs remain bounded and opaque; snapshot reads are bounded independently of historical event count.
- The review added a regression for changed frozen facts sharing one source timestamp; current selection uses durable materialization order rather than a hash tie-breaker.
- Migration adds non-null links and intentionally fails closed if a pre-Task-11 database contains unlinked legacy decisions. This foundation has only isolated test databases; a separately approved production migration would need an explicit historical-backfill policy rather than fabricating links.
- Cross-run active reservations remain deliberately deferred; their digest is modeled as an empty read-only input in this foundation and must be supplied by later approved execution work.

## Fix Round 1 — exact evaluation payload and durable materialization order

1. **RED:** the new identity regression showed reordered active reservations produced different evaluation IDs. The guarded PostgreSQL regressions showed an empty evaluation with the same ID but a changed `evaluatedAt` was silently replayed, and a same-timestamp latest query chose the lexically higher ID.
2. **GREEN:** active reservations are canonicalised as a set before evaluation identity/digest generation. `shadow_evaluations.payload_digest` is now the canonical digest of the exact stored payload, including `evaluatedAt`, so the empty-batch changed-timestamp replay fails closed.
3. **GREEN:** migration `003_shadow_evaluation_materialization_order.sql` adds a monotonic, unique materialization sequence. Latest evaluation selection orders solely by that sequence; the regression forces equal `created_at` values and proves the later materialization wins.
4. **GREEN validation:** focused identity `3` tests; guarded PostgreSQL `13` tests; full unit `78` tests; guarded full integration `15` tests; guarded acceptance `1` test; typecheck, build, and diff check passed.

No authority changed. The materialization sequence is persistence-only and is not exposed in HTTP DTOs.

## Fix Round 2 — deterministic upgrade backfill

1. **RED:** an isolated pre-003 schema seeded in insertion order produced sequences `later`, `early-b`, `early-a`; this did not preserve the prior stable `created_at ASC, id ASC` ordering.
2. **GREEN:** migration `003` now ranks pre-sequence rows with `row_number() OVER (ORDER BY created_at ASC, id ASC)`, writes those ranks atomically, and advances the backing sequence beyond the recovered maximum.
3. **GREEN validation:** focused guarded PostgreSQL integration `14` tests, relevant identity unit `3` tests, guarded acceptance `1` test, typecheck, build, and diff check passed. The upgrade regression also proves an inserted post-upgrade row receives the next sequence and is latest.

No authority or HTTP behaviour changed.
