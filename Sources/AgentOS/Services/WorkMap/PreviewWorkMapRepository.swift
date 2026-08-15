import Foundation

struct PreviewWorkMapRepository: WorkMapRepository {
    private let now: Date
    private let injectedEvents: [WorkMapEvent]
    private let terminalError: (any Error)?

    init(
        now: Date = .now,
        events: [WorkMapEvent] = [],
        error: (any Error)? = nil
    ) {
        self.now = now
        self.injectedEvents = events
        self.terminalError = error
    }

    func loadSnapshot() async throws -> WorkMapSnapshot {
        PreviewWorkMapFixture.snapshot(now: now)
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
