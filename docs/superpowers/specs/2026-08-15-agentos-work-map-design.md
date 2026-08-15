# AgentOS Work Map Design

**Date:** 2026-08-15

**Status:** Draft for written review

**Parent specification:** `2026-08-15-personal-agentos-design.md`

## Summary

Work Map is a native macOS visualization for understanding autonomous work across AgentOS projects. It combines a stable n8n-like execution structure with an Obsidian-like connected graph.

The experience has two levels:

1. A cross-project constellation answers what is active, blocked, waiting, or recently completed across Ryan's projects.
2. A focused project graph shows task runs, nested agent attempts and subagents, gates, artifacts, runners, and human handoffs.

Work Map is a read-only projection of canonical AgentOS task and audit state. Moving, focusing, filtering, or pinning graph nodes never changes workflow state, gate outcomes, authority, or execution order.

The native macOS surface is a client of the Web UI and API boundary in the parent specification. It does not replace the always-on control plane, AgentOS domain service, Postgres, Temporal worker, runner gateway, or registered runners.

## Goals

- Show what is currently in play across projects without opening each task.
- Make agent delegation, gate evaluation, evidence flow, blocking, and handoff visible.
- Represent task runs as stable parents with agent attempts and subagents nested beneath them.
- Preserve full execution history while keeping the default view readable and responsive.
- Support direct, physics-based graph exploration with predictable recovery to a canonical layout.
- Provide equivalent keyboard and VoiceOver access to every visible node and relationship.
- Fail honestly when live state is stale, incomplete, or unverifiable.

## Non-goals

- Editing a task contract or changing workflow order by moving nodes.
- Approving gates, merging pull requests, deploying, or mutating providers from the graph in the first slice.
- Treating graph layout, Temporal history, or external adapters as canonical AgentOS product state.
- Rendering every historical node simultaneously at equal visual weight.
- Inferring relationships from text similarity, proximity, or visual placement.
- Building a general-purpose diagram editor.

## Core decisions

| Concern | Decision |
| --- | --- |
| Navigation | Add a first-class `Work Map` destination to the macOS sidebar |
| Structure | Two levels: project constellation, then focused project graph |
| Detailed layout | Structured constellation with stable task anchors and expandable agent clusters |
| Agent representation | Task run parent with nested attempts, retries, review agents, and subagents |
| History | Full history remains queryable; filters and aggregation bound what is drawn |
| Selection | Single-click opens a stable inspector |
| Focus | Double-click isolates and expands the selected node's local subgraph |
| Movement | Free 1:1 dragging with connected-node reflow and optional pinning |
| Persistence | Pinned positions persist per project; exploratory movement does not alter workflow truth |
| Recovery | `Reset Layout` recomputes the deterministic canonical layout |
| Live state | Snapshot plus ordered audit events; stale state freezes and is labelled |
| Authority | Work Map is read-only in the first implementation slice |

## Experience model

### Level 1: project constellation

The project constellation provides cross-project orientation. Each project is a stable cluster showing:

- active task count;
- active and waiting agent count;
- current gate or blocker summary;
- pending human decisions;
- most recent confirmed update.

Connections appear only when AgentOS has a typed relationship, such as a declared dependency, shared runner lease, linked task, or explicit handoff. Visual proximity does not imply a relationship.

Single-clicking a project opens its inspector. Double-clicking enters the project's focused graph. Dragging projects supports exploration, but the constellation retains deterministic starting positions and a reset action.

### Level 2: focused project graph

The focused graph uses stable task-run anchors. Each task expands into an agent cluster containing current and historical attempts. Directional gates and outputs sit along the task's execution path.

The first view prioritizes active work, blockers, pending input, and human-only gates. Completed history is faded and aggregated until filters, zoom, or focus reveal it.

### Selection, focus, and inspection

- Single-click selects a node and opens the right-hand inspector.
- Double-click focuses the node and expands its local incoming and outgoing graph.
- Escape returns to the preceding focus level.
- The inspector provides node metadata, live status, elapsed time, current bounded activity, incoming relationships, outgoing relationships, evidence references, and presentation actions.
- Presentation actions are `Follow`, `Focus`, `Pin` or `Unpin`, and `Reset Layout`.
- Operational mutations are not exposed by the first Work Map slice.

A pointer movement threshold of 8 points distinguishes click from drag. Crossing that threshold cancels click inspection for the current gesture. Double-click focus therefore cannot fire from a completed drag.

`Follow` keeps the viewport centred on the selected live node as confirmed layout updates move it. It is a presentation-only mode and stops when the user pans manually or presses Escape.

### Dragging and physical behaviour

Nodes track the pointer 1:1 from the grabbed offset. Connected unpinned nodes yield with collision resistance while stable task anchors and pinned nodes remain fixed. Edges stay attached continuously.

On release, the dragged node hands its velocity to a critically damped settling spring. The initial tuning target is damping ratio `1.0` and response `0.35` seconds. Momentum may influence the resting position, but the graph does not add decorative bounce.

