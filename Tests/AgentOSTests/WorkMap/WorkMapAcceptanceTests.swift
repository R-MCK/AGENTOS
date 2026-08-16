import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map acceptance")
@MainActor
struct WorkMapAcceptanceTests {
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    @Test("Ordered preview events preserve a read-only acceptance workflow")
    func orderedWorkflowAndPresentationIntentsStayReadOnly() async throws {
        let originalSnapshot = PreviewWorkMapFixture.snapshot(now: now)
        let builderID: WorkMapNodeID = "attempt:filecopia:builder"
        let remediationID: WorkMapNodeID = "attempt:filecopia:remediation"
        let projectID = try #require(originalSnapshot.nodes.first { $0.id == builderID }?.projectID)
        let repository = PreviewWorkMapRepository(now: now, events: acceptanceEvents(projectID: projectID))
        let preferences = allHistoryPreferences()
        let store = WorkMapStore(repository: repository, preferences: preferences)

        #expect(!originalSnapshot.nodes.contains { $0.id == remediationID })
        #expect(!originalSnapshot.nodes.contains { $0.id == "artifact:filecopia:remediation-evidence" })
        #expect(!originalSnapshot.edges.contains { $0.id.rawValue == "edge:filecopia:pull-request-handoff" })

        await store.load()
        await waitUntil { store.confirmedSequence == 49 }

        #expect(store.projection.nodes.contains {
            $0.id == "gate:filecopia:policy" && $0.kind == .gate && $0.status == .failed
        })
        #expect(store.projection.edges.contains {
            $0.id.rawValue == "edge:filecopia:policy-blocks-task" &&
            $0.sourceID == "gate:filecopia:policy" &&
            $0.targetID == "task:filecopia:upload-admission" &&
            $0.relationship == .blocks
        })
        #expect(store.projection.nodes.contains {
            $0.id == remediationID && $0.parentID == builderID && $0.kind == .agentAttempt && $0.status == .running
        })
        #expect(store.projection.nodes.contains {
            $0.id == "input:filecopia:release-owner" && $0.kind == .humanInput && $0.status == .waiting
        })
        #expect(store.projection.nodes.contains {
            $0.id == "artifact:filecopia:remediation-evidence" &&
            $0.kind == .artifact && $0.status == .completed && $0.metadata["artifactType"] == "evidence"
        })
        #expect(store.projection.edges.contains {
            $0.id.rawValue == "edge:filecopia:remediation-produces-evidence" &&
            $0.sourceID == remediationID &&
            $0.targetID == "artifact:filecopia:remediation-evidence" &&
            $0.relationship == .produces
        })
        #expect(store.projection.nodes.contains {
            $0.id == "artifact:filecopia:pull-request" && $0.metadata["artifactType"] == "pull_request"
        })
        #expect(store.projection.edges.contains {
            $0.id.rawValue == "edge:filecopia:pull-request-handoff" &&
            $0.sourceID == "artifact:filecopia:pull-request" &&
            $0.targetID == "input:filecopia:release-owner" &&
            $0.relationship == .handsOffTo
        })
        #expect(store.authority == .readOnly)

        let confirmedSequence = store.confirmedSequence
        let confirmedStatuses = Dictionary(uniqueKeysWithValues: store.projection.nodes.map { ($0.id, $0.status) })
        let confirmedGateOutcomes = Dictionary(uniqueKeysWithValues: store.projection.nodes.filter { $0.kind == .gate }.map { ($0.id, $0.status) })

        let projectNode = try #require(store.projection.nodes.first { $0.projectID == projectID && $0.kind == .project })
        store.select(projectNode.id)
        store.focusProject(projectNode.id)
        let start = try #require(store.layout.positions[remediationID])
        store.beginDrag(remediationID)
        store.updateDrag(remediationID, translation: .init(x: 12, y: -6))
        store.endDrag(
            remediationID,
            translation: .init(x: 12, y: -6),
            predictedEndTranslation: .init(x: 12, y: -6),
            reduceMotion: true
        )
        #expect(store.layout.positions[remediationID] != start)
        store.pin(remediationID)
        store.unpin(remediationID)
        store.pin(remediationID)
        store.requestResetLayout()
        store.confirmResetLayout()
        store.panViewport(by: .init(x: 16, y: -10))
        store.zoom(by: 1.2, anchoredAt: .init(x: 320, y: 220))

        var filter = store.filter
        filter.statuses = [.failed, .waiting, .running]
        store.updateFilter(filter)
        filter.query = "remediation"
        store.updateFilter(filter)
        filter.query = ""
        filter.statuses = Set(WorkMapNodeStatus.allCases)
        store.updateFilter(filter)

        #expect(store.confirmedSequence == confirmedSequence)
        #expect(Dictionary(uniqueKeysWithValues: store.projection.nodes.map { ($0.id, $0.status) }) == confirmedStatuses)
        #expect(Dictionary(uniqueKeysWithValues: store.projection.nodes.filter { $0.kind == .gate }.map { ($0.id, $0.status) }) == confirmedGateOutcomes)
        #expect(store.authority == .readOnly)
        #expect(try await repository.loadSnapshot() == originalSnapshot)
    }

    @Test("Disconnect retry reconciles a fresh preview snapshot without duplicate IDs")
    func staleThenFreshReconciliation() async throws {
        let original = PreviewWorkMapFixture.snapshot(now: now)
        var fresh = original
        fresh.sequence = 50
        fresh.generatedAt = now.addingTimeInterval(60)
        let projectID = try #require(original.nodes.first { $0.id == "project:filecopia-dms" }?.projectID)
        fresh.nodes.append(WorkMapNode(
            id: "attempt:filecopia:fresh-reconciled",
            kind: .agentAttempt,
            projectID: projectID,
            parentID: "task:filecopia:upload-admission",
            title: "Fresh reconciled attempt",
            subtitle: "Loaded from the replacement snapshot",
            status: .running,
            updatedAt: fresh.generatedAt,
            metadata: ["agent": "builder"]
        ))
        fresh.sortGraph()
        let repository = ScriptedFreshRepository(first: original, fresh: fresh)
        let store = WorkMapStore(repository: repository, preferences: allHistoryPreferences())

        await store.load()
        await waitUntil { if case .stale = store.loadingState { true } else { false } }
        #expect(store.loadingState == .stale(lastConfirmedAt: now))

        await store.load()
        await waitUntil { store.loadingState == .loaded && store.confirmedSequence == 50 }

        let nodeIDs = store.projection.nodes.map(\.id)
        let edgeIDs = store.projection.edges.map(\.id)
        #expect(store.confirmedSequence == 50)
        #expect(store.lastConfirmedAt == fresh.generatedAt)
        #expect(store.projection.nodes.contains { $0.id == "attempt:filecopia:fresh-reconciled" })
        #expect(Set(nodeIDs).count == nodeIDs.count)
        #expect(Set(edgeIDs).count == edgeIDs.count)
        #expect(store.loadingState == .loaded)
    }

    @Test("Performance launch configuration stays local, bounded, and read-only")
    func performanceLaunchRoute() async throws {
        let configuration = WorkMapPreviewLaunchConfiguration.resolve(
            arguments: ["AgentOS", WorkMapPreviewLaunchConfiguration.performanceArgument],
            now: now
        )
        let store = WorkMapStore(
            repository: configuration.repository,
            preferences: configuration.preferences,
            sourceLabel: configuration.sourceLabel
        )

        await store.load()
        let projectID = try #require(configuration.initialProjectID)
        store.focusProject(projectID)
        let beforeSequence = store.confirmedSequence

        #expect(configuration.isPerformancePreview)
        #expect(WorkMapPreviewLaunchConfiguration.requestsPerformancePreview(
            arguments: [WorkMapPreviewLaunchConfiguration.performanceArgument]
        ))
        #expect(WorkMapPreviewLaunchConfiguration.requestedAppSection(
            arguments: [WorkMapPreviewLaunchConfiguration.performanceArgument]
        ) == .workMap)
        #expect(store.sourceLabel == "Local performance preview")
        #expect(store.authority == .readOnly)
        #expect(store.projection.nodes.count == 250)
        #expect(store.projection.edges.count == 500)
        #expect(store.layout.positions.count == 250)

        store.panViewport(by: .init(x: 20, y: -8))
        store.zoom(by: 1.1)
        #expect(store.confirmedSequence == beforeSequence)
        #expect(store.authority == .readOnly)
    }

    private func acceptanceEvents(projectID: UUID) -> [WorkMapEvent] {
        let failedGate = WorkMapNode(
            id: "gate:filecopia:policy",
            kind: .gate,
            projectID: projectID,
            parentID: "task:filecopia:upload-admission",
            title: "Policy gate",
            subtitle: "Policy evidence rejected",
            status: .failed,
            updatedAt: now.addingTimeInterval(1),
            metadata: ["gateType": "policy"]
        )
        let remediation = WorkMapNode(
            id: "attempt:filecopia:remediation",
            kind: .agentAttempt,
            projectID: projectID,
            parentID: "attempt:filecopia:builder",
            title: "Remediation attempt",
            subtitle: "Addressing policy evidence",
            status: .running,
            updatedAt: now.addingTimeInterval(2),
            metadata: ["agent": "builder"]
        )
        let humanWait = WorkMapNode(
            id: "input:filecopia:release-owner",
            kind: .humanInput,
            projectID: projectID,
            parentID: "task:filecopia:upload-admission",
            title: "Release owner decision",
            subtitle: "Awaiting named policy authority",
            status: .waiting,
            updatedAt: now.addingTimeInterval(3),
            metadata: ["authority": "release_owner"]
        )
        let evidence = WorkMapNode(
            id: "artifact:filecopia:remediation-evidence",
            kind: .artifact,
            projectID: projectID,
            parentID: "task:filecopia:upload-admission",
            title: "Remediation evidence",
            subtitle: "Bounded validation report",
            status: .completed,
            updatedAt: now.addingTimeInterval(4),
            metadata: ["artifactType": "evidence"]
        )
        let pullRequest = WorkMapNode(
            id: "artifact:filecopia:pull-request",
            kind: .artifact,
            projectID: projectID,
            parentID: "task:filecopia:upload-admission",
            title: "Pull request",
            subtitle: "Handed off for human review",
            status: .completed,
            updatedAt: now.addingTimeInterval(6),
            metadata: ["artifactType": "pull_request"]
        )

        return [
            WorkMapEvent(sequence: 43, mutation: .upsertNode(failedGate)),
            WorkMapEvent(sequence: 44, mutation: .upsertNode(remediation)),
            WorkMapEvent(sequence: 45, mutation: .upsertNode(humanWait)),
            WorkMapEvent(sequence: 46, mutation: .upsertNode(evidence)),
            WorkMapEvent(sequence: 47, mutation: .upsertEdge(WorkMapEdge(
                id: .init(rawValue: "edge:filecopia:remediation-produces-evidence"),
                sourceID: remediation.id,
                targetID: evidence.id,
                relationship: .produces,
                updatedAt: now.addingTimeInterval(5)
            ))),
            WorkMapEvent(sequence: 48, mutation: .upsertNode(pullRequest)),
            WorkMapEvent(sequence: 49, mutation: .upsertEdge(WorkMapEdge(
                id: .init(rawValue: "edge:filecopia:pull-request-handoff"),
                sourceID: pullRequest.id,
                targetID: humanWait.id,
                relationship: .handsOffTo,
                updatedAt: now.addingTimeInterval(7)
            )))
        ]
    }

    private func allHistoryPreferences() -> WorkMapPreferencesStore {
        let defaults = UserDefaults(suiteName: "AgentOS.WorkMapAcceptanceTests.\(UUID().uuidString)")!
        let preferences = WorkMapPreferencesStore(defaults: defaults)
        var value = WorkMapPresentationPreferences.default
        value.filter.timeRange = .all
        preferences.save(value)
        return preferences
    }

    private func waitUntil(_ condition: @escaping @MainActor () -> Bool) async {
        for _ in 0..<300 {
            if condition() { return }
            await Task.yield()
        }
        Issue.record("Timed out waiting for acceptance state")
    }
}

private enum AcceptanceError: Error { case disconnected }

private struct ScriptedFreshRepository: WorkMapRepository {
    private let state: State

    init(first: WorkMapSnapshot, fresh: WorkMapSnapshot) {
        state = State(first: first, fresh: fresh)
    }

    func loadSnapshot() async throws -> WorkMapSnapshot {
        state.nextSnapshot()
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        state.stream(after: sequence)
    }

    private final class State: @unchecked Sendable {
        private let lock = NSLock()
        private let first: WorkMapSnapshot
        private let fresh: WorkMapSnapshot
        private var loadCount = 0

        init(first: WorkMapSnapshot, fresh: WorkMapSnapshot) {
            self.first = first
            self.fresh = fresh
        }

        func nextSnapshot() -> WorkMapSnapshot {
            lock.lock()
            defer { lock.unlock() }
            loadCount += 1
            return loadCount == 1 ? first : fresh
        }

        func stream(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
            lock.lock()
            let shouldDisconnect = loadCount == 1
            lock.unlock()
            return AsyncThrowingStream { continuation in
                if shouldDisconnect {
                    continuation.finish(throwing: AcceptanceError.disconnected)
                } else {
                    continuation.finish()
                }
            }
        }
    }
}
