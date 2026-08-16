# AgentOS Work Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a preview-backed, two-level native Work Map that visualizes projects, task runs, nested agents, gates, artifacts, runners, and human handoffs without mutating canonical AgentOS workflow state.

**Architecture:** A repository supplies versioned graph snapshots and ordered events. A pure projection layer filters and aggregates graph truth; a deterministic layout engine turns the projection into stable task anchors plus physics-aware agent clusters. SwiftUI `Canvas` renders the grid and typed edges while accessible SwiftUI controls render nodes, selection, the inspector, and interaction chrome.

**Tech Stack:** Swift 6, SwiftUI, Observation, Swift Testing, XCTest performance metrics, SwiftPM, macOS 14+

## Global Constraints

- Minimum deployment target remains macOS 14.
- Add no third-party graph, animation, persistence, or networking dependency.
- Work Map is read-only: no graph interaction may mutate task, run, gate, approval, runner, repository, provider, deployment, or production state.
- Preview-backed UI must visibly say `Local preview` until a live repository adapter is approved and verified.
- Full history stays queryable; the default drawing budget is 250 nodes and 500 edges.
- Pointer movement must cross 8 points before a gesture becomes a drag.
- Default settling motion targets damping ratio `1.0` and response `0.35` seconds; Reduced Motion places nodes without spring settling.
- Every status must combine colour with text, icon, or line pattern.
- Node labels and inspector summaries must never contain secrets, credentials, prompts, private keys, or raw unfiltered logs.
- Performance acceptance is at least 55 average frames per second while dragging 250 visible nodes and 500 visible edges, with press feedback beginning within 100 milliseconds on the development Mac.
- Preserve all existing uncommitted application work and stage only files belonging to the current task.

---

## File structure

| Path | Responsibility |
| --- | --- |
| `Sources/AgentOS/Models/WorkMap/WorkMapNode.swift` | Stable node identity, kind, status, metadata, and nesting |
| `Sources/AgentOS/Models/WorkMap/WorkMapEdge.swift` | Typed directional relationships |
| `Sources/AgentOS/Models/WorkMap/WorkMapSnapshot.swift` | Versioned graph snapshot and ordered event mutations |
| `Sources/AgentOS/Models/WorkMap/WorkMapFilter.swift` | Time range, search, visibility filters, and render budget |
| `Sources/AgentOS/Models/WorkMap/WorkMapLayout.swift` | Graph points, viewport, positions, pins, and scene mode |
| `Sources/AgentOS/Services/WorkMap/WorkMapRepository.swift` | Repository protocol and loading state contract |
| `Sources/AgentOS/Services/WorkMap/PreviewWorkMapRepository.swift` | Deterministic local fixture and preview event stream |
| `Sources/AgentOS/Services/WorkMap/WorkMapSnapshotReducer.swift` | Idempotent sequence and mutation reducer |
| `Sources/AgentOS/Services/WorkMap/WorkMapProjectionBuilder.swift` | Filtering, relationship closure, and historical aggregation |
| `Sources/AgentOS/Services/WorkMap/StructuredLayoutEngine.swift` | Canonical constellation and project layouts |
| `Sources/AgentOS/Services/WorkMap/WorkMapPhysicsEngine.swift` | Drag collision response and release settling targets |
| `Sources/AgentOS/Services/WorkMap/WorkMapPreferencesStore.swift` | Local JSON persistence for filters, viewport, and pins |
| `Sources/AgentOS/Stores/WorkMapStore.swift` | Main-actor feature state and user intent routing |
| `Sources/AgentOS/Views/WorkMap/WorkMapView.swift` | Stable feature root, toolbar, inspector, and mode switching |
| `Sources/AgentOS/Views/WorkMap/WorkMapControls.swift` | Search, time range, filters, zoom, and reset controls |
| `Sources/AgentOS/Views/WorkMap/ProjectConstellationView.swift` | Cross-project level |
| `Sources/AgentOS/Views/WorkMap/ProjectWorkGraphView.swift` | Focused project level |
| `Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift` | Grid, typed edges, arrowheads, and node overlay |
| `Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift` | Accessible node presentation and gestures |
| `Sources/AgentOS/Views/WorkMap/WorkMapInspector.swift` | Selected node metadata and textual relationships |
| `Sources/AgentOS/Views/WorkMap/WorkMapStatusBanner.swift` | Loading, stale, reconnecting, empty, and error states |
| `Tests/AgentOSTests/WorkMap/*` | Domain, reducer, projection, layout, store, interaction, and acceptance tests |

---

### Task 1: Graph domain and deterministic preview fixture

**Files:**
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapNode.swift`
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapEdge.swift`
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapSnapshot.swift`
- Create: `Sources/AgentOS/Services/WorkMap/PreviewWorkMapFixture.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapGraphModelTests.swift`

**Interfaces:**
- Produces: `WorkMapNodeID`, `WorkMapNodeKind`, `WorkMapNodeStatus`, `WorkMapNode`, `WorkMapEdgeID`, `WorkMapRelationship`, `WorkMapEdge`, `WorkMapSnapshot`, `PreviewWorkMapFixture.snapshot(now:)`.
- Consumes: Existing project/task/runner terminology only; no existing store types are coupled into the graph model.

- [ ] **Step 1: Write the failing model test**

```swift
import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map graph model")
struct WorkMapGraphModelTests {
    @Test("Preview graph preserves task and subagent ownership")
    func previewOwnership() {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
        let subagent = snapshot.nodes.first { $0.id.rawValue == "attempt:filecopia:review" }

        #expect(subagent?.kind == .agentAttempt)
        #expect(subagent?.parentID == WorkMapNodeID("attempt:filecopia:builder"))
        #expect(snapshot.edges.contains {
            $0.sourceID == WorkMapNodeID("attempt:filecopia:builder") &&
            $0.targetID == WorkMapNodeID("attempt:filecopia:review") &&
            $0.relationship == .delegatesTo
        })
    }
}
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapGraphModelTests
```

Expected: FAIL because the Work Map model and fixture types do not exist.

- [ ] **Step 3: Implement the graph value types**

```swift
import Foundation

