import Foundation

struct PreviewWorkMapRepository: WorkMapRepository {
    private let snapshot: WorkMapSnapshot
    private let injectedEvents: [WorkMapEvent]
    private let terminalError: (any Error)?

    init(
        now: Date = .now,
        snapshot: WorkMapSnapshot? = nil,
        events: [WorkMapEvent] = [],
        error: (any Error)? = nil
    ) {
        self.snapshot = snapshot ?? PreviewWorkMapFixture.snapshot(now: now)
        self.injectedEvents = events
        self.terminalError = error
    }

    func loadSnapshot() async throws -> WorkMapSnapshot {
        snapshot
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { continuation in
            for event in injectedEvents where event.sequence > sequence {
                continuation.yield(event)
            }
            continuation.finish(throwing: terminalError)
        }
    }
}

struct WorkMapPreviewLaunchConfiguration {
    static let performanceArgument = "--work-map-performance-preview"

    let repository: PreviewWorkMapRepository
    let preferences: WorkMapPreferencesStore
    let sourceLabel: String
    let initialProjectID: WorkMapNodeID?
    let isPerformancePreview: Bool

    static func resolve(arguments: [String], now: Date = .now) -> Self {
        guard arguments.contains(performanceArgument) else {
            return Self(
                repository: PreviewWorkMapRepository(now: now),
                preferences: WorkMapPreferencesStore(),
                sourceLabel: "Local preview",
                initialProjectID: nil,
                isPerformancePreview: false
            )
        }

        let snapshot = PreviewWorkMapFixture.performanceSnapshot(
            nodeCount: 250,
            edgeCount: 500,
            now: now
        )
        return Self(
            repository: PreviewWorkMapRepository(now: now, snapshot: snapshot),
            preferences: WorkMapPreferencesStore(
                defaults: UserDefaults(suiteName: "AgentOS.WorkMapPerformancePreview.\(UUID().uuidString)")!
            ),
            sourceLabel: "Local performance preview",
            initialProjectID: "performance:project:0",
            isPerformancePreview: true
        )
    }

    static func requestsPerformancePreview(arguments: [String]) -> Bool {
        arguments.contains(performanceArgument)
    }

    static func requestedAppSection(arguments: [String]) -> AppSection? {
        requestsPerformancePreview(arguments: arguments) ? .workMap : nil
    }
}
