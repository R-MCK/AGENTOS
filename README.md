# AgentOS

AgentOS is a personal cross-project control centre for dispatching, observing, and governing isolated software-delivery runs. The current repository contains the approved V1 design and the first native macOS client foundation.

## Current slice

- Native SwiftUI overview, inbox, task, runner, and project surfaces.
- Explicit run states and typed `PASS`, `FAIL`, and `UNKNOWN` evidence.
- Visible human-only authority boundaries after pull-request publication.
- Local draft-task creation backed by preview data.
- A two-level Work Map for project constellations and focused task, agent, gate,
  runner, artifact, and human-handoff relationships.
- Focused store and domain tests.

The GUI is not yet connected to a control-plane API. Preview data is labelled in the application and is not presented as live task state.

## Work Map preview

Open **Work Map** from the sidebar to inspect the local preview graph. The
constellation shows cross-project handoffs; double-click a project to open its
focused graph. Click a node to open its inspector, double-click to focus its
local graph, and drag to explore connected work. Node positions can be pinned
locally and reset with confirmation. Drag the background to pan, use the zoom
buttons or scroll wheel to zoom, and use the time, history, and search controls
to narrow the graph. Accessible cascading status, kind, project, and entity
filters expose applicable values with count and clear actions.

Browser QA passed Tab/Arrow navigation and Escape; Return remained inconclusive
and Space passed on the final filter controls. Node accessibility labels include
type, title, status, and project in the browser inspector, while native packaged
AX exposed outgoing relationship entries but not graph-node buttons. The final
filter audit is recorded in the [Tauri preview runbook](docs/runbooks/tauri-preview.md).

The banner intentionally says **Local preview**. All Work Map interactions are
presentation-only: selection, focus, pan, zoom, drag, pin, follow, and reset
cannot mutate task, run, gate, approval, runner, repository, provider,
deployment, or production state. A live snapshot/event adapter remains separate
work after the control-plane API contract is approved.

The Tauri Preview uses a runtime-validated repository fixture rather than a
transport adapter. `factory_shadow_fixture` is its default labelled source;
`work_map_budget_fixture` is explicitly synthetic and acceptance-only. The
fixed-time acceptance proof renders exactly 250 semantic node buttons and 500
canvas edges, with no dangling edges and all V1 node kinds and relationships.
The final browser and direct packaged checks are recorded in the [Tauri preview
runbook](docs/runbooks/tauri-preview.md). Synthetic budget data is never
operational truth; authenticated transport, live canonical records,
distribution, deployment, provider/IAM, and production gates remain
`UNKNOWN`.

At final controls head `9450e70`, the UI suite is 143/143 and the server layers
remain 134 unit, 42 integration, and 2 acceptance tests; the full Tauri preview
verifier, including the packaged app, passed. Factory-shadow filters expose only
applicable `Restricted`/`Unknown` statuses, `Projects`, and `Shadow tickets`;
they do not imply operational task-run, agent, runner, or gate state.

For the exact automated matrix, browser/package measurements, screenshots, and
remaining UNKNOWNs, see the [Tauri preview runbook](docs/runbooks/tauri-preview.md).

For local rendering diagnostics only, the app bundle also accepts
`--work-map-performance-preview`. This loads one synthetic project containing
exactly 250 nodes and 500 edges, opens its focused graph, and labels the source
**Local performance preview**. It uses the same read-only authority and has no
live or production adapter:

```bash
./script/build_and_run.sh --verify
/usr/bin/open -n "$PWD/dist/AgentOS.app" --args --work-map-performance-preview
```

## Run

Use the Codex **Run** action or:

```bash
./script/build_and_run.sh
```

The script builds a SwiftPM executable, stages a local `dist/AgentOS.app` bundle, and launches it as a foreground macOS application. It also supports `--verify`, `--debug`, `--logs`, and `--telemetry`.

## Test

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

The full Xcode toolchain is selected explicitly because this machine's active standalone Command Line Tools currently pair a newer Swift compiler with an older SDK.

## FileCopia shadow factory foundation (Phase 1)

This repository contains a **strictly shadow, read-only** FileCopia factory
foundation. It can observe a fixed FileCopia scope, freeze evidence, make
deterministic hypothetical scheduling decisions, persist canonical evidence,
and present a safe read model. It cannot assign or comment on Linear, change
Linear status, call GitHub, create branches or pull requests, dispatch a
runner, merge, deploy, or mark work Done. The supplied worker entry point
intentionally refuses to start until a later, separately approved host injects
its read-only dependencies.

The only HTTP endpoints are read-only:

- `GET /health`
- `GET /v1/factory/snapshot`
- `GET /v1/factory/decisions/:id`
- `GET /v1/events?after=<sequence>&limit=<1..250>`

### Safe local API startup

The repository does not load a `.env` file itself. Do not start the API against
the Compose `agentos` default or infer that an unmigrated database is safe.
First obtain an explicitly prepared, separately reviewed non-default target;
the exact migration acknowledgement and fail-closed rules are in the
[shadow runbook](docs/runbooks/filecopia-factory-shadow.md). `LINEAR_API_KEY`
is optional and must remain unset for this foundation.

```bash
docker compose -f compose.factory.yaml up -d postgres temporal
cd server
export FACTORY_MODE=shadow
export FACTORY_CAPACITY=3
export DATABASE_URL='postgresql://agentos:agentos@127.0.0.1:55432/REPLACE_WITH_REVIEWED_NON_DEFAULT_TARGET'
export TEMPORAL_ADDRESS=127.0.0.1:57233
export LINEAR_TEAM_ID=team-filecopia
npm run dev
```

Replace the database placeholder only with the reviewed target before running
the API. `npm run migrate` is intentionally **NOT RUN** in this foundation;
it requires an explicit `DATABASE_URL`, and non-test databases additionally
require the exact `AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN` acknowledgement.
An unmigrated or unledgered target is not safe to use and fails closed.

The API binds to `127.0.0.1:3000` by default. `npm run worker` is deliberately
not a factory launcher: it exits with a safe configuration error rather than
constructing credentials, a Linear adapter, or a runner.

### Isolated verification and incident prevention

Run the complete server test layers only after the local services are healthy:

```bash
cd server
npm test
npm run test:integration
npm run typecheck
npm run build
```

The single end-to-end foundation proof is `npm run test:acceptance`. Every
PostgreSQL integration or acceptance test uses the guarded helper that creates
and destroys a fresh `agentos_test_*` database; it refuses to reset `agentos`,
remote hosts, or non-Compose ports. Do not bypass that helper, point tests at a
shared database, start a worker host, or add external credentials.

Current `UNKNOWN` is deliberately fail-closed: missing or `UNKNOWN` policy,
ownership, dependency, overlap, or required evidence never gains a
hypothetical dispatch slot. This proof has no live Linear polling, no runner,
no GitHub/PR integration, no canary, and no capacity-three activation. Those
remain later approval gates, with live authority, provider, isolation, and
operational evidence still required.

For safe local operation, migration-ledger recovery, event-cursor handling,
and the exact no-authority boundary, see the [FileCopia shadow runbook](docs/runbooks/filecopia-factory-shadow.md).
