import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map store")
@MainActor
struct WorkMapStoreTests {
    @Test("Loading exposes progress and produces the local constellation")
    func loadingState() async {
        let gate = SnapshotGate()
        let store = WorkMapStore(repository: DeferredSnapshotRepository(gate: gate))

        #expect(store.loadingState == .idle)
        #expect(store.sourceLabel == "Local preview")
        #expect(store.authority == .readOnly)

        let loadTask = Task { await store.load() }
        while !(await gate.hasStarted) {
            await Task.yield()
        }

        #expect(store.loadingState == .loading)
        await gate.open()
        await loadTask.value

        #expect(store.loadingState == .loaded)
        #expect(store.mode == .constellation)
        #expect(store.projection.nodes.contains { $0.kind == .project })
        #expect(!store.layout.positions.isEmpty)
    }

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

        store.clearFocus()

        #expect(store.mode == .constellation)
    }

    @Test("Updating filters rebuilds the visible projection")
    func updatingFilter() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository())
        await store.load()
        let fileCopiaProjectID = try #require(
            store.projection.nodes.first { $0.title == "FileCopia DMS" }?.projectID
        )
        var filter = store.filter
        filter.query = "FileCopia"

        store.updateFilter(filter)

        #expect(store.filter.query == "FileCopia")
        #expect(!store.projection.nodes.isEmpty)
        #expect(store.projection.nodes.allSatisfy { $0.projectID == fileCopiaProjectID })
        #expect(Set(store.layout.positions.keys) == Set(store.projection.nodes.map(\.id)))
    }
}

private actor SnapshotGate {
    private(set) var hasStarted = false
    private var continuation: CheckedContinuation<Void, Never>?

    func wait() async {
        hasStarted = true
        await withCheckedContinuation { continuation in
            self.continuation = continuation
        }
    }

    func open() {
        continuation?.resume()
        continuation = nil
    }
}

private struct DeferredSnapshotRepository: WorkMapRepository {
    let gate: SnapshotGate

    func loadSnapshot() async throws -> WorkMapSnapshot {
        await gate.wait()
        return PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish() }
    }
}