struct WorkMapNodeID: RawRepresentable, Hashable, Codable, Sendable, ExpressibleByStringLiteral {
    let rawValue: String
    init(rawValue: String) { self.rawValue = rawValue }
    init(_ rawValue: String) { self.rawValue = rawValue }
    init(stringLiteral value: String) { self.rawValue = value }
}

enum WorkMapNodeKind: String, Codable, Sendable {
    case project, taskRun, agentAttempt, gate, artifact, runner, humanInput, historyGroup
}

enum WorkMapNodeStatus: String, Codable, Sendable {
    case queued, running, waiting, blocked, passed, failed, cancelled, completed, unknown, restricted
}

struct WorkMapNode: Identifiable, Hashable, Codable, Sendable {
    let id: WorkMapNodeID
    let kind: WorkMapNodeKind
    let projectID: UUID
    let parentID: WorkMapNodeID?
    var title: String
    var subtitle: String
    var status: WorkMapNodeStatus
    var updatedAt: Date
    var metadata: [String: String]
}

enum WorkMapRelationship: String, Codable, Sendable {
    case contains, executes, delegatesTo, evaluates, produces, blocks, waitsOn, handsOffTo
}

struct WorkMapEdgeID: RawRepresentable, Hashable, Codable, Sendable {
    let rawValue: String
    init(rawValue: String) { self.rawValue = rawValue }
}

struct WorkMapEdge: Identifiable, Hashable, Codable, Sendable {
    let id: WorkMapEdgeID
    let sourceID: WorkMapNodeID
    let targetID: WorkMapNodeID
    let relationship: WorkMapRelationship
    let updatedAt: Date
}

struct WorkMapSnapshot: Hashable, Codable, Sendable {
    var sequence: Int64
    var generatedAt: Date
    var nodes: [WorkMapNode]
    var edges: [WorkMapEdge]
}
```

- [ ] **Step 4: Build the deterministic multi-project fixture**

Create `PreviewWorkMapFixture.snapshot(now:)` with stable IDs for AgentOS, FileCopia DMS, Campaign Copilot, and Portfolio. Include one running builder with a delegated review subagent, an active test gate, a blocked policy gate, a human-input wait, a completed historical task, a restricted artifact, a pull-request artifact, and runner relationships. Use the supplied `now` for every relative timestamp so the fixture is reproducible.

Extend the model test to assert that every `WorkMapNodeKind` appears, every `WorkMapRelationship` has at least one correctly directed fixture edge, all node and edge IDs are unique, and retry plus delegated-attempt parents survive a Codable snapshot round trip.

- [ ] **Step 5: Run the model test and full suite**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapGraphModelTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

Expected: the focused test and all existing tests PASS.

- [ ] **Step 6: Commit the domain slice**

```bash
git add Sources/AgentOS/Models/WorkMap Sources/AgentOS/Services/WorkMap/PreviewWorkMapFixture.swift Tests/AgentOSTests/WorkMap/WorkMapGraphModelTests.swift
git commit -m "feat: add Work Map graph domain"
```

---

### Task 2: Ordered events and repository recovery contract

**Files:**
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapRepository.swift`
- Create: `Sources/AgentOS/Services/WorkMap/PreviewWorkMapRepository.swift`
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapSnapshotReducer.swift`
- Modify: `Sources/AgentOS/Models/WorkMap/WorkMapSnapshot.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapSnapshotReducerTests.swift`

**Interfaces:**
- Consumes: `WorkMapSnapshot`, `WorkMapNode`, and `WorkMapEdge` from Task 1.
- Produces: `WorkMapRepository.loadSnapshot()`, `WorkMapRepository.events(after:)`, `WorkMapEvent`, `WorkMapMutation`, `WorkMapApplyOutcome`, and `WorkMapSnapshotReducer.apply(_:)`.

- [ ] **Step 1: Write failing sequence tests**

```swift
@Suite("Work Map snapshot reducer")
struct WorkMapSnapshotReducerTests {
    @Test("Duplicate events are ignored and gaps request reconciliation")
    func sequenceHandling() {
        let snapshot = WorkMapSnapshot(sequence: 10, generatedAt: .now, nodes: [], edges: [])
        var reducer = WorkMapSnapshotReducer(snapshot: snapshot)
        let node = WorkMapNode(id: "project:one", kind: .project, projectID: UUID(), parentID: nil, title: "One", subtitle: "", status: .running, updatedAt: .now, metadata: [:])

        #expect(reducer.apply(WorkMapEvent(sequence: 11, mutation: .upsertNode(node))) == .applied)
        #expect(reducer.apply(WorkMapEvent(sequence: 11, mutation: .upsertNode(node))) == .duplicate)
        #expect(reducer.apply(WorkMapEvent(sequence: 13, mutation: .upsertNode(node))) == .gap(expected: 12, received: 13))
        #expect(reducer.snapshot.sequence == 11)
    }
}
```

- [ ] **Step 2: Run the test and verify the missing reducer failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapSnapshotReducerTests
```

