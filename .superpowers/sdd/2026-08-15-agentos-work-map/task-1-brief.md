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
    case project, taskRun, agentAttempt, gate, artifact, runner, humanInput, historyGroup, overflowGroup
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
