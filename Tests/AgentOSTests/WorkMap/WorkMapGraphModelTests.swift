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

    @Test("Preview graph covers graph semantics with stable identifiers")
    func previewGraphCoverage() {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))

        #expect(Set(snapshot.nodes.map(\.kind)) == [
            .project, .taskRun, .agentAttempt, .gate,
            .artifact, .runner, .humanInput, .historyGroup, .overflowGroup
        ])
        #expect(Set(snapshot.nodes.map(\.id)).count == snapshot.nodes.count)
        #expect(Set(snapshot.edges.map(\.id)).count == snapshot.edges.count)

        let expectedEdges: [WorkMapRelationship: (WorkMapNodeID, WorkMapNodeID)] = [
            .contains: ("project:filecopia-dms", "task:filecopia:upload-admission"),
            .executes: ("runner:mac-mini", "attempt:filecopia:builder"),
            .delegatesTo: ("attempt:filecopia:builder", "attempt:filecopia:review"),
            .evaluates: ("gate:filecopia:test", "attempt:filecopia:builder"),
            .produces: ("attempt:filecopia:builder", "artifact:filecopia:pull-request"),
            .blocks: ("gate:filecopia:policy", "task:filecopia:upload-admission"),
            .waitsOn: ("attempt:filecopia:builder", "input:filecopia:release-owner"),
            .handsOffTo: ("attempt:filecopia:builder", "input:filecopia:release-owner")
        ]

        for (relationship, endpoints) in expectedEdges {
            #expect(snapshot.edges.contains {
                $0.relationship == relationship &&
                $0.sourceID == endpoints.0 &&
                $0.targetID == endpoints.1
            })
        }
    }

    @Test("Retry and delegated parents survive snapshot coding")
    func snapshotCodingPreservesAttemptParents() throws {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
        let encoded = try JSONEncoder().encode(snapshot)
        let decoded = try JSONDecoder().decode(WorkMapSnapshot.self, from: encoded)

        #expect(decoded == snapshot)
        #expect(decoded.nodes.first { $0.id == "attempt:filecopia:builder:retry-1" }?.parentID == "task:filecopia:upload-admission")
        #expect(decoded.nodes.first { $0.id == "attempt:filecopia:review" }?.parentID == "attempt:filecopia:builder")
    }
}
