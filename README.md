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
buttons or scroll wheel to zoom, and use the time, entity, status, history, and
search controls to narrow the graph.

Keyboard navigation follows the visible graph: Tab moves through nodes, the
arrow keys choose a connected node in that direction, Return selects, Space
focuses the selected subgraph, and Escape exits follow mode, local focus, then
project focus. Node accessibility labels include type, title, status, and
project; the inspector presents incoming and outgoing relationships as text.

The banner intentionally says **Local preview**. All Work Map interactions are
presentation-only: selection, focus, filtering, pan, zoom, drag, pin, follow,
and reset cannot mutate task, run, gate, approval, runner, repository, provider,
deployment, or production state. A live snapshot/event adapter remains separate
work after the control-plane API contract is approved.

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
