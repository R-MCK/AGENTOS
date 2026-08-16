# Task 3 report: accessible preview shell

## Status

Implemented the repository-backed app shell and deferred Work Map route. The
SwiftUI and Tauri authority layers were not changed.

## RED

Command:

```text
npm test -- --run src/App.test.tsx
```

Result before implementation:

```text
Test Files  1 failed (1)
Tests       7 failed
```

The failures were the expected missing loading state, navigation, persisted
selection, deferred Work Map notice, and authority footer behavior in the
Task 1 shell.

## GREEN

Focused shell suite:

```text
npm test -- --run src/App.test.tsx
Test Files  1 passed (1)
Tests       7 passed (7)
```

Full frontend suite:

```text
npm test
Test Files  3 passed (3)
Tests       14 passed (14)
```

Typecheck:

```text
npm run typecheck
tsc -b
```

Lint:

```text
npm run lint
oxlint
```

No warnings or errors were emitted. The existing `only-export-components`
warning was removed by moving `buttonVariants` to its own focused module.

Build:

```text
npm run build
tsc -b && vite build
✓ built in 150ms
```

## Scope delivered

- Repository-backed loading, retryable error state, deterministic fixture data,
  and no direct `fetch` or Tauri `invoke` calls.
- Work/System grouped navigation for Overview, Work Map, Inbox, Tasks, Runners,
  and Projects, including the open Inbox count.
- Keyboard ArrowUp/ArrowDown navigation, visible focus rings, hash navigation,
  and `localStorage` selection persistence.
- `PreviewBanner`, `StatusPill`, `SurfaceCard`, `MetricCard`, `EmptyState`, and
  `AuthorityBoundary` shared components.
- Responsive shell layout with a compact horizontal navigation at narrow
  widths and reduced-motion handling.
- Work Map renders a bounded deferred notice and explicitly renders no graph.
- `ui/index.html` title is exactly `AgentOS Tauri Preview`.
- Official current shadcn Card, Separator, and Scroll Area documentation was
  reviewed. `npx shadcn@latest info` was attempted twice but emitted no output
  before the local command timeout; the Card primitive follows the documented
  Card/CardHeader/CardTitle/CardDescription/CardContent/CardFooter
  composition.

## Concerns / UNKNOWNs

- Thinkbox capture was attempted but the synced daily note returned
  `Operation not permitted`; no competing local knowledge store was written.
- Native VoiceOver, packaged Tauri launch, exact-size visual capture, and
  performance metrics remain outside this task and are intentionally UNKNOWN.

## Fix round 1 evidence

Review findings addressed:

1. `PreviewBanner`, the top-bar status, and `AuthorityBoundary` now receive
   `snapshot.source`/`snapshot.authority`. `previewSourceLabel` and
   `previewAuthorityLabel` are explicit fail-closed presentation mappings;
   unrecognized repository values render `Unrecognized preview source` and
   `Authority boundary not established` rather than claiming local read-only
   authority. The focused suite includes a changing-source/authority case.
2. The shell suite now navigates and asserts route content for all six
   destinations: Overview, Work Map, Inbox, Tasks, Runners, and Projects.
3. Transport guards install a spy on `globalThis.fetch` and a spy at the actual
   `window.__TAURI_INTERNALS__.invoke` bridge location. They cover repository
   load plus navigation/Work Map deferral and error retry; both remain
   uncalled.

Focused fix suite:

```text
npm test -- --run src/App.test.tsx
Test Files  1 passed (1)
Tests       11 passed (11)
```

Full frontend fix validation:

```text
npm test
Test Files  3 passed (3)
Tests       18 passed (18)

npm run typecheck
tsc -b

npm run lint
oxlint

npm run build
✓ built in 154ms
```
