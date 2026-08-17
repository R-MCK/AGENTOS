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

Original browser and packaged runtime/capture evidence was observed at source
head `91a64e4` on macOS/arm64. Final filter/remediation captures and the full
verifier revalidation were observed at source head `9450e70`, with no external
service mutation. This evidence documentation commit follows both records.
The fixed-time Work Map acceptance render uses the explicitly synthetic budget
fixture and proves exactly 250 semantic node buttons, 500 edges, no dangling
edges, and all V1 node kinds and relationships. Synthetic budget data is never
operational truth. Screenshots below are observational captures, not automated
assertions. Automated completion is distinct from Task15 direct-gate
completion; unproven interaction, accessibility, adaptive, performance,
transport, and operational gates remain explicitly recorded below.

| Gate | Status | Observed automated proof | Direct QA hand-off |
| --- | --- | --- | --- |
| Contract | PASS | Server unit, integration, and acceptance suites passed (134 + 42 + 2 tests); UI suite passed (143 tests). | Authenticated transport remains UNKNOWN: no client transport is enabled. |
| Source-poll completeness | PASS | Included in the passing guarded server test layers above. | No live source poll was observed. |
| Redaction | PASS | Included in the passing guarded server test layers above. | No live provider payload was observed. |
| Event recovery | PASS | Included in the passing guarded server test layers above. | No browser or packaged recovery interaction was performed. |
| Exact synthetic 250/500 fixture | PASS | Deterministic acceptance render: exactly 250 semantic node buttons and 500 edges, no dangling fixture or rendered edge, all V1 node kinds and relationships. | Fixture is acceptance-only, not operational truth. |
| Server/full-stack suites | PASS | `npm test` 134/134; `npm run test:integration` 42/42; `npm run test:acceptance` 2/2; server typecheck and build passed. | Local harness only; no deployment/provider/IAM evidence. |
| UI suites | PASS | `npm test` 143/143; typecheck, lint, and build passed. | Lint and build passed. |
| CSP/capabilities | PASS | At source head `9450e70`, `./script/verify_tauri_preview.sh` exited 0 with the policy, locked Rust, and packaged checks passing, including the new packaged app; restrictive CSP and empty native permission surface remained intact. | Does not prove live transport or native interaction. |
| Swift regression | PASS | Isolated `swift test` scratch build passed: 1 XCTest performance test and 123 Swift Testing tests. | Reference regression only; it does not prove React Work Map rendering. |
| Browser `1280x800` | PASS | Browser-client true dev session semantically rendered all six routes at exact `1280x800`, with no horizontal overflow; StrictMode factory loaded. | Screenshots are observational, not automated. |
| Browser `390x844` | PASS | Browser-client true dev session semantically rendered all six routes at exact `390x844`, with no horizontal overflow; StrictMode factory loaded. | Screenshots are observational, not automated. |
| Packaged pointer/wheel/context menu | PASS/PARTIAL | Direct packaged selection/inspection, pan/zoom/recenter, drag, pin/unpin, follow/stop, reset cancel/confirm passed; context menu opened with Inspect/Focus/Pin, but full activation/focus was partial. | Direct packaged evidence is observational. |
| Packaged keyboard/focus | UNKNOWN/PARTIAL | Tab, Down, and Escape observed; ArrowDown and Space bridge unsupported; full activation/focus remains partial. | Return remained inconclusive in browser; Space passed on final filter controls. |
| Accessibility tree | UNKNOWN | Native AX exposed 60 outgoing relationship entries, not graph-node buttons; 250-node native AX remains unproven. | Native accessibility evidence is incomplete. |
| Reduced motion/contrast/transparency | UNKNOWN | Controls were absent in the direct packaged session. | Adaptive QA remains unproven. |
| FPS during 250/500 pan/drag | UNKNOWN | No supported measurement. | No FPS claim. |
| Press-feedback latency | UNKNOWN | No supported measurement. | No latency claim. |

`docs/assets/tauri-work-map-acceptance/` contains the direct-QA JPEG captures
referenced below. They are observational evidence, not automated assertions.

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

### Browser-client details

The required `browser-client: true` dev session semantically rendered all six
routes—Overview, Inbox, Tasks, Runners, Projects, and Work Map—at exactly
`1280x800` and `390x844`, with no horizontal overflow. StrictMode loaded the
factory fixture successfully.

The observed browser family was Brave (version `UNKNOWN`; the inventory did
not expose a version). The exact startup commands were:

```bash
VITE_AGENTOS_FIXTURE_MODE=factory_shadow npm run dev -- --host 127.0.0.1 --port 4173
VITE_AGENTOS_FIXTURE_MODE=work_map_budget npm run dev -- --host 127.0.0.1 --port 4174
```

The automated UI suite's JSDOM environment does not establish real viewport
geometry. That limitation is nonblocking for these claims because the required
direct browser-client session supplied exact-viewport, rendered route and Work
Map geometry evidence.

The exact Work Map observations were:

- Desktop viewport `649.6x576`, SVG `650x576`; the singleton was selectable.
  Default Live focus contained exactly project + `FIL-642` + one edge, and both
  the edge and its endpoints intersected the viewport.
- Mobile viewport `360.87x464`, SVG `361x464`; focused state contained two nodes
  and one edge intersecting simultaneously, with a `358.87px` inspector.
- Two scene drags produced translation `790,100`; the grid stayed fixed with
  `transform: none`; recenter returned translation to `0,0`.
- Budget desktop rendered `250` nodes/`500` edges with `45` intersecting;
  budget mobile rendered `250` nodes/`500` edges with `35` intersecting.

