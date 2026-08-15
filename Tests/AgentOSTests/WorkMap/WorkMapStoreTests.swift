import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map store")
@MainActor
struct WorkMapStoreTests {
    @Test("Work Map is the only section that suppresses task creation")
    func sectionTaskCreationCapability() {
        #expect(!AppSection.workMap.allowsTaskCreation)
        let creationSections = AppSection.allCases.filter { $0 != .workMap }
        #expect(creationSections.allSatisfy { $0.allowsTaskCreation })
    }

    @Test("Loading exposes progress and produces the local constellation")
    func loadingState() async {
        let gate = SnapshotGate()
        let store = WorkMapStore(
            repository: DeferredSnapshotRepository(gate: gate),
            preferences: ephemeralPreferences()
        )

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
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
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
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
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

    @Test("Filtering away a focused project returns to the constellation")
    func filteringAwayFocusedProject() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let agentOSProjectID = try #require(
            store.projection.nodes.first { $0.title == "AgentOS" && $0.kind == .project }?.id
        )
        var filter = store.filter

        store.focusProject(agentOSProjectID)
        filter.query = "FileCopia"
        store.updateFilter(filter)

        #expect(store.mode == .constellation)
        #expect(store.selectedNodeID == nil)
    }

    @Test("Fixture exposes only the exact typed cross-project relationship")
    func fixtureCrossProjectEdges() {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: .default,
            now: snapshot.generatedAt
        )

        #expect(
            CrossProjectEdgeExtractor.edges(in: projection) == [
                ConstellationEdge(
                    sourceID: "project:agentos",
                    targetID: "project:filecopia-dms",
                    relationship: .handsOffTo
                )
            ]
        )
    }

    @Test("Load failures expose a bounded safe message")
    func safeLoadFailure() async {
        let secret = "s3cr3t-token=/private/operations/customer-42"
        let store = WorkMapStore(
            repository: FailingSnapshotRepository(error: SensitiveError(secret)),
            preferences: ephemeralPreferences()
        )

        await store.load()

        guard case .failed(let message) = store.loadingState else {
            Issue.record("Expected a failed loading state")
            return
        }
        #expect(message == "Local preview could not be loaded. Try again.")
        #expect(!message.contains(secret))
    }

    @Test("Stream failures expose a bounded safe message")
    func safeStreamFailure() async {
        let secret = "postgres://admin:password@internal/customer-42"
        let store = WorkMapStore(
            repository: FailingEventRepository(error: SensitiveError(secret)),
            preferences: ephemeralPreferences()
        )

        await store.load()
        for _ in 0..<100 where store.loadingState == .loaded {
            await Task.yield()
        }

        guard case .failed(let message) = store.loadingState else {
            Issue.record("Expected a failed stream state")
            return
        }
        #expect(message == "Local preview updates stopped. Retry to refresh confirmed data.")
        #expect(!message.contains(secret))
    }
}

private func ephemeralPreferences() -> WorkMapPreferencesStore {
    WorkMapPreferencesStore(
        defaults: UserDefaults(suiteName: "AgentOS.WorkMapStoreTests.\(UUID().uuidString)")!
    )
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

private struct SensitiveError: Error, LocalizedError {
    let errorDescription: String?

    init(_ description: String) {
        errorDescription = description
    }
}

private struct FailingSnapshotRepository: WorkMapRepository {
    let error: SensitiveError

    func loadSnapshot() async throws -> WorkMapSnapshot {
        throw error
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish() }
    }
}

private struct FailingEventRepository: WorkMapRepository {
    let error: SensitiveError

    func loadSnapshot() async throws -> WorkMapSnapshot {
        PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish(throwing: error) }
    }
}