Expected: FAIL because event and reducer types are missing.

- [ ] **Step 3: Implement event and repository contracts**

```swift
enum WorkMapMutation: Hashable, Sendable {
    case upsertNode(WorkMapNode)
    case removeNode(WorkMapNodeID)
    case upsertEdge(WorkMapEdge)
    case removeEdge(WorkMapEdgeID)
}

struct WorkMapEvent: Hashable, Sendable {
    let sequence: Int64
    let mutation: WorkMapMutation
}

enum WorkMapApplyOutcome: Equatable, Sendable {
    case applied
    case duplicate
    case gap(expected: Int64, received: Int64)
}

protocol WorkMapRepository: Sendable {
    func loadSnapshot() async throws -> WorkMapSnapshot
    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error>
}
```

Implement `WorkMapSnapshotReducer` so it ignores `sequence <= snapshot.sequence`, returns a gap without mutation when `sequence != snapshot.sequence + 1`, removes incident edges when a node is removed, and sorts nodes and edges by stable ID after every applied mutation.

- [ ] **Step 4: Implement the preview repository**

`PreviewWorkMapRepository` returns `PreviewWorkMapFixture.snapshot(now:)` and a finite `AsyncThrowingStream` supplied by its initializer. Default construction emits no events and finishes cleanly. Tests can inject exact events and errors.

- [ ] **Step 5: Run focused and full tests**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapSnapshotReducerTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

Expected: PASS.

- [ ] **Step 6: Commit the repository contract**

```bash
git add Sources/AgentOS/Models/WorkMap/WorkMapSnapshot.swift Sources/AgentOS/Services/WorkMap/WorkMapRepository.swift Sources/AgentOS/Services/WorkMap/PreviewWorkMapRepository.swift Sources/AgentOS/Services/WorkMap/WorkMapSnapshotReducer.swift Tests/AgentOSTests/WorkMap/WorkMapSnapshotReducerTests.swift
git commit -m "feat: add Work Map event recovery"
```

---

### Task 3: Filters, relationship closure, and historical aggregation

**Files:**
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapFilter.swift`
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapProjectionBuilder.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapProjectionBuilderTests.swift`

**Interfaces:**
- Consumes: Task 1 graph values and Task 2 snapshots.
- Produces: `WorkMapTimeRange`, `WorkMapFilter`, `WorkMapRenderBudget`, `WorkMapProjection`, and `WorkMapProjectionBuilder.build(snapshot:filter:budget:now:)`.

- [ ] **Step 1: Write failing projection tests**

Test three behaviours with small fixtures: a `.live` filter keeps running, waiting, blocked, and their required ancestors; hidden artifacts remove their incident edges; a budget of four nodes collapses the oldest completed task subgraph into one deterministic `historyGroup` node whose metadata contains the hidden node count.

```swift
let projection = WorkMapProjectionBuilder.build(
    snapshot: snapshot,
    filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil),
    budget: WorkMapRenderBudget(maxNodes: 4, maxEdges: 6),
    now: now
)
#expect(projection.nodes.count <= 4)
#expect(projection.nodes.contains { $0.kind == .historyGroup })
```

- [ ] **Step 2: Run the focused test and verify failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapProjectionBuilderTests
```

- [ ] **Step 3: Implement filters and projection**

Make `WorkMapNodeKind` and `WorkMapNodeStatus` conform to `CaseIterable`. Define `WorkMapTimeRange` cases `live`, `hours24`, `days7`, `days30`, and `all`; calculate each non-live historical cutoff from the injected `now`. `WorkMapFilter.default` uses `.live`, an empty query, all statuses, all kinds, no project, and no runner restriction. `WorkMapRenderBudget.default` is exactly 250 nodes and 500 edges. Search title, subtitle, stable ID, and safe metadata values case-insensitively. After direct filtering, retain ancestor nodes and edges required to explain each visible node.

Historical aggregation must sort completed task roots by `(updatedAt, id.rawValue)`, hide the oldest complete subgraphs until both budgets fit, and create IDs in the form `history:<project-uuid>:<first-hidden-id>:<count>`.

- [ ] **Step 4: Run projection and full tests**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapProjectionBuilderTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

- [ ] **Step 5: Commit the projection slice**

```bash
git add Sources/AgentOS/Models/WorkMap/WorkMapFilter.swift Sources/AgentOS/Models/WorkMap/WorkMapNode.swift Sources/AgentOS/Services/WorkMap/WorkMapProjectionBuilder.swift Tests/AgentOSTests/WorkMap/WorkMapProjectionBuilderTests.swift
git commit -m "feat: project filtered Work Map history"
```

---

### Task 4: Deterministic layout and local presentation preferences

**Files:**
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapLayout.swift`
- Create: `Sources/AgentOS/Services/WorkMap/StructuredLayoutEngine.swift`
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapPreferencesStore.swift`
- Test: `Tests/AgentOSTests/WorkMap/StructuredLayoutEngineTests.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapPreferencesStoreTests.swift`

**Interfaces:**
- Consumes: `WorkMapProjection` from Task 3.
- Produces: `WorkMapPoint`, `WorkMapViewport`, `WorkMapSceneMode`, `WorkMapLayout`, `StructuredLayoutEngine.canonicalLayout(for:mode:pins:)`, and `WorkMapPreferencesStore`.

- [ ] **Step 1: Write failing determinism and pin tests**

```swift
@Test("Canonical layout is stable and pins win")
func deterministicPins() {
    let first = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])
    let second = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])
    #expect(first == second)

    let pin = WorkMapPoint(x: 420, y: 180)
    let pinned = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [projectID: pin])
    #expect(pinned.positions[projectID] == pin)
    #expect(pinned.pinnedNodeIDs == [projectID])
}
```

Add a preferences round-trip test using `UserDefaults(suiteName:)`, then remove the suite's persistent domain in test cleanup.

- [ ] **Step 2: Run tests and verify missing layout failures**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter StructuredLayoutEngineTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapPreferencesStoreTests
```

