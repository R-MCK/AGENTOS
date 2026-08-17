# AgentOS Tauri preview runbook

## Scope and authority

This runbook covers the isolated AgentOS Tauri Preview. It is a read-only,
repository-backed preview of the control-centre surfaces. It has no network
transport, no Tauri commands or plugins, no shell/filesystem/process/network
permissions, and no authority to approve, merge, deploy, change providers, or
activate production.

The native SwiftUI app remains the default reference and rollback path. The
preview has a distinct product name and bundle identifier:

```text
SwiftUI: AgentOS / com.ryanmckay.AgentOS
Tauri:   AgentOS Tauri Preview / com.ryanmckay.AgentOS.TauriPreview
```

The preview contains a fixture-backed Work Map. Its default source is the
visibly labelled `factory_shadow_fixture`; the distinct
`work_map_budget_fixture` exists only for automated acceptance and direct QA.
Neither fixture is canonical live data, operational evidence, or authority to
change workflow state. This preview does not establish deployment or
production evidence.

## Automated acceptance evidence — 2026-08-17

Observed in the isolated `tauri-migration` worktree, based on `d709ca4`, on
macOS/arm64 with Node.js 22.22.3, the local guarded PostgreSQL/Temporal test
harness, Xcode at `/Applications/Xcode.app`, and no external service mutation.
The direct Work Map acceptance test fixes time at `2026-08-17T12:00:00.000Z`.
It proves the explicitly synthetic budget fixture projects and renders exactly
250 semantic node buttons, 500 bounded edges, all V1 source node kinds and
edge relationships, and one decorative non-focusable canvas. It does not
produce operational evidence.

| Gate | Status | Observed automated proof | Direct QA hand-off |
| --- | --- | --- | --- |
| Contract | PASS | Server unit, integration, and acceptance suites passed (134 + 42 + 2 tests); UI suite passed (112 tests). | Authenticated transport remains UNKNOWN: no client transport is enabled. |
| Source-poll completeness | PASS | Included in the passing guarded server test layers above. | No live source poll was observed. |
| Redaction | PASS | Included in the passing guarded server test layers above. | No live provider payload was observed. |
| Event recovery | PASS | Included in the passing guarded server test layers above. | No browser or packaged recovery interaction was performed. |
| Exact synthetic 250/500 fixture | PASS | `ui/src/features/work-map/work-map-budget.acceptance.test.tsx` passed: 250 projected/rendered semantic nodes, 500 projected edges, no dangling fixture or rendered edge. | Fixture is acceptance-only, not operational truth. |
| Server/full-stack suites | PASS | `npm test` 134/134; `npm run test:integration` 42/42; `npm run test:acceptance` 2/2; server typecheck and build passed. | Local harness only; no deployment/provider/IAM evidence. |
| UI suites | PASS | `npm test` 112/112; typecheck, lint, and build passed. | Lint reported one intentional control-character-regex warning; Vite reported a >500 kB chunk advisory. |
| CSP/capabilities | PASS | `./script/verify_tauri_preview.sh` passed static policy assertions, locked Rust check, and app bundle verification; it retained the restrictive CSP and empty native permission surface. | Does not prove live transport or native interaction. |
| Swift regression | PASS | Isolated `swift test` scratch build passed: 1 XCTest performance test and 123 Swift Testing tests. | Reference regression only; it does not prove React Work Map rendering. |
| Browser `1280x800` | UNKNOWN | Not observed in this task. | Separate QA: capture the factory-shadow and budget fixture routes at exactly `1280x800`. |
| Browser `390x844` | UNKNOWN | Not observed in this task. | Separate QA: capture the factory-shadow and budget fixture routes at exactly `390x844`. |
| Packaged pointer/wheel/context menu | UNKNOWN | The Tauri bundle was built but not launched or interacted with. | Separate QA: direct native pointer, wheel, drag, pin/reset, and context-menu checks. |
| Packaged keyboard/focus | UNKNOWN | Not observed in this task. | Separate QA: Tab, arrows, Return, Space, Escape, and focus restoration. |
| Accessibility tree | UNKNOWN | Not observed in this task. | Separate QA: verify native names/actions with the accessibility inspector/VoiceOver. |
| Reduced motion/contrast/transparency | UNKNOWN | Not observed in this task. | Separate QA: direct packaged preference checks and legibility review. |
| FPS during 250/500 pan/drag | UNKNOWN | No packaged measurement was made. | PASS requires a fresh packaged sample averaging at least 55 FPS. |
| Press-feedback latency | UNKNOWN | No packaged measurement was made. | PASS requires visible feedback in under 100 ms. |

