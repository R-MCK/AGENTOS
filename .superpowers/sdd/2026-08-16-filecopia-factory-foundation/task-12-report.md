# Task 12 — Complete-poll reconciliation and complete label evidence

## Status

Completed. The shadow factory remains strictly `shadow` and read-only: this task added no Linear mutation, GitHub, runner, provider, IAM, deployment, or activation authority.

## TDD evidence

1. **RED — labels:** `npm test -- linear-graphql-client.test.ts` initially had two expected failures: a `labels.pageInfo.hasNextPage: true` response was accepted by both list and direct reads, and a missing label cursor was accepted. A later regression for an empty label cursor also failed as expected.
2. **GREEN — labels:** the focused adapter suite passes (`15` tests). Both Linear queries now request `labels(first: 50) { nodes pageInfo { hasNextPage endCursor } }`; list polls become incomplete and direct reads reject with `truncated_labels` if label completeness cannot be proved.
3. **RED — observations/reconciliation:** guarded `postgres-factory-store.test.ts` initially had four expected failures: changed duplicate payloads replayed, complete replays did not re-evaluate incomplete observations, incomplete ineligible observations did not close an open episode on later complete confirmation, and `reconcileCompletePoll` did not exist. The focused shadow-factory test also proved that the complete-poll reconciliation call was missing.
4. **GREEN — observations/reconciliation:** duplicate revisions now compare canonical payload digests and fail closed on mismatch. Payload-identical duplicates run the episode tracker again under the current poll completeness, preserving exact complete replay idempotency.

## Implementation

- Added `FactoryStore.reconcileCompletePoll(presentIssueIDs, completedAt)`. PostgreSQL executes one transaction, locks open episodes in `issue_id, id` order, and closes only those absent from the supplied complete scope. Every new closure emits one ordered canonical `eligibility_episode_closed` event with `reason: absent_from_complete_poll`; a replay finds no open row and emits nothing.
- `ShadowFactory` observes the returned source projection first, calls absence reconciliation only after `poll.complete === true`, and never calls it for incomplete/truncated/incremental polls. An issue that returns after absence closure consequently opens the next episode.
- Linear label pagination is now explicit evidence. Any `hasNextPage`, absent/malformed pagination metadata, or empty cursor fails closed as `truncated_labels`; normal complete labels retain `triaged` eligibility. Existing relationship/cursor/scope safeguards remain intact.

## Validation

- Focused green: adapter `15` tests; shadow factory `12` tests; guarded PostgreSQL store `18` tests.
- Full unit: `82` tests across `13` files passed (Temporal ephemeral server required the approved local execution permission).
- Guarded integration: `20` tests across `3` files passed, using generated `agentos_test_*` databases only.
- Guarded acceptance: `1` test passed.
- `npm run typecheck`, `npm run build`, and `git diff --check` passed.

## Self-review and concerns

- Complete-poll reconciliation accepts only the issue IDs supplied by the read adapter after it has proven a full exact-scope poll. The store method itself intentionally has no incomplete-poll variant, so absence cannot be inferred through an incomplete path.
- The reconciliation transaction serializes and locks all current open rows before deterministic closure. It is idempotent for repeated complete results; later work that introduces concurrent independent poll schedulers should retain a single-poller/ordering policy rather than infer temporal freshness from provider timestamps.
- The source boundary preserves redaction and read-only authority. Provider response content, credentials, and label text beyond the existing safe projection are not added to events or summaries.

## Fix Round 1 — structural Phase 1 single-poller gate

1. **RED:** the new unit concurrency regression let a second `evaluateOnce` reach the blocked Linear fake (`unexpected second Linear read`). The guarded acceptance regression likewise let a concurrent empty poll complete instead of reporting a typed in-progress result.
2. **GREEN:** `FactoryStore.tryAcquirePollExecutionLease()` now gates every `ShadowFactory.evaluateOnce` before any Linear call. PostgreSQL holds a dedicated two-key session-level `pg_try_advisory_lock` on the checked-out connection, returns `null` immediately if already held, and releases/unlocks that same session in the factory `finally` path. `ShadowPollInProgressError` is typed and non-retryable in the Temporal activity/workflow boundary, so no stale poll is queued for retry.
3. **Regression evidence:** the deterministic fake proves the second caller produces no Linear request, no reconciliation, and no state transition while the first poll is gated; after release a fresh poll runs. Guarded PostgreSQL integration proves exclusive non-blocking lease acquisition and later reacquisition. The end-to-end factory acceptance test proves incomplete empty output retains an existing episode, a later complete empty output closes it, and complete eligible re-entry opens episode 2.
4. **Validation:** focused shadow factory `13` tests, focused guarded store `19` tests, and focused acceptance `2` tests passed. Full unit `83` tests, guarded integration `22` tests, guarded acceptance `2` tests, typecheck, build, and diff check passed.

The lease is control-plane coordination only. It introduces no provider mutation capability and retains all complete-poll transaction and absence semantics from Task 12.

## Fix Round 2 — non-queuing pool acquisition gate

1. **RED:** with a `max: 1` guarded PostgreSQL pool fully occupied by non-poll work, `tryAcquirePollExecutionLease()` remained pending for the pool client. The new regression observed `timed_out` rather than the required immediate `null` result.
2. **GREEN:** a process-wide synchronous acquisition/held gate is set before awaiting `pool.connect()`. A second in-process attempt, an already-waiting pool, or a pool with no idle capacity at its maximum returns `null` immediately; `ShadowFactory` continues to turn that typed store outcome into `ShadowPollInProgressError` before any Linear read. The existing session-level advisory lock remains the cross-process fence.
3. **Cleanup evidence:** the max-1 regression releases the non-poll client and proves a later lease succeeds; a separate ended-pool acquisition error proves the local gate resets after failure and does not prevent a later healthy lease. Release uses `finally` to reset the gate even if PostgreSQL unlock/release fails.
4. **Validation:** focused guarded PostgreSQL store `21` tests and focused factory acceptance `2` tests passed. Full unit `83` tests, guarded integration `24` tests, guarded acceptance `2` tests, typecheck, build, and diff check passed.

The gate does not add authority or provider calls. It prevents stale poll work from entering the connection queue while preserving the transaction and read-only/shadow boundaries established by the prior remediation.