- [ ] **Step 3: Implement canonical layouts**

Use `WorkMapPoint` with `Double x/y` rather than `CGPoint` in persisted models. Constellation layout places projects on deterministic rings sorted by stable ID. Project mode places task roots in a fixed left rail, attempts in nested centre clusters, gates to the right, and outputs/human input after gates. Apply pins last and mark them in `pinnedNodeIDs`.

```swift
struct WorkMapPoint: Hashable, Codable, Sendable {
    var x: Double
    var y: Double
}

struct WorkMapViewport: Hashable, Codable, Sendable {
    var offset: WorkMapPoint
    var scale: Double

    static let `default` = WorkMapViewport(offset: .init(x: 0, y: 0), scale: 1)
}

enum WorkMapSceneMode: Hashable, Codable, Sendable {
    case constellation
    case project(WorkMapNodeID)
}

struct WorkMapLayout: Equatable, Sendable {
    var positions: [WorkMapNodeID: WorkMapPoint]
    var pinnedNodeIDs: Set<WorkMapNodeID>
}
```

- [ ] **Step 4: Implement preferences storage**

Persist one Codable `WorkMapPresentationPreferences` JSON value under `agentos.work-map.preferences.v1`. It contains filter, viewport, and `[String: WorkMapPoint]` pins keyed by project scope and node ID. Decode failure returns defaults and never deletes graph truth.

- [ ] **Step 5: Run focused and full tests**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter StructuredLayoutEngineTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapPreferencesStoreTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

- [ ] **Step 6: Commit layout and preferences**

```bash
git add Sources/AgentOS/Models/WorkMap/WorkMapLayout.swift Sources/AgentOS/Services/WorkMap/StructuredLayoutEngine.swift Sources/AgentOS/Services/WorkMap/WorkMapPreferencesStore.swift Tests/AgentOSTests/WorkMap/StructuredLayoutEngineTests.swift Tests/AgentOSTests/WorkMap/WorkMapPreferencesStoreTests.swift
git commit -m "feat: lay out Work Map constellations"
```

---

### Task 5: Work Map feature shell and cross-project constellation

**Files:**
- Modify: `Sources/AgentOS/Models/AppSection.swift`
- Modify: `Sources/AgentOS/Views/SidebarView.swift`
- Modify: `Sources/AgentOS/Views/ContentView.swift`
- Create: `Sources/AgentOS/Stores/WorkMapStore.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapView.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapControls.swift`
- Create: `Sources/AgentOS/Views/WorkMap/ProjectConstellationView.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapStatusBanner.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapStoreTests.swift`

**Interfaces:**
- Consumes: repository, reducer, projection, layout, and preferences from Tasks 2–4.
- Produces: `WorkMapStore.load()`, `select(_:)`, `focusProject(_:)`, `clearFocus()`, `updateFilter(_:)`, plus the first navigable `Work Map` UI.

- [ ] **Step 1: Write failing store state tests**

Test that `load()` transitions `idle → loading → loaded`, produces a constellation projection, labels the source as local preview, selects without focusing, double-click intent focuses a project, and `clearFocus()` returns to constellation mode.

```swift
@MainActor
@Test("Selection and focus are separate")
func selectionAndFocus() async throws {
    let store = WorkMapStore(repository: PreviewWorkMapRepository())
    await store.load()
    let projectID = try #require(store.projection.nodes.first { $0.kind == .project }?.id)
    store.select(projectID)
    #expect(store.selectedNodeID == projectID)
    #expect(store.mode == .constellation)
    store.focusProject(projectID)
    #expect(store.mode == .project(projectID))
}
```

