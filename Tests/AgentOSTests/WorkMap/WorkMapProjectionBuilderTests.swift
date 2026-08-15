import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map projection builder")
struct WorkMapProjectionBuilderTests {
    private let now = Date(timeIntervalSince1970: 1_700_000_000)
    private let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!

    @Test("Live filtering retains active work and the ownership ancestors that explain it")
    func liveFilterRetainsActiveWorkAndAncestors() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:one", .taskRun, "project:one", "Task", .running),
                node("attempt:one", .agentAttempt, "task:one", "Attempt", .waiting),
                node("gate:one", .gate, "task:one", "Gate", .blocked),
                node("artifact:one", .artifact, "task:one", "Artifact", .completed)
            ],
            edges: [
                edge("contains:project-task", "project:one", "task:one", .contains),
                edge("contains:task-attempt", "task:one", "attempt:one", .contains),
                edge("contains:task-gate", "task:one", "gate:one", .contains),
                edge("produces:task-artifact", "task:one", "artifact:one", .produces)
            ]
        )

        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .live, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil),
            budget: .default,
            now: now
        )

        #expect(Set(projection.nodes.map(\.id.rawValue)) == ["project:one", "task:one", "attempt:one", "gate:one"])
        #expect(Set(projection.edges.map(\.id.rawValue)) == ["contains:project-task", "contains:task-attempt", "contains:task-gate"])
    }

    @Test("Filtering out artifacts removes their incident edges")
    func hiddenArtifactsRemoveIncidentEdges() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:one", .taskRun, "project:one", "Task", .running),
                node("artifact:one", .artifact, "task:one", "Artifact", .completed)
            ],
            edges: [
                edge("contains:project-task", "project:one", "task:one", .contains),
                edge("produces:task-artifact", "task:one", "artifact:one", .produces)
            ]
        )

        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: [.project, .taskRun], projectID: nil, runnerID: nil),
            budget: .default,
            now: now
        )

        #expect(Set(projection.nodes.map(\.id.rawValue)) == ["project:one", "task:one"])
        #expect(projection.edges.map(\.id.rawValue) == ["contains:project-task"])
    }

    @Test("A bounded projection aggregates the oldest completed task subgraph")
    func budgetAggregatesOldestCompletedTaskSubgraph() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .completed, updatedAt: -50),
                node("task:old", .taskRun, "project:one", "Old task", .completed, updatedAt: -40),
                node("attempt:old", .agentAttempt, "task:old", "Old attempt", .completed, updatedAt: -40),
                node("artifact:old", .artifact, "task:old", "Old artifact", .completed, updatedAt: -40),
                node("task:recent", .taskRun, "project:one", "Recent task", .completed, updatedAt: -20),
                node("attempt:recent", .agentAttempt, "task:recent", "Recent attempt", .completed, updatedAt: -20)
            ],
            edges: [
                edge("contains:project-old", "project:one", "task:old", .contains),
                edge("contains:old-attempt", "task:old", "attempt:old", .contains),
                edge("produces:old-artifact", "task:old", "artifact:old", .produces),
                edge("contains:project-recent", "project:one", "task:recent", .contains),
                edge("contains:recent-attempt", "task:recent", "attempt:recent", .contains)
            ]
        )

        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil),
            budget: WorkMapRenderBudget(maxNodes: 4, maxEdges: 6),
            now: now
        )

        let historyGroup = try! #require(projection.nodes.first { $0.kind == .historyGroup })
        #expect(projection.nodes.count <= 4)
        #expect(historyGroup.id.rawValue == "history:AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA:task:old:3")
        #expect(historyGroup.metadata["hiddenNodeCount"] == "3")
        #expect(!projection.nodes.contains { $0.id == "task:old" || $0.id == "attempt:old" || $0.id == "artifact:old" })
    }

    @Test("Active node overflow remains bounded and can be inspected by narrowing the filter")
    func activeNodeOverflowIsBoundedAndQueryable() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:active", .taskRun, "project:one", "Active task", .running, updatedAt: -1),
                node("attempt:active", .agentAttempt, "task:active", "Active attempt", .running, updatedAt: -2),
                node("gate:blocked", .gate, "task:active", "Blocked gate", .blocked, updatedAt: -3),
                node("input:waiting", .humanInput, "task:active", "Waiting input", .waiting, updatedAt: -4)
            ],
            edges: [
                edge("edge:project-task", "project:one", "task:active", .contains),
                edge("edge:task-attempt", "task:active", "attempt:active", .contains),
                edge("edge:task-gate", "task:active", "gate:blocked", .contains),
                edge("edge:task-input", "task:active", "input:waiting", .contains)
            ]
        )
        let budget = WorkMapRenderBudget(maxNodes: 4, maxEdges: 6)
        let allWork = WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil)

        let projection = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: allWork, budget: budget, now: now)
        let overflow = try! #require(projection.nodes.first { $0.kind == .overflowGroup })

        #expect(projection.nodes.count <= budget.maxNodes)
        #expect(projection.edges.count <= budget.maxEdges)
        #expect(Set(projection.nodes.map(\.id.rawValue)) == ["project:one", "task:active", "gate:blocked", "overflow:AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA:attempt:active:2:2"])
        #expect(overflow.metadata == [
            "hiddenNodeCount": "2",
            "hiddenEdgeCount": "2",
            "guidance": "Focus or filter to inspect active overflow"
        ])

        let focused = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .all, query: "Active attempt", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil),
            budget: budget,
            now: now
        )
        #expect(focused.nodes.contains { $0.id == "attempt:active" })
        #expect(!focused.nodes.contains { $0.kind == .overflowGroup })
    }

    @Test("Edge-only overflow remains bounded with deterministic overflow metadata")
    func edgeOnlyOverflowIsBounded() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:active", .taskRun, "project:one", "Active task", .running),
                node("attempt:active", .agentAttempt, "task:active", "Active attempt", .running)
            ],
            edges: [
                edge("edge:one", "project:one", "task:active", .contains),
                edge("edge:two", "task:active", "attempt:active", .contains),
                edge("edge:three", "project:one", "attempt:active", .delegatesTo)
            ]
        )
        let budget = WorkMapRenderBudget(maxNodes: 4, maxEdges: 1)

        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil),
            budget: budget,
            now: now
        )
        let overflow = try! #require(projection.nodes.first { $0.kind == .overflowGroup })

        #expect(projection.nodes.count <= budget.maxNodes)
        #expect(projection.edges.count <= budget.maxEdges)
        #expect(projection.edges.map(\.id.rawValue) == ["edge:one"])
        #expect(overflow.id.rawValue == "overflow:AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA:edge:three:0:2")
        #expect(overflow.metadata["hiddenNodeCount"] == "0")
        #expect(overflow.metadata["hiddenEdgeCount"] == "2")
    }

    private func node(
        _ id: WorkMapNodeID,
        _ kind: WorkMapNodeKind,
        _ parentID: WorkMapNodeID?,
        _ title: String,
        _ status: WorkMapNodeStatus,
        updatedAt offset: TimeInterval = 0
    ) -> WorkMapNode {
        WorkMapNode(
            id: id,
            kind: kind,
            projectID: projectID,
            parentID: parentID,
            title: title,
            subtitle: "",
            status: status,
            updatedAt: now.addingTimeInterval(offset),
            metadata: [:]
        )
    }

    private func edge(
        _ id: String,
        _ sourceID: WorkMapNodeID,
        _ targetID: WorkMapNodeID,
        _ relationship: WorkMapRelationship
    ) -> WorkMapEdge {
        WorkMapEdge(
            id: WorkMapEdgeID(rawValue: id),
            sourceID: sourceID,
            targetID: targetID,
            relationship: relationship,
            updatedAt: now
        )
    }
}
