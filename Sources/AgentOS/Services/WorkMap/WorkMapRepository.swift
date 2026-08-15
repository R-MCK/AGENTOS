import Foundation

enum WorkMapMutation: Hashable, Sendable {
    case upsertNode(WorkMapNode)
    case removeNode(WorkMapNodeID)
    case upsertEdge(WorkMapEdge)
    case removeEdge(WorkMapEdgeID)
}

struct WorkMapEvent: Hashable, Sendable {
    let sequence: Int64
    let mutation: WorkMapMutation
}

enum WorkMapApplyOutcome: Equatable, Sendable {
    case applied
    case duplicate
    case gap(expected: Int64, received: Int64)
}

protocol WorkMapRepository: Sendable {
    func loadSnapshot() async throws -> WorkMapSnapshot
    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error>
}