- [ ] **Step 2: Run the store test and verify failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapStoreTests
```

- [ ] **Step 3: Implement the main-actor store**

Use an `@Observable @MainActor final class WorkMapStore`. Store only graph and presentation state. Do not pass `AgentOSStore` into Work Map. Define `enum WorkMapAuthority: Equatable, Sendable { case readOnly }` and expose `let authority: WorkMapAuthority = .readOnly`; there is deliberately no workflow mutation capability. Its initializer is `init(repository: any WorkMapRepository, preferences: WorkMapPreferencesStore = .init())`. `load()` obtains a snapshot, builds the projection and canonical layout, then begins consuming repository events in a cancellable `Task`.

- [ ] **Step 4: Add the sidebar destination and root view**

Add `case workMap` with title `Work Map` and icon `point.3.connected.trianglepath.dotted`. Place it under the sidebar's Work section between Overview and Inbox. Add the `ContentView` switch case.

`WorkMapView` owns `@State private var store = WorkMapStore(repository: PreviewWorkMapRepository())`, shows `Local preview`, and keeps one stable `HSplitView`: graph content on the left and an inspector placeholder on the right only when selection exists.

- [ ] **Step 5: Render the constellation and controls**

Render project nodes using positions from `store.layout`; each cluster includes active-task count, active/waiting-agent count, current gate or blocker, pending-human count, and last confirmed update. Draw only typed cross-project edges from the fixture. Add time-range buttons, search, zoom controls, and `Reset Layout`. Do not add graph physics yet. Project single-click calls `select`; a double-tap gesture calls `focusProject`.

- [ ] **Step 6: Run tests, build, and launch**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
./script/build_and_run.sh --verify
```

Expected: all tests PASS and Work Map opens from the native sidebar with `Local preview` visible.

- [ ] **Step 7: Commit the feature shell**

```bash
git add Sources/AgentOS/Models/AppSection.swift Sources/AgentOS/Views/SidebarView.swift Sources/AgentOS/Views/ContentView.swift Sources/AgentOS/Stores/WorkMapStore.swift Sources/AgentOS/Views/WorkMap Tests/AgentOSTests/WorkMap/WorkMapStoreTests.swift
git commit -m "feat: add Work Map project constellation"
```

---

### Task 6: Focused project graph, typed edges, and inspector

**Files:**
- Create: `Sources/AgentOS/Views/WorkMap/ProjectWorkGraphView.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapInspector.swift`
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapVisualStyle.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapVisualStyleTests.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapInspectorTests.swift`

**Interfaces:**
- Consumes: `WorkMapStore.projection`, `layout`, `selectedNodeID`, and focus methods.
- Produces: typed edge styling, accessible node controls, focused project rendering, and textual incoming/outgoing relationship summaries.

- [ ] **Step 1: Write failing visual semantics tests**

Assert `.running` uses the active semantic role and solid edge pattern, `.blocks` uses blocked role and dashed pattern, completed history uses faded role, and inspector relationships sort by relationship then neighbouring node title.

```swift
#expect(WorkMapVisualStyle.edgePattern(for: .blocks) == .dashed)
#expect(WorkMapVisualStyle.nodeRole(for: .restricted) == .restricted)
```

- [ ] **Step 2: Run focused tests and verify failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapVisualStyleTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapInspectorTests
```

- [ ] **Step 3: Implement `WorkMapVisualStyle`**

Return semantic `Color` values only in the SwiftUI-facing extension. Keep status role and edge pattern as pure enums so tests do not compare platform colours. Provide icon names and human-readable labels for every node status and relationship.

- [ ] **Step 4: Render Canvas edges and SwiftUI nodes**

`WorkGraphCanvas` uses `Canvas` for the grid, cubic edge paths, arrowheads, and dashed patterns. Layer `WorkMapNodeView` instances in a `ZStack` above Canvas so each node is focusable, has a context menu, and exposes an accessibility label: `"<kind>, <title>, <status>, <project>"`.

- [ ] **Step 5: Implement the inspector**

Show safe metadata rows, current status, elapsed time when supplied, current bounded activity, evidence references, incoming relationships, outgoing relationships, and `Follow`, `Focus`, `Pin/Unpin`, and `Reset Layout` buttons. Restricted nodes show only title, restriction status, and safe summary. External record links require an explicit click, open the referenced record only, and never change Work Map authority.

- [ ] **Step 6: Wire project mode and visual verification**

Double-click a project from the constellation, confirm stable task anchors and nested agent/gate/output nodes, select each node type, and verify the inspector updates without moving the layout.

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
./script/build_and_run.sh --verify
```

- [ ] **Step 7: Commit focused graph rendering**

```bash
git add Sources/AgentOS/Models/WorkMap/WorkMapVisualStyle.swift Sources/AgentOS/Views/WorkMap/ProjectWorkGraphView.swift Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift Sources/AgentOS/Views/WorkMap/WorkMapInspector.swift Tests/AgentOSTests/WorkMap/WorkMapVisualStyleTests.swift Tests/AgentOSTests/WorkMap/WorkMapInspectorTests.swift
git commit -m "feat: render focused Work Map graphs"
```

---

### Task 7: Direct manipulation, physics, pinning, and focus gestures

**Files:**
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapPhysicsEngine.swift`
- Create: `Sources/AgentOS/Views/WorkMap/WorkMapNodeGestureModifier.swift`
- Modify: `Sources/AgentOS/Stores/WorkMapStore.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapPhysicsEngineTests.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapGestureClassifierTests.swift`

**Interfaces:**
- Consumes: layout positions and pins from Task 4; visible nodes and edges from Tasks 3 and 6.
- Produces: `WorkMapGestureClassifier`, `WorkMapPhysicsEngine.drag(...)`, `release(...)`, store drag methods, pin/unpin/reset, and exclusive click/double-click/drag routing.

- [ ] **Step 1: Write failing gesture and physics tests**

