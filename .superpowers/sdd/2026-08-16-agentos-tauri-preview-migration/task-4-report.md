# Task 4 report: repository-backed preview surfaces

## Status

Implemented Overview, Inbox, Runners, and Projects as focused feature modules backed by the already-loaded `ControlCentreSnapshot`. No feature view creates a repository, calls `fetch`, calls Tauri `invoke`, or exposes approval/resolve/mutation controls.

## RED evidence

Added `ui/src/features/preview-surfaces.test.tsx` before the feature modules. The first focused run failed during module resolution because `@/features/inbox/InboxView` did not exist:

```text
Error: Failed to resolve import "@/features/inbox/InboxView"
Test Files  0 passed
```

The test covers:

- first unresolved attention item and Inbox routing;
- four recent tasks maximum and task routing;
- resolved-item exclusion and absence of mutation controls;
- Inbox, Runners, and Projects empty states;
- bounded project fields and explicit runner health/last-seen text.

## GREEN evidence

Focused feature tests:

```text
npm test -- --run src/features/preview-surfaces.test.tsx
Test Files  1 passed (1)
Tests  5 passed (5)
```

Full frontend tests:

```text
npm test
Test Files  4 passed (4)
Tests  23 passed (23)
```

Additional gates:

```text
npm run typecheck   # exit 0
npm run lint        # exit 0
npm run build       # exit 0; Vite production build completed
```

## Implementation

- `ui/src/features/overview/OverviewView.tsx` renders first unresolved attention, repository counters, four recent task actions, and explicit empty states.
- `ui/src/features/inbox/InboxView.tsx` renders unresolved items only and keeps the action/awareness boundary read-only.
- `ui/src/features/runners/RunnersView.tsx` renders bounded runner records with `Online`, `Busy`, and `Offline` health labels plus offline last-seen evidence.
- `ui/src/features/projects/ProjectsView.tsx` renders only the safe project summary fields: name, repository, default branch, autonomy summary, and required gates.
- `ui/src/features/shared/FeatureRoute.tsx` owns shared route framing; `ui/src/features/inbox/inbox-model.ts` owns the unresolved filter.
- `ui/src/App.tsx` now routes to these modules while retaining the existing repository loading, preview source, and authority boundary.

## Self-review and concerns

- No Swift, Rust authority, or staged build output was modified.
- The Work Map and Tasks routes continue to use the shared preview framing and remain outside this slice.
- The `Runners online` metric preserves the repository counter semantics (`onlineRunnerCount / total runners`), where busy runners count as available execution capacity.
- Build output is ignored and was not included in the change.
