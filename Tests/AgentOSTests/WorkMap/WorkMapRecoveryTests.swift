import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map recovery")
@MainActor
struct WorkMapRecoveryTests {
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    @Test("A loaded snapshot becomes stale when its stream stops")
    func streamFailureKeepsConfirmedProjection() async {
        let repository = RecoveryRepository(terminalError: RecoveryError.stopped)
        let store = WorkMapStore(repository: repository, preferences: ephemeralRecoveryPreferences())

        await store.load()
        let confirmedProjection = store.projection
        await waitUntil { if case .stale = store.loadingState { true } else { false } }

        #expect(store.loadingState == .stale(lastConfirmedAt: now))
        #expect(store.projection == confirmedProjection)
        #expect(store.confirmedSequence == 42)
    }

    @Test("Applied events advance confirmation time before a terminal stream error")
    func appliedEventAdvancesConfirmationTime() async {
        let eventConfirmedAt = Date(timeIntervalSince1970: 1_700_000_123)
        let event = WorkMapEvent(
            sequence: 43,
            mutation: .removeNode("history:portfolio:case-study:1")
        )
        let store = WorkMapStore(
            repository: RecoveryRepository(events: [event], terminalError: .stopped),
            preferences: ephemeralRecoveryPreferences(),
            confirmationNow: { eventConfirmedAt }
        )

        await store.load()
        await waitUntil { if case .stale = store.loadingState { true } else { false } }

        #expect(store.confirmedSequence == 43)
        #expect(store.lastConfirmedAt == eventConfirmedAt)
        #expect(store.loadingState == .stale(lastConfirmedAt: eventConfirmedAt))
    }

    @Test("A sequence gap reconciles without accepting the event")
    func gapFreezesConfirmedState() async {
        let event = WorkMapEvent(
            sequence: 44,
            mutation: .removeNode("project:agentos")
        )
        let store = WorkMapStore(
            repository: RecoveryRepository(events: [event]),
            preferences: ephemeralRecoveryPreferences()
        )

        await store.load()
        await waitUntil { store.loadingState == .reconciling }

        #expect(store.confirmedSequence == 42)
        #expect(store.lastConfirmedAt == now)
        #expect(store.loadingState == .reconciling)
        #expect(store.projection.nodes.contains { $0.id == "project:agentos" })
    }

    @Test("A sequence gap automatically loads a fresh snapshot and resumes")
    func automaticGapReconciliation() async {
        let store = WorkMapStore(
            repository: GapThenFreshRepository(now: now),
            preferences: ephemeralRecoveryPreferences()
        )
        await store.load()
        await waitUntil { store.loadingState == .loaded && store.confirmedSequence == 43 }
        #expect(store.confirmedSequence == 43)
        #expect(store.lastConfirmedAt == now.addingTimeInterval(10))
        #expect(store.projection.nodes.contains { $0.id == "project:agentos" })
    }

    @Test("A newer load cancels suspended reconciliation and owns every publication")
    func supersededReconciliationCannotPublish() async {
        let script = SuspendedReconciliationScript(now: now)
        let store = WorkMapStore(
            repository: SuspendedReconciliationRepository(script: script),
            preferences: ephemeralRecoveryPreferences()
        )
        await store.load()
        for _ in 0..<500 where !(await script.isReconciliationSuspended) { await Task.yield() }
        #expect(await script.isReconciliationSuspended)

        await store.load()
        #expect(store.loadingState == .loaded)
        #expect(store.confirmedSequence == 100)
        await Task.yield()
        #expect(store.loadingState == .loaded)
        #expect(store.confirmedSequence == 100)
    }

    @Test("A first snapshot failure has no stale state to show")
    func initialFailure() async {
        let store = WorkMapStore(
            repository: RecoveryRepository(snapshotError: RecoveryError.stopped),
            preferences: ephemeralRecoveryPreferences()
        )

        await store.load()

        #expect(store.loadingState == .failed(message: "Local preview could not be loaded. Try again."))
        #expect(store.projection.nodes.isEmpty)
    }