```swift
@Test("Eight points distinguishes click from drag")
func dragThreshold() {
    #expect(WorkMapGestureClassifier.classify(dx: 5, dy: 5) == .clickCandidate)
    #expect(WorkMapGestureClassifier.classify(dx: 8, dy: 0) == .drag)
}

@Test("Pinned anchors do not yield")
func pinnedCollision() {
    let result = WorkMapPhysicsEngine.resolveDrag(
        draggedID: movingID,
        target: WorkMapPoint(x: 100, y: 100),
        layout: layout,
        pinnedNodeIDs: [anchorID],
        edges: edges
    )
    #expect(result.positions[anchorID] == layout.positions[anchorID])
    #expect(result.positions[movingID] == WorkMapPoint(x: 100, y: 100))
}
```

- [ ] **Step 2: Run focused tests and verify failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapPhysicsEngineTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapGestureClassifierTests
```

- [ ] **Step 3: Implement direct drag and collision response**

The dragged node position exactly equals its start position plus `DragGesture.Value.translation`. Resolve overlap by moving only connected, visible, unpinned neighbours away along the collision normal. Clamp each neighbour's single-step displacement to 24 points to prevent cascade jumps. Task anchors move only when they are the dragged node.

- [ ] **Step 4: Implement release velocity and reduced-motion behaviour**

Estimate velocity from `predictedEndTranslation - translation`. With normal motion, retarget unpinned affected nodes using a critically damped spring with response `0.35`. With `accessibilityReduceMotion`, write final positions immediately. Do not animate keyboard navigation.

- [ ] **Step 5: Make gestures exclusive and interruptible**

`WorkMapNodeGestureModifier` tracks press origin and cancels tap intent at the 8-point threshold. A single completed tap calls `select`, a completed double tap calls `focus`, and a completed drag calls `endDrag`. Starting a new drag cancels the current settling task and begins from the displayed position.

Background dragging pans the viewport without moving nodes. Scroll-wheel and toolbar zoom clamp scale to `0.35...2.5` around the pointer or viewport centre. Add pure tests that pan changes only `WorkMapViewport.offset`, zoom preserves the chosen anchor in scene coordinates, and neither operation changes snapshot or event sequence.

- [ ] **Step 6: Persist pins and support reset**

`pin(_:)` saves the node's current point in `WorkMapPreferencesStore`; `unpin(_:)` removes it. Exploratory positions persist only for the current scene. `resetLayout()` clears project-scope pins after confirmation only when pins exist, then recomputes the canonical layout.

- [ ] **Step 7: Run tests and manually interrupt motion**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
./script/build_and_run.sh --verify
```

Drag a connected agent cluster, release it, immediately grab the settling node again, and verify there is no jump. Enable Reduce Motion in System Settings and verify release placement is immediate.

- [ ] **Step 8: Commit direct manipulation**

```bash
git add Sources/AgentOS/Services/WorkMap/WorkMapPhysicsEngine.swift Sources/AgentOS/Views/WorkMap/WorkMapNodeGestureModifier.swift Sources/AgentOS/Stores/WorkMapStore.swift Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift Tests/AgentOSTests/WorkMap/WorkMapPhysicsEngineTests.swift Tests/AgentOSTests/WorkMap/WorkMapGestureClassifierTests.swift
git commit -m "feat: add physical Work Map interaction"
```

---

### Task 8: Live-state honesty, keyboard navigation, and complete filter controls

**Files:**
- Modify: `Sources/AgentOS/Stores/WorkMapStore.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkMapView.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkMapControls.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkMapStatusBanner.swift`
- Modify: `Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift`
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapKeyboardNavigator.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapRecoveryTests.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapKeyboardNavigatorTests.swift`

**Interfaces:**
- Consumes: repository gaps/errors, projection filters, layout geometry, and store intent methods.
- Produces: honest stale/reconnecting states, full filter controls, deterministic directional keyboard movement, and follow mode.

- [ ] **Step 1: Write failing recovery and keyboard tests**

Test that a stream error with a loaded snapshot produces `.stale(lastConfirmedAt:)`, a gap produces `.reconciling`, a snapshot failure without cached state produces `.failed(message:)`, and directional navigation chooses the connected node with the smallest positive directional distance, breaking ties by stable ID.

- [ ] **Step 2: Run focused tests and verify failure**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapRecoveryTests
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --filter WorkMapKeyboardNavigatorTests
```

- [ ] **Step 3: Implement repository state handling**

Define `WorkMapLoadingState` cases `idle`, `loading`, `loaded`, `stale(lastConfirmedAt:)`, `reconciling`, `layoutUnstable`, and `failed(message:)`. Freeze the last projection during stale and reconciling states. Never advance sequence or status on a gap. A retry loads a new snapshot and preserves compatible pins. If physics produces a non-finite point or fails its settling bound, stop physics, retain the last finite positions, enter `layoutUnstable`, and offer `Reset Layout`.

- [ ] **Step 4: Complete filters and history controls**

Wire live, 24-hour, 7-day, 30-day, and all-history ranges; project, task, agent, runner, gate, and status filters; search; and toggles for completed history, artifacts, runners, and human input. With no configured projects, show first-project guidance. When configured projects have no matching nodes, keep controls visible and show `Clear Filters`.

- [ ] **Step 5: Implement keyboard and follow behaviour**

Tab uses projection order. Return selects and opens the inspector. Space focuses the selected local subgraph. Arrow keys call `WorkMapKeyboardNavigator`. Escape exits follow, then local focus, then project focus in that order. Follow recentres only on confirmed layout updates and stops on manual pan.

- [ ] **Step 6: Verify accessibility variants**

