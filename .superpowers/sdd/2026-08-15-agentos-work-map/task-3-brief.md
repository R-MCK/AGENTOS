### Task 3: Filters, relationship closure, and historical aggregation

**Files:**
- Create: `Sources/AgentOS/Models/WorkMap/WorkMapFilter.swift`
- Create: `Sources/AgentOS/Services/WorkMap/WorkMapProjectionBuilder.swift`
- Test: `Tests/AgentOSTests/WorkMap/WorkMapProjectionBuilderTests.swift`

**Interfaces:**
- Consumes: Task 1 graph values and Task 2 snapshots.
- Produces: `WorkMapTimeRange`, `WorkMapFilter`, `WorkMapRenderBudget`, `WorkMapProjection`, and `WorkMapProjectionBuilder.build(snapshot:filter:budget:now:)`.

- [ ] **Step 1: Write failing projection tests**

Test three behaviours with small fixtures: a `.live` filter keeps running, waiting, blocked, and their required ancestors; hidden artifacts remove their incident edges; a budget of four nodes collapses the oldest completed task subgraph into one deterministic `historyGroup` node whose metadata contains the hidden node count. Also cover active-only node overflow and edge-only overflow: each projection is hard-bounded and surfaces a deterministic `overflowGroup` that makes omitted current evidence explicit.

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

Historical aggregation must sort completed task roots by `(updatedAt, id.rawValue)`, hide the oldest complete subgraphs until both budgets fit, and create IDs in the form `history:<project-uuid>:<first-hidden-id>:<count>`. If a projection still exceeds either budget, reserve one node slot when available for a distinct `overflowGroup`, never a `historyGroup`: retain project ancestors first, then blocked, waiting, failed, and restricted nodes, then other nodes by newest update and stable ID, admitting a node only with its missing ancestor chain when that whole addition fits. Retain only stable-ID-sorted edges with visible endpoints up to `maxEdges`. The overflow metadata records hidden node and edge counts plus `Focus or filter to inspect active overflow`; its ID derives only from the current scope, first hidden stable ID, and those counts. A zero-node budget returns no nodes or edges.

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