Dragging is always interruptible. A user can grab a settling node and redirect it immediately. Reduced Motion keeps direct dragging but replaces spring settling and graph repositioning with immediate placement.

## Graph model

### Node types

| Node | Meaning |
| --- | --- |
| `project` | Project identity and cross-project cluster |
| `task_run` | One durable workflow execution and its frozen contract |
| `agent_attempt` | Codex execution session, retry, review agent, or subagent |
| `gate` | Admission, test, security, compliance, review, or human gate evaluation |
| `artifact` | Evidence envelope, patch, report, pull request, or other referenced output |
| `runner` | Runner, task container, or lease when operationally relevant |
| `human_input` | Question, response, decision, or named authority boundary |
| `history_group` | Deterministic aggregation of older nodes hidden by the current projection |

An `agent_attempt` may carry a `parentAttemptID` to represent delegation or subagent ownership. Retries remain separate attempts beneath the same task run.

### Relationship types

| Relationship | Meaning |
| --- | --- |
| `contains` | Project contains a task run, or task run contains an attempt |
| `executes` | Runner or agent attempt executes declared work |
| `delegates_to` | Agent attempt creates or hands bounded work to a child attempt |
| `evaluates` | Gate evaluates a run, attempt, evidence set, or external state |
| `produces` | Attempt or gate produces an artifact or evidence envelope |
| `blocks` | Node prevents another node or transition from advancing |
| `waits_on` | Node requires input, evidence, capacity, or authority |
| `hands_off_to` | Work moves to another agent, system, or human boundary |

Relationships are directional, typed, and backed by AgentOS state or audit events. Unknown relationships remain unresolved in the inspector and are never guessed as graph edges.

## Visual language

- Blue represents active execution.
- Purple represents policy, evidence, and human gates.
- Orange represents waiting or blocked work.
- Green represents confirmed completion.
- Red represents failure, cancellation, or security stop.
- Grey represents inactive or historical context.

Colour is always paired with an icon, status text, and line pattern. Active edges are solid and heavier. Waiting or blocked edges are dashed. Historical edges are lower contrast. Quarantined artifacts appear as restricted nodes without exposing their contents.

Continuous decorative animation is avoided. Live change may use a short state transition, but nodes do not pulse indefinitely. Keyboard-initiated navigation is immediate.

## Filters and history

The filter bar provides:

- live, 24-hour, 7-day, 30-day, or all-history range;
- project, task, agent, runner, gate, and status filters;
- search by stable identifier or title;
- toggles for completed history, artifacts, runners, and human input.

Full history is retained by AgentOS and remains queryable. The default visible-node budget is 250 nodes and 500 edges. When a projection exceeds that budget, the client collapses the oldest completed subgraphs into stable `history_group` nodes. Filtering, zooming, or focusing expands a group without changing the underlying history.

## Architecture

```mermaid
flowchart LR
    API["AgentOS API<br/>Snapshot + audit events"] --> REPO["WorkMapRepository<br/>Sequence and stale-state reducer"]
    REPO --> PROJ["GraphProjection<br/>Filters, range, aggregation"]
    PROJ --> LAYOUT["StructuredLayoutEngine<br/>Anchors, physics, pins"]
    LAYOUT --> CANVAS["WorkGraphCanvas<br/>Grid and typed edges"]
    LAYOUT --> NODES["Accessible SwiftUI nodes"]
    NODES --> INSPECTOR["WorkMapInspector"]
    PREFS["Presentation preferences<br/>Viewport, filters, pins"] --> LAYOUT
```

### Components

#### `WorkMapView`

Owns the stable feature layout, switches between constellation and project focus, and hosts controls plus the inspector.

#### `ProjectConstellationView`

Renders cross-project clusters and confirmed cross-project relationships.

#### `ProjectWorkGraphView`

Renders one project's structured task, agent, gate, and artifact graph.

#### `WorkMapRepository`

Provides a graph snapshot, applies ordered events, detects sequence gaps, exposes stale or reconnecting state, and supports a preview fixture implementation before the live API exists.

#### `GraphProjection`

Applies filters, time range, search, visibility rules, and deterministic historical aggregation. It produces stable node and edge identifiers for rendering and accessibility.

#### `StructuredLayoutEngine`

Places stable task anchors, expands nested agent clusters, respects pinned positions, resolves collisions, and computes the canonical reset layout. It has no authority to mutate workflow data.

#### `WorkGraphCanvas`

Uses SwiftUI `Canvas` for the background grid and edges. Nodes remain real SwiftUI controls layered above the Canvas for pointer interaction, keyboard focus, context menus, and VoiceOver.

#### `WorkMapInspector`

Shows selected-node detail and exposes incoming and outgoing relationships as text. This is the accessible alternative to relying on visual lines alone.

## State ownership

- AgentOS and Postgres own projects, tasks, runs, attempts, gates, evidence, artifacts, messages, approvals, and audit events.
- `WorkMapRepository` owns the current client snapshot and event cursor.
- `WorkMapView` owns scene-scoped selection, focus, filters, pan, and zoom.
- The layout engine owns ephemeral positions and velocities.
- Pinned positions are durable presentation preferences keyed by project and node identifier. V1 stores them locally on the Mac; future clients may synchronize them without placing them in canonical workflow state.