Use semantic colours and environment values for Reduce Motion, Reduce Transparency, and Increased Contrast. With transparency reduced, replace material surfaces with solid system backgrounds. Confirm every node exposes type, title, status, and project, and inspector relationship lists are readable by VoiceOver.

- [ ] **Step 7: Run all tests and launch**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
./script/build_and_run.sh --verify
```

- [ ] **Step 8: Commit resilience and access**

```bash
git add Sources/AgentOS/Stores/WorkMapStore.swift Sources/AgentOS/Views/WorkMap Sources/AgentOS/Services/WorkMap/WorkMapKeyboardNavigator.swift Tests/AgentOSTests/WorkMap/WorkMapRecoveryTests.swift Tests/AgentOSTests/WorkMap/WorkMapKeyboardNavigatorTests.swift
git commit -m "feat: harden Work Map navigation and recovery"
```

---

### Task 9: Acceptance fixture, performance evidence, documentation, and final visual QA

**Files:**
- Create: `Tests/AgentOSTests/WorkMap/WorkMapAcceptanceTests.swift`
- Create: `Tests/AgentOSTests/WorkMap/WorkMapPerformanceTests.swift`
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-08-15-agentos-work-map.md`

**Interfaces:**
- Consumes: the complete preview Work Map feature.
- Produces: synthetic acceptance coverage, projection/layout timing evidence, user-facing run instructions, and a checked-off plan.

- [x] **Step 1: Write the synthetic acceptance test**

Load the preview fixture through `PreviewWorkMapRepository`, apply ordered events for a failed gate, remediation attempt, human-input wait, evidence production, and PR handoff, then assert:

```swift
#expect(store.projection.nodes.contains { $0.parentID == builderID && $0.kind == .agentAttempt })
#expect(store.projection.edges.contains { $0.relationship == .blocks })
#expect(store.projection.nodes.contains { $0.kind == .humanInput && $0.status == .waiting })
#expect(store.projection.nodes.contains { $0.kind == .artifact && $0.metadata["artifactType"] == "pull_request" })
#expect(store.authority == .readOnly)
```

Also test disconnect → stale → fresh snapshot reconciliation with no duplicated IDs.

Drive store intents for selection, focus, drag, pin, unpin, reset, pan, zoom, filtering, and search, then assert the repository fixture snapshot, sequence, node statuses, gate outcomes, and authority are unchanged.

- [x] **Step 2: Add projection and layout performance measurements**

Use an `XCTestCase` with a deterministic 250-node, 500-edge fixture. Measure `WorkMapProjectionBuilder.build` plus `StructuredLayoutEngine.canonicalLayout`. Record the baseline in the test output; do not assert a machine-specific wall-clock threshold in CI.

```swift
final class WorkMapPerformanceTests: XCTestCase {
    func testProjectionAndLayoutPerformance() {
        let snapshot = PreviewWorkMapFixture.performanceSnapshot(nodeCount: 250, edgeCount: 500)
        measure {
            let projection = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: .default, budget: .default, now: snapshot.generatedAt)
            _ = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])
        }
    }
}
```

- [x] **Step 3: Run the complete automated suite**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

Expected: all domain, reducer, projection, layout, store, interaction, recovery, accessibility-helper, acceptance, and existing AgentOS tests PASS.

- [ ] **Step 4: Record UI performance**

```bash
./script/build_and_run.sh --verify
xcrun xctrace record --template "Animation Hitches" --time-limit 20s --output /private/tmp/AgentOS-WorkMap.trace --attach AgentOS
```

During the trace, open the 250-node performance fixture, pan continuously, and drag a connected agent cluster. Inspect the trace for average frame rate of at least 55 FPS and verify visible press feedback starts within 100 ms. Record the measured values under this task in the plan before checking it off.

- [ ] **Step 5: Complete the visual and accessibility matrix**

Capture and inspect these exact states at the default 1280×800 window size:

- Light and Dark Mode constellation;
- focused project graph with inspector;
- live, blocked, failed, completed, unknown, and restricted nodes;
- stale/reconnecting banner;
- all-history aggregation and empty-filter state;
- Increased Contrast;
- Reduced Transparency;
- Reduced Motion after a drag release;
- keyboard-only selection and focus;
- VoiceOver node label plus incoming/outgoing relationship list.

Any failure remains unchecked and routes back to the owning task.

- [x] **Step 6: Update README and record plan evidence**

Document the Work Map preview scope, controls, keyboard shortcuts, `Local preview` limitation, test command, run command, and the fact that graph interaction is read-only. Add the measured performance result and screenshot paths to this plan.

