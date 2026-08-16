# Task 1 Report: AgentOS Tauri Preview Scaffold

## Status

Complete. The isolated `ui/` workspace now contains the React/Vite frontend,
Vitest and Testing Library smoke test, Tailwind/shadcn setup, and a standard
Tauri v2 shell at `ui/src-tauri/`. The existing SwiftUI sources and launcher
were not changed.

## Delivered

- Pinned direct npm dependencies and committed `ui/package-lock.json`.
- Added explicit `dev`, `build`, `test`, `typecheck`, `tauri:dev`, and
  `tauri:build` scripts.
- Added the minimal local preview shell and accessible smoke test.
- Added Tauri v2 Rust entrypoints with no custom commands and no plugins.
- Added `ui/src-tauri/Cargo.lock`.
- Configured the distinct product name `AgentOS Tauri Preview` and identifier
  `com.ryanmckay.AgentOS.TauriPreview`.
- Configured one bundled-assets window at 1280x800 with 1080x680 minimum
  dimensions.
- Added production and development CSPs. Production permits only bundled
  self/asset resources; development additionally permits the local Vite
  server and websocket.
- Set the default capability permission list to empty.
- Removed unused React/Vite starter assets.
- Included the approved migration plan in the implementation commit.

## Verification

All required checks passed:

| Check | Result |
| --- | --- |
| `npm run test` | 1 test passed |
| `npm run typecheck` | passed |
| `npm run build` | passed; Vite production assets emitted |
| `PATH=/opt/homebrew/opt/rustup/bin:$PATH cargo test --locked` | passed; 0 unit/doc tests |
| `PATH=/opt/homebrew/opt/rustup/bin:$PATH cargo check --locked` | passed |
| `PATH=/opt/homebrew/opt/rustup/bin:$PATH npm run tauri:build -- --debug --no-bundle` | passed; debug application emitted |
| `git diff --check` | passed |

The first sandboxed Cargo attempt could not resolve crates.io. After the
required network approval, Cargo downloaded the pinned dependency graph and
generated the lockfile; all subsequent locked Rust checks passed.

## Self-review and boundaries

- No `fetch`, Tauri `invoke`, HTTP client, remote URL, filesystem, shell,
  process, database, Temporal, runner, provider, production authority, or
  custom command exists in this Task 1 shell.
- The only Tauri dependency is the core crate; no plugin dependency or plugin
  registration remains.
- The shell is intentionally a proof surface only. Repository/state ports,
  routes, Work Map deferral, live data, draft behavior, packaged bundle
  acceptance, and verification tooling remain in their later plan tasks.
- The full signed/bundled distribution build was not required for Task 1;
  the no-bundle debug Tauri build proves the generated Rust shell and config
  compile without modifying `dist/AgentOS.app`.
- Native VoiceOver, exact runtime window geometry, signing/notarization, and
  performance evidence remain unperformed and are outside this scaffold gate.