## Data flow and recovery

1. The client requests a versioned graph snapshot containing a sequence number.
2. The client subscribes to ordered graph-relevant audit events after that sequence.
3. `WorkMapRepository` applies idempotent events to the snapshot.
4. `GraphProjection` derives the visible graph from confirmed state and current filters.
5. The layout engine reuses stable positions, applies pins, and settles changed clusters.
6. The Canvas and accessible node layer render the projection.

If the stream disconnects, the map keeps the last confirmed state, stops live-state motion, and displays `Reconnecting — last update <time>`. A sequence gap or irreconcilable event requests a fresh snapshot. Duplicate, delayed, and replayed events cannot duplicate nodes or edges.

## Failure and empty states

- No configured projects: explain how to add the first project.
- No matching nodes: preserve filters and offer `Clear Filters`.
- Repository unavailable: show the last confirmed state if present and label it stale.
- Snapshot unavailable with no cache: show a bounded error state and retry control.
- Sequence gap: pause graph updates, reconcile from a new snapshot, then resume.
- Missing authority or restricted artifact: show a restricted node and safe summary only.
- Layout instability: stop physics, retain current positions, and offer `Reset Layout`.
- Projection above budget: aggregate completed history; never silently discard it.

## Accessibility and platform behaviour

- Every visible node is keyboard-focusable and has a label containing type, title, status, and project.
- Tab traverses visible nodes in deterministic projection order.
- Return opens the inspector.
- Space focuses the selected node's local subgraph.
- Arrow keys move to the nearest related node in the requested direction.
- Escape returns to the previous focus level.
- Menu and toolbar commands expose search, filters, zoom, follow, focus, pin, and reset.
- The inspector lists all visible incoming and outgoing relationships for VoiceOver.
- Increased Contrast uses defined borders and near-solid surfaces.
- Reduced Transparency removes material blur.
- Reduced Motion removes spring settling and animated repositioning while retaining direct manipulation and state feedback.

## Security and privacy

- Work Map consumes safe summaries and artifact references, not secrets or raw unfiltered logs.
- Agent prompts, credentials, tokens, private keys, and credential-bearing command output never become node labels or inspector content.
- Quarantined artifacts remain restricted even when their existence is visible.
- Selecting, dragging, filtering, focusing, or pinning cannot issue runner, provider, repository, merge, deployment, or production commands.
- External links open explicit records but do not grant additional authority.

## Testing and acceptance

### Deterministic tests

- Project, run, attempt, gate, artifact, runner, and human-input nodes project correctly.
- Each relationship type has the correct direction and stable identifier.
- Nested attempts preserve parent ownership across retries and replay.
- Filters, search, time ranges, and historical aggregation are deterministic.
- Layout reset produces the same canonical layout for the same projection.

### Event and recovery tests

- Duplicate, delayed, out-of-order, and missing events reconcile without duplicate nodes or edges.
- Disconnect freezes the last confirmed state and marks it stale.
- Reconnection resumes from the last contiguous sequence or replaces state with a fresh snapshot.
- Pinned presentation positions survive graph refresh without affecting workflow state.

### Interaction and accessibility tests

- Dragging tracks the pointer from the grabbed offset and remains interruptible.
- Connected unpinned nodes yield; task anchors and pinned nodes remain stable.
- Single-click inspection and double-click focus are distinct and reversible.
- Pin, unpin, reset, pan, zoom, filter, and search work through visible controls and keyboard commands.
- VoiceOver can identify every visible node and enumerate its visible relationships.
- Light, Dark, Increased Contrast, Reduced Transparency, and Reduced Motion modes remain legible.

### Performance target

On the development Mac, the graph must sustain an average of at least 55 frames per second during pan and drag with 250 visible nodes and 500 visible edges, while input feedback begins within 100 milliseconds. Projections larger than that budget must aggregate completed history before rendering.

### End-to-end proof

A synthetic multi-project fixture demonstrates:

- a cross-project constellation;
- a task with a parent agent and delegated subagent;
- an active gate, a failed gate, remediation, and a human-input wait;
- evidence and pull-request artifacts;
- full-history filtering and aggregation;
- free dragging, pinning, reset, inspection, and local focus;
- disconnect, stale-state display, snapshot reconciliation, and recovery;
- no workflow or authority mutation from any graph interaction.

## First implementation slice

The first implementation remains local and preview-backed:

1. Add `Work Map` to the native macOS sidebar.
2. Define graph node, edge, projection, and layout models.
3. Implement the two-level structured constellation with fixture data.
4. Add selection, inspector, double-click focus, free drag, pin, reset, pan, zoom, and filters.
5. Add historical aggregation and accessibility semantics.
6. Validate the deterministic, interaction, visual, accessibility, and performance contracts above.

The live `WorkMapRepository` adapter is a later slice after the AgentOS graph snapshot and event API contract is approved. Preview UI must remain labelled `Local preview` until that adapter is connected and verified.