Browser PASS interactions: select/inspect/focus/Escape; pan, wheel and toolbar
zoom/recenter; drag; pin/unpin; follow/stop; reset confirmation; search/time;
Tab/Arrow navigation; and context-menu close/focus. Return remained
inconclusive. The final audit confirmed accessible cascading filters: status
and time controls are restricted to applicable values, with count and clear
actions; Space passed on the final filter controls. Escape had a minor panel
discrepancy.

### Final control-plane remediation audit — `9450e70`

The final audit covered normal newer-session recovery, the nullable `UNKNOWN`
branch, strict ownership and run ancestry, canonical-versus-fixture labelling,
accessible cascading filters, and selected-project pre-budget isolation. The
retry refresh returned the same confirmed snapshot; stale/reconciling direct
behaviour remains `UNKNOWN`.

The factory-shadow browser pass covered all six routes and both exact viewport
sizes. Its accessible filter disclosure exposed only the applicable `Restricted`
and `Unknown` statuses, `Projects`, and `Shadow tickets`; operational `Running`,
`Completed`, task-run, agent, runner, and gate choices were not presented for
this source. On the budget fixture, cascading type/project filtering rendered
`81` and `80` nodes respectively with no dangling edges, while applicable Task,
Agent, Runner, and Gate labels remained human-readable. The exact budget render
remained `250` nodes and `500` edges. Selected-empty recovery rendered `0/0`
while retaining the selected option as `(no matching work)`, then Clear
restored the graph. All-time view showed `6` blocked/attention nodes and `119`
`UNKNOWN` nodes. History/overflow direct behaviour remains `UNKNOWN` because
the all-time graph stayed within the 250-node bound and no aggregate condition
was present.

Final remediation captures are actual JPEGs:

![Desktop filters](../assets/tauri-work-map-acceptance/browser-filters-desktop.jpg)
![Mobile filters](../assets/tauri-work-map-acceptance/browser-filters-mobile.jpg)
![Budget unknown/history](../assets/tauri-work-map-acceptance/browser-budget-unknown-history.jpg)
![Budget mobile](../assets/tauri-work-map-acceptance/browser-budget-mobile.jpg)

The browser captures are actual JPEGs under
`docs/assets/tauri-work-map-acceptance/`:

![Desktop Work Map](../assets/tauri-work-map-acceptance/desktop-work-map.jpg)
![Focused desktop Work Map](../assets/tauri-work-map-acceptance/desktop-work-map-focused.jpg)
![Mobile Work Map](../assets/tauri-work-map-acceptance/mobile-work-map.jpg)
![Focused mobile Work Map](../assets/tauri-work-map-acceptance/mobile-work-map-focused.jpg)

### Packaged Tauri details

Factory-shadow and budget packages both built PASS. The target was
`ui/src-tauri/target/release/bundle/macos/AgentOS Tauri Preview.app` with bundle
ID `com.ryanmckay.AgentOS.TauriPreview`. The Swift bundle manifest SHA was
unchanged before/after:
`5300c47c2ef2b1248796a2186dee7fb8d683c8c0a57ea254aa53b04eab3734fe`.

Direct packaged pointer checks passed selection/inspection, pan/zoom/recenter,
drag, pin/unpin, follow/stop, and reset cancel/confirm. A context menu opened
with Inspect, Focus, and Pin, but full activation/focus was partial. Tab, Down,
and Escape were observed; ArrowDown and Space bridge support was unavailable,
so full keyboard acceptance is `UNKNOWN`/`PARTIAL`. Fullscreen passed.

Native AX exposed 60 outgoing relationship entries but not graph-node buttons,
so the 250-node native AX gate is `UNKNOWN`. Reduced motion, contrast, and
transparency controls were absent; direct adaptive QA is `UNKNOWN`. FPS and
press latency have no supported measure and remain `UNKNOWN`.

Representative packaged captures are actual JPEGs under
`docs/assets/tauri-work-map-acceptance/`:

`file` reports `1229x768` for the packaged factory-shadow overview, Work Map,
live/restored Work Map, inspector, budget dense, and budget pointer-inspect
captures. The packaged fullscreen capture is `1223x768`.

![Packaged Work Map](../assets/tauri-work-map-acceptance/packaged-factory-shadow-work-map.jpeg)
![Packaged inspector](../assets/tauri-work-map-acceptance/packaged-factory-shadow-node-inspector.jpeg)
![Packaged budget](../assets/tauri-work-map-acceptance/packaged-work-map-budget-dense.jpeg)
![Packaged fullscreen](../assets/tauri-work-map-acceptance/packaged-work-map-budget-fullscreen.jpeg)

### Security and remaining UNKNOWNs

Live network interception and compiled-framework IPC remain `UNKNOWN`.
Authenticated transport, live canonical operational records, signing,
notarization, updater, default cutover, merge, deploy, provider/IAM, and
production remain `UNKNOWN` and excluded. Synthetic budget data is never
operational truth.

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

- browser version (the inventory did not expose it);
- VoiceOver/accessibility-tree and full native pointer/keyboard acceptance;
- direct packaged adaptive-preference checks and exact performance/frame-rate/
  latency measurements;
- distribution signing, notarization, updater, and universal-binary decisions;
- authenticated live API transport, live Tauri canonical data, canonical
  operational records, deployment, provider/IAM, merge, production activation,
  default cutover, and operational authority.

These require separate evidence and approval. A green local preview gate does
not advance any of those gates.