    @Test("Non-finite physics retains the last finite layout")
    func invalidPhysicsStopsLayout() async throws {
        let store = WorkMapStore(
            repository: RecoveryRepository(),
            preferences: ephemeralRecoveryPreferences()
        )
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first { store.layout.positions[$0.id] != nil })
        let finiteLayout = store.layout

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: .nan, y: 0))

        #expect(store.loadingState == .layoutUnstable)
        #expect(store.layout == finiteLayout)
        #expect(store.canResetLayout)
    }

    @Test("Reduced-motion release becomes the next last-finite recovery point")
    func reducedMotionUpdatesFiniteCheckpoint() async throws {
        let store = WorkMapStore(repository: RecoveryRepository(), preferences: ephemeralRecoveryPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 20, y: 0))
        store.endDrag(
            node.id,
            translation: .init(x: 20, y: 0),
            predictedEndTranslation: .init(x: 45, y: 0),
            reduceMotion: true
        )
        let releasedLayout = store.layout

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: .nan, y: 0))

        #expect(store.loadingState == .layoutUnstable)
        #expect(store.layout == releasedLayout)
    }

    @Test("A settling-bound failure pauses then Reset Layout recovers")
    func settlingBoundFailureRecovers() async throws {
        let store = WorkMapStore(
            repository: RecoveryRepository(),
            preferences: ephemeralRecoveryPreferences(),
            settlingBound: 0
        )
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })
        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 20, y: 0))
        store.endDrag(
            node.id,
            translation: .init(x: 20, y: 0),
            predictedEndTranslation: .init(x: 80, y: 0),
            reduceMotion: false
        )
        await waitUntil { store.loadingState == .layoutUnstable }

        store.requestResetLayout()

        #expect(store.loadingState == .loaded)
        #expect(store.layout.positions.values.allSatisfy { $0.x.isFinite && $0.y.isFinite })
    }

    @Test("Retrying a snapshot preserves pins that still belong to the graph")
    func retryPreservesCompatiblePins() async throws {
        let preferences = ephemeralRecoveryPreferences()
        let store = WorkMapStore(repository: RecoveryRepository(), preferences: preferences)
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first { store.layout.positions[$0.id] != nil })
        store.pin(node.id)
        let pinnedPoint = try #require(store.layout.positions[node.id])

        await store.load()
        store.focusProject(project.id)

        #expect(store.layout.pinnedNodeIDs.contains(node.id))
        #expect(store.layout.positions[node.id] == pinnedPoint)
    }

    @Test("Manual pan stops follow and Escape unwinds follow before local and project focus")
    func followAndEscapePriority() async throws {
        let store = WorkMapStore(repository: RecoveryRepository(), preferences: ephemeralRecoveryPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })
        store.select(node.id)
        store.focusSelectedSubgraph()
        store.followSelected()
        #expect(store.isFollowing)
        #expect(store.followedNode?.id == node.id)

        store.handleEscape()
        #expect(!store.isFollowing)
        #expect(store.followedNode == nil)
        #expect(store.localFocusNodeID == node.id)
        #expect(store.mode == .project(project.id))

        store.handleEscape()
        #expect(store.localFocusNodeID == nil)
        #expect(store.mode == .project(project.id))

        store.followSelected()
        store.panViewport(by: .init(x: 8, y: 4))
        #expect(!store.isFollowing)

        store.followSelected()
        store.zoom(by: 1.1)
        #expect(!store.isFollowing)

        store.handleEscape()
        #expect(store.mode == .constellation)
    }

    @Test("Entity filters intersect and clear back to the complete default")
    func entityFiltersIntersect() async throws {
        let store = WorkMapStore(repository: RecoveryRepository(), preferences: ephemeralRecoveryPreferences())
        await store.load()
        var filter = store.filter
        filter.timeRange = .all
        filter.taskID = "task:campaign:dispatch-hardening"
        filter.gateID = "gate:filecopia:policy"
        store.updateFilter(filter)
        #expect(store.projection.nodes.isEmpty)
        #expect(store.hasActiveFilters)

        store.clearFilters()
        #expect(store.filter == .default)
        #expect(!store.projection.nodes.isEmpty)
    }

    private func waitUntil(_ condition: @escaping @MainActor () -> Bool) async {
        for _ in 0..<200 {
            if condition() { return }
            await Task.yield()
        }
        Issue.record("Timed out waiting for recovery state")
    }
}

private enum RecoveryError: Error { case stopped }

private struct RecoveryRepository: WorkMapRepository {
    var events: [WorkMapEvent] = []
    var snapshotError: RecoveryError?
    var terminalError: RecoveryError?

    func loadSnapshot() async throws -> WorkMapSnapshot {
        if let snapshotError { throw snapshotError }
        return PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { continuation in
            for event in events where event.sequence > sequence { continuation.yield(event) }
            continuation.finish(throwing: terminalError)
        }
    }
}

private actor GapSnapshotScript {
    let first: WorkMapSnapshot
    let fresh: WorkMapSnapshot
    private var loads = 0

    init(now: Date) {
        first = PreviewWorkMapFixture.snapshot(now: now)
        fresh = WorkMapSnapshot(
            sequence: 43,
            generatedAt: now.addingTimeInterval(10),
            nodes: first.nodes,
            edges: first.edges
        )
    }

    func next() -> WorkMapSnapshot {
        defer { loads += 1 }
        return loads == 0 ? first : fresh
    }
}

private struct GapThenFreshRepository: WorkMapRepository {
    let script: GapSnapshotScript

    init(now: Date) { script = GapSnapshotScript(now: now) }

    func loadSnapshot() async throws -> WorkMapSnapshot { await script.next() }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { continuation in
            if sequence == 42 {
                continuation.yield(.init(sequence: 44, mutation: .removeNode("project:agentos")))
            }
            continuation.finish()
        }
    }
}

private actor SuspendedReconciliationScript {
    private let initial: WorkMapSnapshot
    private let newest: WorkMapSnapshot
    private var calls = 0
    private var continuation: CheckedContinuation<WorkMapSnapshot, any Error>?
    private(set) var isReconciliationSuspended = false

    init(now: Date) {
        initial = PreviewWorkMapFixture.snapshot(now: now)
        newest = WorkMapSnapshot(
            sequence: 100,
            generatedAt: now.addingTimeInterval(100),
            nodes: initial.nodes,
            edges: initial.edges
        )
    }

    func load() async throws -> WorkMapSnapshot {
        calls += 1
        if calls == 1 { return initial }
        if calls >= 3 { return newest }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                self.continuation = continuation
                isReconciliationSuspended = true
            }
        } onCancel: {
            Task { await self.cancelReconciliation() }
        }
    }

    private func cancelReconciliation() {
        isReconciliationSuspended = false
        continuation?.resume(throwing: CancellationError())
        continuation = nil
    }
}

private struct SuspendedReconciliationRepository: WorkMapRepository {
    let script: SuspendedReconciliationScript

    func loadSnapshot() async throws -> WorkMapSnapshot { try await script.load() }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { continuation in
            if sequence == 42 {
                continuation.yield(.init(sequence: 44, mutation: .removeNode("project:agentos")))
            }
            continuation.finish()
        }
    }
}

private func ephemeralRecoveryPreferences() -> WorkMapPreferencesStore {
    WorkMapPreferencesStore(
        defaults: UserDefaults(suiteName: "AgentOS.WorkMapRecoveryTests.\(UUID().uuidString)")!
    )
}
