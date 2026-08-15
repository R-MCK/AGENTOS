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
        _ updatedAt: Date
    ) -> WorkMapNode {
        WorkMapNode(
            id: id,
            kind: kind,
            projectID: projectID,
            parentID: parentID,
            title: title,
            subtitle: "",
            status: .running,
            updatedAt: updatedAt,
            metadata: [:]
        )
    }
}
