import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map snapshot reducer")
struct WorkMapSnapshotReducerTests {
    private enum PreviewError: Error, Equatable {
        case unavailable
    }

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

    @Test("Applied mutations maintain a sorted, connected graph")
    func graphMutations() {
        let projectID = UUID()
        let alpha = WorkMapNode(id: "node:alpha", kind: .project, projectID: projectID, parentID: nil, title: "Alpha", subtitle: "", status: .running, updatedAt: .now, metadata: [:])
        let zulu = WorkMapNode(id: "node:zulu", kind: .taskRun, projectID: projectID, parentID: alpha.id, title: "Zulu", subtitle: "", status: .queued, updatedAt: .now, metadata: [:])
        let alphaEdge = WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:alpha"), sourceID: zulu.id, targetID: alpha.id, relationship: .waitsOn, updatedAt: .now)
        let zuluEdge = WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:zulu"), sourceID: alpha.id, targetID: zulu.id, relationship: .contains, updatedAt: .now)
        var reducer = WorkMapSnapshotReducer(snapshot: WorkMapSnapshot(sequence: 0, generatedAt: .now, nodes: [zulu], edges: []))

        #expect(reducer.apply(WorkMapEvent(sequence: 1, mutation: .upsertNode(alpha))) == .applied)
        #expect(reducer.snapshot.nodes.map(\.id.rawValue) == ["node:alpha", "node:zulu"])
        #expect(reducer.apply(WorkMapEvent(sequence: 2, mutation: .upsertEdge(zuluEdge))) == .applied)
        #expect(reducer.apply(WorkMapEvent(sequence: 3, mutation: .upsertEdge(alphaEdge))) == .applied)
        #expect(reducer.snapshot.edges.map(\.id.rawValue) == ["edge:alpha", "edge:zulu"])
        #expect(reducer.apply(WorkMapEvent(sequence: 4, mutation: .removeEdge(alphaEdge.id))) == .applied)
        #expect(reducer.snapshot.edges == [zuluEdge])
        #expect(reducer.apply(WorkMapEvent(sequence: 5, mutation: .removeNode(alpha.id))) == .applied)
        #expect(reducer.snapshot.nodes.map(\.id.rawValue) == ["node:zulu"])
        #expect(reducer.snapshot.edges.isEmpty)
    }

    @Test("Preview repository returns its snapshot and finite injected events")
    func previewRepositoryEvents() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let event = WorkMapEvent(sequence: 43, mutation: .removeNode("project:portfolio"))
        let repository = PreviewWorkMapRepository(now: now, events: [event])

        #expect(try await repository.loadSnapshot() == PreviewWorkMapFixture.snapshot(now: now))

        var received: [WorkMapEvent] = []
        for try await event in repository.events(after: 42) {
            received.append(event)
        }

        #expect(received == [event])
    }

    @Test("Preview repository forwards injected stream errors")
    func previewRepositoryErrors() async {
        let repository = PreviewWorkMapRepository(error: PreviewError.unavailable)

        do {
            for try await _ in repository.events(after: 0) {}
            Issue.record("Expected injected stream error")
        } catch {
            #expect(error as? PreviewError == .unavailable)
        }
    }
}
