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

        let expanded = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: allWork,
            budget: budget,
            expansion: .init(focusedGroupID: overflow.id, zoomedGroupID: nil),
            now: now
        )
        #expect(expanded.nodes.contains { $0.id == "attempt:active" })
        #expect(expanded.nodes.contains { $0.id == "input:waiting" })
        #expect(expanded.nodes.count <= budget.maxNodes)
        #expect(expanded.edges.count <= budget.maxEdges)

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

        let expanded = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil),
            budget: budget,
            expansion: .init(focusedGroupID: nil, zoomedGroupID: overflow.id),
            now: now
        )
        #expect(expanded.edges.map(\.id.rawValue) == ["edge:three"])
        #expect(expanded.nodes.count <= budget.maxNodes)
        #expect(expanded.edges.count <= budget.maxEdges)
    }

    @Test("Search ignores arbitrary metadata and admits only closed safe values")
    func safeSearchBoundary() {
        var secretNode = node("task:secret", .taskRun, "project:one", "Ordinary task", .running)
        secretNode.metadata = ["rawLog": "credential-never-search", "repository": "credential-never-search"]
        var safeNode = node("task:safe", .taskRun, "project:one", "Another task", .running)
        safeNode.metadata = ["repository": "repo:filecopia-com/dms"]
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [node("project:one", .project, nil, "Project", .running), secretNode, safeNode],
            edges: []
        )
        let base = WorkMapFilter(timeRange: .all, query: "credential-never-search", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil)
        #expect(WorkMapProjectionBuilder.build(snapshot: snapshot, filter: base, now: now).nodes.isEmpty)
        var safeQuery = base
        safeQuery.query = "filecopia-com/dms"
        #expect(WorkMapProjectionBuilder.build(snapshot: snapshot, filter: safeQuery, now: now).nodes.contains { $0.id == "task:safe" })
    }

    @Test("Edge-only expansion keeps a real edge when one endpoint matches and adds the other as context")
    func edgeOnlyExpansionUsesMatchingEndpoint() {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:needle", .taskRun, "project:one", "Needle source", .waiting),
                node("artifact:context", .artifact, "project:one", "Incident context", .completed)
            ],
            edges: [edge("edge:context", "task:needle", "artifact:context", .produces)]
        )
        let expansion = WorkMapProjectionExpansion(
            focusedGroupID: "overflow:edge-only",
            zoomedGroupID: nil,
            memberIDs: [],
            edgeIDs: [.init(rawValue: "edge:context")],
            title: "Edge remainder",
            kind: .overflowGroup
        )
        let budget = WorkMapRenderBudget(maxNodes: 3, maxEdges: 1)

        var query = WorkMapFilter(
            timeRange: .all, query: "Needle", statuses: [], kinds: Set(WorkMapNodeKind.allCases),
            projectID: nil, runnerID: nil
        )
        let searched = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: query, budget: budget, expansion: expansion, now: now
        )
        #expect(Set(searched.nodes.map(\.id)) == ["project:one", "task:needle", "artifact:context"])
        #expect(searched.edges.map(\.id.rawValue) == ["edge:context"])
        #expect(searched.nodes.count <= budget.maxNodes)
        #expect(searched.edges.count <= budget.maxEdges)

        query.query = ""
        query.statuses = [.waiting]
        let waiting = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: query, budget: budget, expansion: expansion, now: now
        )
        #expect(Set(waiting.nodes.map(\.id)) == ["project:one", "task:needle", "artifact:context"])
        #expect(waiting.edges.map(\.id.rawValue) == ["edge:context"])

        let bounded = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: query,
            budget: .init(maxNodes: 2, maxEdges: 1),
            expansion: expansion,
            now: now
        )
        let remainder = try! #require(bounded.nodes.first { $0.kind == .overflowGroup })
        #expect(bounded.nodes.count <= 2)
        #expect(bounded.edges.count <= 1)
        #expect(bounded.expansionEdges[remainder.id, default: []].contains(.init(rawValue: "edge:context")))
    }

    @Test("Focused completed and active aggregates reveal their real members within the hard budget")
    func aggregateExpansion() throws {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:old", .taskRun, "project:one", "Old", .completed, updatedAt: -50),
                node("attempt:old", .agentAttempt, "task:old", "Old attempt", .completed, updatedAt: -50),
                node("artifact:old", .artifact, "task:old", "Old artifact", .completed, updatedAt: -50),
                node("task:new", .taskRun, "project:one", "New", .running),
                node("attempt:new", .agentAttempt, "task:new", "New attempt", .running),
                node("input:new", .humanInput, "task:new", "New input", .waiting)
            ],
            edges: [
                edge("e1", "project:one", "task:old", .contains), edge("e2", "task:old", "attempt:old", .contains),
                edge("e3", "task:old", "artifact:old", .produces), edge("e4", "project:one", "task:new", .contains),
                edge("e5", "task:new", "attempt:new", .contains), edge("e6", "task:new", "input:new", .contains)
            ]
        )
        let filter = WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil)
        let budget = WorkMapRenderBudget(maxNodes: 5, maxEdges: 6)
        let base = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: filter, budget: budget, now: now)
        let group = try #require(base.nodes.first { $0.kind == .historyGroup || $0.kind == .overflowGroup })
        let expanded = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: filter,
            budget: budget,
            expansion: .init(focusedGroupID: group.id, zoomedGroupID: nil),
            now: now
        )
        #expect(expanded.nodes.count <= 5)
        #expect(expanded.edges.count <= 6)
        #expect(expanded.nodes.contains { $0.id == "task:old" || $0.id == "attempt:new" })
        #expect(!expanded.nodes.contains { $0.id == group.id })
        #expect(expanded.edges.allSatisfy { edge in expanded.nodes.contains { $0.id == edge.sourceID } && expanded.nodes.contains { $0.id == edge.targetID } })
    }

    @Test("Oversize source is deterministically reduced before render budget")
    func oversizeRegression() {
        let snapshot = PreviewWorkMapFixture.performanceSnapshot(nodeCount: 1_000, edgeCount: 2_000, now: now)
        let first = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil), now: now)
        let second = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil), now: now)
        #expect(first.nodes.count <= 250)
        #expect(first.edges.count <= 500)
        #expect(first == second)
    }

    @Test("History provenance survives active overflow and expansion keeps context or an honest remainder")
    func composedAggregateExpansion() throws {
        let nodes = [
            node("project:one", .project, nil, "Project", .running),
            node("task:old-1", .taskRun, "project:one", "Old one", .completed, updatedAt: -80),
            node("attempt:old-1", .agentAttempt, "task:old-1", "Old attempt one", .completed, updatedAt: -80),
            node("task:old-2", .taskRun, "project:one", "Old two", .completed, updatedAt: -70),
            node("attempt:old-2", .agentAttempt, "task:old-2", "Old attempt two", .completed, updatedAt: -70),
            node("task:active", .taskRun, "project:one", "Active", .running),
            node("attempt:active", .agentAttempt, "task:active", "External context", .running),
            node("gate:blocked", .gate, "task:active", "Blocked", .blocked),
            node("input:waiting", .humanInput, "task:active", "Waiting", .waiting)
        ]
        let edges = [
            edge("e1", "project:one", "task:old-1", .contains), edge("e2", "task:old-1", "attempt:old-1", .contains),
            edge("e3", "project:one", "task:old-2", .contains), edge("e4", "task:old-2", "attempt:old-2", .contains),
            edge("e5", "project:one", "task:active", .contains), edge("e6", "task:active", "attempt:active", .contains),
            edge("e7", "task:active", "gate:blocked", .contains), edge("e8", "task:active", "input:waiting", .contains),
            edge("e9", "attempt:old-1", "attempt:active", .handsOffTo)
        ]
        let snapshot = WorkMapSnapshot(sequence: 1, generatedAt: now, nodes: nodes, edges: edges)
        let filter = WorkMapFilter(timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases), projectID: nil, runnerID: nil)
        let budget = WorkMapRenderBudget(maxNodes: 4, maxEdges: 4)
        let base = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: filter, budget: budget, now: now)
        let overflow = try #require(base.nodes.first { $0.kind == .overflowGroup })
        let provenance = base.expansionMembers[overflow.id, default: []]
        #expect(provenance.contains("task:old-1"))
        #expect(provenance.contains("attempt:old-2"))
        #expect(!provenance.contains { $0.rawValue.hasPrefix("history:") })

        let expanded = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: filter,
            budget: budget,
            expansion: .init(focusedGroupID: overflow.id, zoomedGroupID: nil),
            now: now
        )
        #expect(expanded.expandedGroup?.id == overflow.id)
        #expect(expanded.nodes.count <= budget.maxNodes)
        #expect(expanded.edges.count <= budget.maxEdges)
        let remainder = try #require(expanded.nodes.first { $0.kind == .overflowGroup })
        #expect(
            expanded.nodes.contains { $0.id == "attempt:active" } ||
                expanded.expansionMembers[remainder.id, default: []].contains("attempt:active")
        )
        #expect(remainder.title == "More results in this expansion")
        #expect(Int(remainder.metadata["hiddenNodeCount"] ?? "0")! > 0 || Int(remainder.metadata["hiddenEdgeCount"] ?? "0")! > 0)

        let nested = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: filter,
            budget: budget,
            expansion: .init(
                focusedGroupID: remainder.id,
                zoomedGroupID: nil,
                memberIDs: expanded.expansionMembers[remainder.id, default: []],
                edgeIDs: expanded.expansionEdges[remainder.id, default: []],
                title: remainder.title,
                kind: remainder.kind
            ),
            now: now
        )
        #expect(nested.expandedGroup?.id == remainder.id)
        #expect(nested.nodes.count <= budget.maxNodes)
        #expect(nested.edges.count <= budget.maxEdges)
    }

    @Test("Oversize completed entity scope uses indexed traversal and bounded aggregation")
    func oversizeCompletedEntityScope() {
        var nodes = [
            node("project:one", .project, nil, "Project", .completed),
            node("task:root", .taskRun, "project:one", "Large completed task", .completed)
        ]
        var edges: [WorkMapEdge] = [edge("contains:root", "project:one", "task:root", .contains)]
        for index in 0..<1_199 {
            let attemptID = WorkMapNodeID("attempt:\(index)")
            nodes.append(node(attemptID, .agentAttempt, "task:root", "Attempt \(index)", .completed, updatedAt: TimeInterval(-index)))
            edges.append(edge("contains:attempt:\(index)", "task:root", attemptID, .contains))
        }
        let snapshot = WorkMapSnapshot(sequence: 1, generatedAt: now, nodes: nodes, edges: edges)
        let filter = WorkMapFilter(
            timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases),
            projectID: nil, runnerID: nil, taskID: "task:root"
        )
        let projection = WorkMapProjectionBuilder.build(snapshot: snapshot, filter: filter, now: now)
        #expect(projection.nodes.count <= 250)
        #expect(projection.edges.count <= 500)
        #expect(projection.nodes.contains { $0.kind == .historyGroup })
    }

    @Test("Changing filters intersects an open expansion with eligible provenance")
    func filtersNarrowOpenExpansion() throws {
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [
                node("project:one", .project, nil, "Project", .running),
                node("task:alpha", .taskRun, "project:one", "Alpha task", .completed),
                node("attempt:alpha", .agentAttempt, "task:alpha", "Needle agent", .waiting),
                node("task:beta", .taskRun, "project:one", "Beta task", .completed),
                node("attempt:beta", .agentAttempt, "task:beta", "Haystack agent", .blocked)
            ],
            edges: [
                edge("contains:alpha", "project:one", "task:alpha", .contains),
                edge("contains:alpha-attempt", "task:alpha", "attempt:alpha", .contains),
                edge("contains:beta", "project:one", "task:beta", .contains),
                edge("contains:beta-attempt", "task:beta", "attempt:beta", .contains)
            ]
        )
        let all = WorkMapFilter(
            timeRange: .all, query: "", statuses: [], kinds: Set(WorkMapNodeKind.allCases),
            projectID: nil, runnerID: nil
        )
        let compact = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: all,
            budget: .init(maxNodes: 2, maxEdges: 5),
            now: now
        )
        let group = try #require(compact.nodes.first { $0.kind == .historyGroup })
        let expansion = WorkMapProjectionExpansion(
            focusedGroupID: group.id,
            zoomedGroupID: nil,
            memberIDs: compact.expansionMembers[group.id, default: []],
            edgeIDs: compact.expansionEdges[group.id, default: []],
            title: group.title,
            kind: group.kind
        )

        var queryFilter = all
        queryFilter.query = "Needle"
        let searched = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: queryFilter, budget: .init(maxNodes: 5, maxEdges: 5),
            expansion: expansion, now: now
        )
        #expect(Set(searched.nodes.map(\.id)) == ["project:one", "task:alpha", "attempt:alpha"])
        #expect(Set(searched.edges.map(\.id.rawValue)) == ["contains:alpha", "contains:alpha-attempt"])

        var statusFilter = all
        statusFilter.statuses = [.waiting]
        let waiting = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: statusFilter, budget: .init(maxNodes: 5, maxEdges: 5),
            expansion: expansion, now: now
        )
        #expect(Set(waiting.nodes.map(\.id)) == ["project:one", "task:alpha", "attempt:alpha"])

        var taskFilter = all
        taskFilter.taskID = "task:beta"
        let beta = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: taskFilter, budget: .init(maxNodes: 5, maxEdges: 5),
            expansion: expansion, now: now
        )
        #expect(Set(beta.nodes.map(\.id)) == ["project:one", "task:beta", "attempt:beta"])

        var kindFilter = all
        kindFilter.kinds = [.agentAttempt]
        let attempts = WorkMapProjectionBuilder.build(
            snapshot: snapshot, filter: kindFilter, budget: .init(maxNodes: 5, maxEdges: 5),
            expansion: expansion, now: now
        )
        #expect(Set(attempts.nodes.map(\.id)) == ["project:one", "task:alpha", "attempt:alpha", "task:beta", "attempt:beta"])
        #expect(attempts.nodes.count <= 5)
        #expect(attempts.edges.count <= 5)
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