- [x] **Step 7: Final clean verification**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
./script/build_and_run.sh --verify
git diff --check
git status --short
```

Expected: tests, build, and process verification PASS; no whitespace errors; status contains only the intended Task 9 files plus any preserved pre-existing uncommitted files.

- [x] **Step 8: Commit acceptance evidence and docs**

```bash
git add Tests/AgentOSTests/WorkMap/WorkMapAcceptanceTests.swift Tests/AgentOSTests/WorkMap/WorkMapPerformanceTests.swift README.md docs/superpowers/plans/2026-08-15-agentos-work-map.md
git commit -m "test: verify Work Map acceptance"
```

#### Task 9 evidence — 2026-08-16

- Automated acceptance: the final `swift test --disable-sandbox -q` run passed 123 tests in 15 Swift Testing suites plus the XCTest performance case.
- Deterministic performance fixture: exactly 250 nodes and 500 edges. The final XCTest run measured projection plus layout at an average of `0.004 s` over ten iterations. This is output evidence only; the test has no machine-specific threshold.
- Bundle verification: `./script/build_and_run.sh --verify` built, launched, and found the feature bundle process.
- Initial UI trace boundary: before the fix-round route existed, `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun xctrace record --template "Animation Hitches" --time-limit 20s --output /private/tmp/AgentOS-WorkMap.trace --attach 64538` attached successfully, but did not finish after the time limit and grew an unusable 26 GB temporary trace. The process was stopped and the temporary artifact removed; no metric was claimed.
- Fix-round route: launching the verified bundle with `--work-map-performance-preview` now loads one synthetic focused project whose tested projection/layout contains exactly 250 nodes and 500 edges. The banner says `Local performance preview`, authority remains read-only, and no live/production adapter is present.
- Fix-round trace attempt: a file-capped five-second `Animation Hitches` trace attached to PID `68618`, the actual `--work-map-performance-preview` process. Instruments again exceeded its time limit and grew a 9.2 GB unusable trace; an external watchdog terminated it and the artifact was removed. The Mac locked before direct interaction, so no FPS or press-latency value is claimed.
- Post-fix native pass: the unlocked Mac launched `--work-map-performance-preview` as PID `4908`; the UI directly reported `250 nodes · 500 confirmed relationships`. A guarded five-second `Animation Hitches` trace completed at 85 MB while one node drag and one canvas pan were performed. It contained no `potential-hangs` rows. The interaction was not continuous enough to derive an honest average FPS or sub-100 ms press-latency value, so Step 4 remains open. The raw trace and TOC were deleted because Instruments captured credential-bearing process environment metadata; only credential-free hitch, frame-wait, and hang table exports remain in `/private/tmp`.
- Direct captures are `1229×768`, the window size exposed by the available native UI tooling, not the required `1280×800`:
  - `/private/tmp/AgentOS-WorkMap-dark-constellation.png`
  - `/private/tmp/AgentOS-WorkMap-dark-focused-inspector.png`
  - `/private/tmp/AgentOS-WorkMap-dark-all-history.png`
  - `/private/tmp/AgentOS-WorkMap-dark-empty-filter.png`
  - `/private/tmp/AgentOS-WorkMap-dark-all-statuses.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-dark-constellation.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-dark-focused.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-light-constellation.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-light-focused.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-light-increased-contrast.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-light-reduced-transparency.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-light-reduced-motion-drag.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-keyboard-selection.png`
  - `/private/tmp/AgentOS-WorkMap-postfix-keyboard-focus.png`
  - `/private/tmp/AgentOS-WorkMap-voiceover-performance.png`

| Matrix state | Evidence level | Result |
| --- | --- | --- |
| Dark Mode constellation | Post-fix direct screenshot and accessibility tree | Verified at `1229×768` |
| Focused project graph with inspector | Post-fix direct screenshots in Dark and Light Mode | Inspector-width-aware framing verified without peripheral clipping at `1229×768` |
| Running, waiting, blocked, failed, completed, restricted | Direct screenshot and accessibility tree | Verified in live and all-history focused views |
| Unknown status | Source and visual-semantics test | Not directly rendered by the preview fixture |
| All-history aggregation and empty-filter state | Pre-fix direct screenshots; post-fix store/source/test evidence | The `1229×768` all-history screenshot contains the stale child inspector; post-fix inspector clearing is store/source/test verified, but no direct post-fix screenshot was available because the Mac locked |
| Stale and reconnecting banners | Recovery tests and source inspection | Not directly captured in the default preview app |
| Keyboard-only selection and focus | Direct keyboard session, screenshot, and accessibility tree | Tab/arrow/Return selection, Space local focus, visible `Focused on` state, and ordered Escape unwind verified |
| Node label and incoming/outgoing relationship list | VoiceOver enabled for a direct navigation pass plus accessibility tree | VoiceOver navigation reached `Performance Node 57`; its type, title, status, project, incoming relationships, and outgoing relationship were exposed. Audio output was not recorded. |
| Light Mode | Post-fix direct constellation and focused screenshots | Verified at `1229×768` after relaunch under Light appearance |
| Increased Contrast | Post-fix direct running-app screenshot | Verified with solid surfaces and explicit high-contrast boundaries |
| Reduced Transparency | Post-fix direct running-app screenshot | Verified with material effects replaced by solid system surfaces |
| Reduced Motion after release | Runtime setting, native drag, screenshot, and physics/store tests | Runtime branch exercised directly; Computer Use capture latency prevents a sub-frame timing claim |
| Exact `1280×800` matrix | None | Unverified; native capture tooling exposed `1229×768` |

Task 9 and the overall completion gate remain open because the 250-node/500-edge UI interaction target still lacks a continuous-workload FPS and press-latency measurement, the capture environment exposes `1229×768` rather than the required exact `1280×800`, and stale/reconnecting plus unknown-status states remain indirect rather than direct native captures.

---

## Completion gate

The preview-backed Work Map slice is complete only when all nine task commits exist, the full test suite passes, the app bundle launches, the accessibility and visual matrix is complete, the 250-node/500-edge interaction target is measured, graph interactions remain read-only, and the UI still says `Local preview`.

The live graph snapshot and ordered-event API adapter requires a separate approved implementation plan after the control-plane API contract exists.
