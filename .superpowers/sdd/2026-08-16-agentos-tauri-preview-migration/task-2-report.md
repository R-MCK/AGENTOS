# Task 2 report: typed preview repository and state contract

## Implementation summary

Implemented the transport-neutral non-Work-Map control-centre contract under
`ui/src/domain`, `ui/src/repositories`, and `ui/src/data`.

- Ported task priority, run-state, evidence result, inbox kind, runner health,
  task, inbox, runner, project, and snapshot records with semantic labels.
- Added `ControlCentreSnapshot`, `DraftTaskInput`, and the
  `ControlCentreRepository` interface with `loadSnapshot()` and
  `createLocalDraft()`.
- Added deterministic local fixture records with stable IDs, fixed timestamps,
  `Local preview` source, `read_only` authority, and a fixture revision.
- Added source-equivalent derived counters: unresolved inbox items, active
  tasks, ready-for-human tasks, and online/busy runners.
- Added bounded draft normalization: trimmed title/project, bounded safe field
  lengths, blank definition-of-done line removal, local draft insertion at the
  top, and draft-only in-memory mutation.
- Kept payload fields explicitly allow-listed; no metadata, secrets, tokens,
  credentials, worktree paths, or raw logs are accepted or emitted.

## RED/GREEN evidence

### RED

The first focused run was executed before implementation files existed:

```text
npm test -- --run src/data/preview-control-centre-fixture.test.ts src/repositories/preview-control-centre-repository.test.ts
```

Vitest discovered both test files but failed to resolve the missing production
modules `./preview-control-centre-fixture` and
`./preview-control-centre-repository`.

### GREEN

After the implementation:

```text
npm test -- --run src/data/preview-control-centre-fixture.test.ts src/repositories/preview-control-centre-repository.test.ts
```

Result: 2 test files passed, 6 tests passed.

## Exact verification commands and results

```text
cd /Users/ryanmckay/Documents/Projects/AgentOS/.worktrees/tauri-migration/ui
npm test -- --run src/data/preview-control-centre-fixture.test.ts src/repositories/preview-control-centre-repository.test.ts
```

Passed: 2 files, 6 tests.

```text
npm test
```

Passed: 3 files, 7 tests.

```text
npm run typecheck
```

Passed: `tsc -b` exit 0.

```text
npm run lint
```

Passed: exit 0. Oxlint reports one existing warning in
`src/components/ui/button.tsx` (`react(only-export-components)`); this task did
not modify that file.

```text
npm run build
```

Passed: TypeScript compilation and Vite production build exit 0.

## Files changed

- `ui/src/domain/control-plane.ts`
- `ui/src/domain/preview-policy.ts`
- `ui/src/domain/run-state.ts`
- `ui/src/data/preview-control-centre-fixture.ts`
- `ui/src/data/preview-control-centre-fixture.test.ts`
- `ui/src/repositories/control-centre-repository.ts`
- `ui/src/repositories/preview-control-centre-repository.ts`
- `ui/src/repositories/preview-control-centre-repository.test.ts`

## Self-review

- Confirmed no Swift, Rust, app-shell, network, Tauri invoke, fetch, or
  generated dependency files changed.
- Confirmed fixture IDs and timestamps are deterministic across repository
  instances.
- Confirmed `UNKNOWN` and `FAIL` evidence contribute to task attention, while
  `PASS` alone does not.
- Confirmed active-task exclusions match `AgentOSStore.swift` exactly:
  draft, ready-for-human, failed, cancelled, and closed are excluded.
- Confirmed repository snapshots are cloned before returning, preventing
  caller mutation of in-memory state.
- Confirmed invalid blank title/project input fails before draft sequence or
  snapshot mutation.

## Concerns

- The frontend shell still uses its Task 1 smoke-test UI; later tasks must wire
  views to this repository rather than introducing direct transport calls.
- The existing unrelated oxlint warning remains and should be handled under
  the relevant UI component task if it becomes a gate.
- Live API transport, authentication, Work Map parity, and canonical mutation
  remain intentionally out of scope.

## Fix round 1

Addressed the independent review findings:

- Added one stable resolved inbox fixture item. The counter test now asserts
  four total items, three unresolved items, and `openInboxCount: 3`, proving
  resolved items are excluded without changing the actionable count.
- Replaced permissive top-level `arrayContaining` coverage with exact
  allow-listed top-level keys and exact unions of task, evidence, inbox,
  runner, project, and counter keys.
- Added draft title, project, per-line definition, and total definition-line
  length-bound coverage using the exported repository limits.

### Fix-round files changed

- `ui/src/data/preview-control-centre-fixture.ts`
- `ui/src/data/preview-control-centre-fixture.test.ts`
- `ui/src/repositories/preview-control-centre-repository.test.ts`
- This report

### Fix-round verification

```text
cd /Users/ryanmckay/Documents/Projects/AgentOS/.worktrees/tauri-migration/ui
npm test -- --run src/data/preview-control-centre-fixture.test.ts src/repositories/preview-control-centre-repository.test.ts
```

Passed: 2 files, 7 tests.

```text
npm test
```

Passed: 3 files, 8 tests.

```text
npm run typecheck
```

Passed: `tsc -b` exit 0.