`docs/assets/tauri-work-map-acceptance/` is reserved for separately observed
direct-QA captures. This task added only its `.gitkeep`; any asset supplied by
another task must be independently recorded by the task that observed it.

The automated commands observed for this matrix were:

```bash
cd server
npm test
npm run test:integration
npm run test:acceptance
npm run typecheck
npm run build
cd ../ui
npm test
npm run typecheck
npm run lint
npm run build
cd ..
./script/verify_tauri_preview.sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  CLANG_MODULE_CACHE_PATH=/private/tmp/agentos-task15-clang-module-cache \
  SWIFTPM_MODULECACHE_OVERRIDE=/private/tmp/agentos-task15-swiftpm-module-cache \
  swift test --disable-sandbox \
  --scratch-path /private/tmp/agentos-task15-tauri-migration-swift-build -q
```

## Prerequisites

- macOS with Xcode and the SwiftUI `dist/AgentOS.app` available for side-by-side
  comparison;
- Node.js/npm with `ui/node_modules` installed;
- Rust/Cargo. On Apple Silicon Homebrew installations, the scripts prepend
  `/opt/homebrew/opt/rustup/bin` when that directory exists;
- no external service, credentials, database, provider, or production account
  is required.

Confirm the workspace before running a gate:

```bash
cd "$(git rev-parse --show-toplevel)"
git status --short
```

Run the complete local preview gate from the repository root:

```bash
./script/verify_tauri_preview.sh
```

That gate runs frontend tests, typecheck, lint, build, `cargo test --locked`,
`cargo check --locked`, static policy assertions, and the Tauri bundle build.
It verifies the packaged product identity, bundled-only navigation,
restrictive production CSP, empty native permissions, and the absence of Rust
commands/plugins and external transport in source and built assets.

To build only the preview bundle:

```bash
./script/build_tauri_preview.sh
```

The Tauri build invokes the frontend build and writes frontend assets under
`ui/dist`, then writes Tauri/Rust and packaged preview artifacts under
`ui/src-tauri/target`. It prints the resulting `TAURI_PREVIEW_APP` path on
macOS. It never calls `open`, never kills a process, and never removes or
replaces the native SwiftUI `dist/AgentOS.app`.

## Side-by-side launch

Launch the existing SwiftUI bundle directly when it already exists. This is
the safe coexistence path and does not rebuild or terminate an existing
SwiftUI process:

```bash
/usr/bin/open -n "./dist/AgentOS.app"
```

If a rebuild is needed, first use this non-killing build-only check. It writes
only SwiftPM scratch/build output and does not replace `dist/AgentOS.app`:

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  swift build --scratch-path /private/tmp/agentos-swift-preview-build
```

The existing `script/build_and_run.sh` is not a safe side-by-side launcher: it
contains `pkill -x AgentOS` before rebuilding and can terminate a running
SwiftUI app. Only use it as a separately gated rebuild path after manually
quitting the SwiftUI app and confirming that no `AgentOS` process remains:

```bash
if pgrep -x AgentOS >/dev/null; then
  echo "Quit AgentOS before using build_and_run.sh" >&2
else
  ./script/build_and_run.sh
fi
```

Then launch the packaged preview separately, using its printed path:

```bash
/usr/bin/open -n \
  "./ui/src-tauri/target/release/bundle/macos/AgentOS Tauri Preview.app"
```

`open -n` starts a new application instance and does not replace the SwiftUI
launcher. Confirm the two windows/processes by their distinct titles and
bundle identifiers. Do not use `pkill AgentOS` for the preview: the names are
intentionally distinct, and terminating the native app would violate the
coexistence gate.

## Manual rollback and cleanup

Rollback means closing the preview window and returning to the existing
SwiftUI app. No source, default launcher, or SwiftUI bundle change is needed.

If preview build artifacts need to be removed, remove only the generated
Tauri target directory after closing the preview:

```bash
rm -rf \
  ./ui/src-tauri/target
```

This does not touch `dist/AgentOS.app`. Do not delete the SwiftUI bundle, change
its process, switch the default launcher, publish a package, sign/notarize, or
activate any external system as part of rollback.

## Known UNKNOWN gates

The following are intentionally not claimed by this preview runbook:

- browser visual captures at `1280x800` and `390x844`;
- VoiceOver/accessibility-tree and full native pointer/keyboard acceptance;
- direct packaged adaptive-preference checks and exact performance/frame-rate/
  latency measurements;
- distribution signing, notarization, updater, and universal-binary decisions;
- authenticated live API transport, live Tauri canonical data, canonical
  operational records, deployment, provider/IAM, merge, production activation,
  default cutover, and operational authority.

These require separate evidence and approval. A green local preview gate does
not advance any of those gates.
