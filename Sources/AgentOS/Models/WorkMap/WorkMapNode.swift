import Foundation

struct WorkMapNodeID: RawRepresentable, Hashable, Codable, Sendable, ExpressibleByStringLiteral {
    let rawValue: String

    init(rawValue: String) { self.rawValue = rawValue }
    init(_ rawValue: String) { self.rawValue = rawValue }
    init(stringLiteral value: String) { self.rawValue = value }
}

enum WorkMapNodeKind: String, CaseIterable, Codable, Sendable {
    case project, taskRun, agentAttempt, gate, artifact, runner, humanInput, historyGroup, overflowGroup
}

enum WorkMapNodeStatus: String, CaseIterable, Codable, Sendable {
    case queued, running, waiting, blocked, passed, failed, cancelled, completed, unknown, restricted
}

struct WorkMapNode: Identifiable, Hashable, Codable, Sendable {
    let id: WorkMapNodeID
    let kind: WorkMapNodeKind
    let projectID: UUID
    let parentID: WorkMapNodeID?
    var title: String
    var subtitle: String
    var status: WorkMapNodeStatus
    var updatedAt: Date
    var metadata: [String: String]
}
