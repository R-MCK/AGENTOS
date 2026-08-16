import Foundation
import Testing
@testable import AgentOS

@Suite("Structured Work Map layout")
struct StructuredLayoutEngineTests {
    private let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
    private let projectNodeID: WorkMapNodeID = "project:one"

    @Test("Canonical layout is stable and pins win")
    func deterministicPins() {
        let projection = sampleProjection
        let first = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])
        let second = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])

        #expect(first == second)

        let pin = WorkMapPoint(x: 420, y: 180)
        let pinned = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .constellation,
            pins: [projectNodeID: pin]
        )
        #expect(pinned.positions[projectNodeID] == pin)
        #expect(pinned.pinnedNodeIDs == [projectNodeID])
    }

    @Test("Project mode keeps task roots, attempts, and decisions in stable columns")
    func projectModeUsesStructuredColumns() {
        let layout = StructuredLayoutEngine.canonicalLayout(
            for: sampleProjection,
            mode: .project(projectNodeID),
            pins: [:]
        )

        #expect(layout.positions["task:one"]?.x == -420)
        #expect(layout.positions["attempt:one"]?.x == 0)
        #expect(layout.positions["gate:one"]?.x == 280)
        #expect(layout.positions["artifact:one"]?.x == 520)
        #expect(layout.positions["input:one"]?.x == 520)
    }

    @Test("Project mode clusters attempt subtrees and excludes unrelated projects")
    func projectModeClustersAttemptsWithinFocusedScope() {
        let otherProjectID = UUID(uuidString: "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB")!
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projection = WorkMapProjection(
            nodes: [
                node("project:one", .project, nil, "Project one", now),
                node("task:one", .taskRun, "project:one", "Task one", now),
                node("attempt:alpha", .agentAttempt, "task:one", "Alpha", now),
                node("attempt:zeta", .agentAttempt, "attempt:alpha", "Alpha child", now),
                node("attempt:zeta:one", .agentAttempt, "attempt:zeta", "Nested one", now),
                node("attempt:zeta:two", .agentAttempt, "attempt:zeta:one", "Nested two", now),
                node("attempt:zeta:three", .agentAttempt, "attempt:zeta:two", "Nested three", now),
                node("attempt:beta", .agentAttempt, "task:one", "Beta", now),
                node("gate:one", .gate, "task:one", "Gate", now),
                node("project:two", .project, nil, "Project two", now, projectID: otherProjectID),
                node("task:two", .taskRun, "project:two", "Task two", now, projectID: otherProjectID)
            ],
            edges: []
        )

        let layout = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project(projectNodeID),
            pins: ["project:two": .init(x: 900, y: 900)]
        )
        let attemptIDs: [WorkMapNodeID] = ["attempt:alpha", "attempt:zeta", "attempt:zeta:one", "attempt:zeta:two", "attempt:zeta:three", "attempt:beta"]
        let attemptsByY = attemptIDs.sorted { layout.positions[$0]!.y < layout.positions[$1]!.y }
        let gateX = try! #require(layout.positions["gate:one"]?.x)

        #expect(attemptsByY == attemptIDs)
        #expect(attemptIDs.allSatisfy { layout.positions[$0]!.x < gateX })
        #expect(layout.positions["project:two"] == nil)
        #expect(layout.positions["task:two"] == nil)
        #expect(layout.pinnedNodeIDs.isEmpty)
    }

    @Test("Stale project focus is empty and ignores pins")
    func staleProjectFocusIsEmpty() {
        let projection = sampleProjection
        let first = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project("project:missing"),
            pins: [projectNodeID: .init(x: 420, y: 180)]
        )
        let second = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project("project:missing"),
            pins: [projectNodeID: .init(x: 420, y: 180)]
        )

        #expect(first == second)
        #expect(first.positions.isEmpty)
        #expect(first.pinnedNodeIDs.isEmpty)
    }

    @Test("Task lanes reserve their attempt subtree height")
    func taskLanesDoNotOverlapAttemptClusters() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let firstAttempts: [WorkMapNode] = [
            node("attempt:first:one", .agentAttempt, "task:first", "First one", now),
            node("attempt:first:two", .agentAttempt, "attempt:first:one", "First two", now),
            node("attempt:first:three", .agentAttempt, "attempt:first:two", "First three", now),
            node("attempt:first:four", .agentAttempt, "attempt:first:three", "First four", now),
            node("attempt:first:five", .agentAttempt, "attempt:first:four", "First five", now),
            node("attempt:first:six", .agentAttempt, "attempt:first:five", "First six", now),
            node("attempt:first:seven", .agentAttempt, "attempt:first:six", "First seven", now)
        ]
        let projection = WorkMapProjection(
            nodes: [
                node("project:one", .project, nil, "Project", now),
                node("task:first", .taskRun, "project:one", "First task", now),
                node("gate:first", .gate, "task:first", "First gate", now),
                node("task:second", .taskRun, "project:one", "Second task", now),
                node("attempt:second", .agentAttempt, "task:second", "Second attempt", now),
                node("gate:second", .gate, "task:second", "Second gate", now)
            ] + firstAttempts,
            edges: []
        )

        let first = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .project(projectNodeID), pins: [:])
        let second = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .project(projectNodeID), pins: [:])
        let firstRegion: [WorkMapNodeID] = ["task:first", "gate:first"] + firstAttempts.map(\.id)
        let secondRegion: [WorkMapNodeID] = ["task:second", "attempt:second", "gate:second"]
        let firstBottom = firstRegion.map { first.positions[$0]!.y }.max()!
        let secondTop = secondRegion.map { first.positions[$0]!.y }.min()!
        let gateX = try! #require(first.positions["gate:first"]?.x)

        #expect(first == second)
        #expect(firstBottom < secondTop)
        #expect((firstAttempts.map(\.id) + [WorkMapNodeID("attempt:second")]).allSatisfy { first.positions[$0]!.x < gateX })
    }

    @Test("Task lanes reserve every populated column")
    func taskLanesDoNotOverlapGateAndOutputGroups() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let firstRegion: [WorkMapNodeID] = [
            "task:first", "gate:first:one", "gate:first:two", "gate:first:three",
            "artifact:first:one", "input:first:one", "artifact:first:two", "input:first:two", "artifact:first:three",
            "runner:first"
        ]
        let projection = WorkMapProjection(
            nodes: [
                node("project:one", .project, nil, "Project", now),
                node("task:first", .taskRun, "project:one", "First task", now),
                node("gate:first:one", .gate, "task:first", "Gate one", now),
                node("gate:first:two", .gate, "task:first", "Gate two", now),
                node("gate:first:three", .gate, "task:first", "Gate three", now),
                node("artifact:first:one", .artifact, "task:first", "Artifact one", now),
                node("input:first:one", .humanInput, "task:first", "Input one", now),
                node("artifact:first:two", .artifact, "task:first", "Artifact two", now),
                node("input:first:two", .humanInput, "task:first", "Input two", now),
                node("artifact:first:three", .artifact, "task:first", "Artifact three", now),
                node("runner:first", .runner, "task:first", "Runner", now),
                node("task:second", .taskRun, "project:one", "Second task", now),
                node("gate:second", .gate, "task:second", "Second gate", now)
            ],
            edges: []
        )

        let first = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .project(projectNodeID), pins: [:])
        let second = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .project(projectNodeID), pins: [:])
        let secondRegion: [WorkMapNodeID] = ["task:second", "gate:second"]
        let firstBottom = firstRegion.map { first.positions[$0]!.y }.max()!
        let secondTop = secondRegion.map { first.positions[$0]!.y }.min()!

        #expect(first == second)
        #expect(firstBottom < secondTop)
    }

    @Test("Nested task runs are positioned once and accept pins")
    func nestedTaskRunsRemainVisibleAndPinned() {
        let otherProjectID = UUID(uuidString: "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB")!
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let nestedTaskID: WorkMapNodeID = "task:nested"
        let pin = WorkMapPoint(x: 840, y: 240)
        let focusedNodes: [WorkMapNode] = [
            node("project:one", .project, nil, "Project", now),
            node("task:root", .taskRun, "project:one", "Root task", now),
            node("attempt:root", .agentAttempt, "task:root", "Root attempt", now),
            node(nestedTaskID, .taskRun, "attempt:root", "Nested task", now),
            node("gate:nested", .gate, nestedTaskID, "Nested gate", now),
            node("artifact:nested", .artifact, nestedTaskID, "Nested artifact", now),
            node("runner:nested", .runner, nestedTaskID, "Nested runner", now)
        ]
        let projection = WorkMapProjection(
            nodes: focusedNodes + [
                node("project:two", .project, nil, "Other project", now, projectID: otherProjectID),
                node("task:other", .taskRun, "project:two", "Other task", now, projectID: otherProjectID)
            ],
            edges: []
        )

        let first = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project(projectNodeID),
            pins: [:]
        )
        let second = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project(projectNodeID),
            pins: [:]
        )
        let pinned = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project(projectNodeID),
            pins: [nestedTaskID: pin, "task:other": .init(x: 900, y: 900)]
        )
        let focusedIDs = Set(focusedNodes.map(\.id))

        #expect(first == second)
        #expect(first.positions[nestedTaskID] != nil)
        #expect(first.positions.count == focusedNodes.count)
        #expect(Set(first.positions.keys) == focusedIDs)
        #expect(pinned.positions[nestedTaskID] == pin)
        #expect(pinned.pinnedNodeIDs == [nestedTaskID])
        #expect(pinned.positions["project:two"] == nil)
        #expect(pinned.positions["task:other"] == nil)
    }

    private var sampleProjection: WorkMapProjection {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        return WorkMapProjection(
            nodes: [
                node("project:one", .project, nil, "Project", now),
                node("task:one", .taskRun, "project:one", "Task", now),
                node("attempt:one", .agentAttempt, "task:one", "Attempt", now),
                node("gate:one", .gate, "task:one", "Gate", now),
                node("artifact:one", .artifact, "task:one", "Artifact", now),
                node("input:one", .humanInput, "task:one", "Input", now)
            ],
            edges: []
        )
    }

    private func node(
        _ id: WorkMapNodeID,
        _ kind: WorkMapNodeKind,
        _ parentID: WorkMapNodeID?,
        _ title: String,
        _ updatedAt: Date,
        projectID: UUID? = nil
    ) -> WorkMapNode {
        WorkMapNode(
            id: id,
            kind: kind,
            projectID: projectID ?? self.projectID,
            parentID: parentID,
            title: title,
            subtitle: "",
            status: .running,
            updatedAt: updatedAt,
            metadata: [:]
        )
    }
}
