import Foundation

enum InboxItemKind: String, Sendable {
    case approval
    case question
    case blocker

    var label: String { rawValue.capitalized }
}

struct InboxItem: Identifiable, Hashable, Sendable {
    let id: UUID
    let taskID: UUID
    let taskTitle: String
    let kind: InboxItemKind
    let title: String
    let detail: String
    let createdAt: Date
    var isResolved: Bool

    init(
        id: UUID = UUID(),
        taskID: UUID,
        taskTitle: String,
        kind: InboxItemKind,
        title: String,
        detail: String,
        createdAt: Date = .now,
        isResolved: Bool = false
    ) {
        self.id = id
        self.taskID = taskID
        self.taskTitle = taskTitle
        self.kind = kind
        self.title = title
        self.detail = detail
        self.createdAt = createdAt
        self.isResolved = isResolved
    }
}

enum RunnerHealth: String, Sendable {
    case online
    case busy
    case offline

    var label: String { rawValue.capitalized }
}

struct RunnerRecord: Identifiable, Hashable, Sendable {
    let id: UUID
    let name: String
    let location: String
    let health: RunnerHealth
    let activeTaskTitle: String?
    let profiles: [String]
    let lastSeenAt: Date
}

struct ProjectRecord: Identifiable, Hashable, Sendable {
    let id: UUID
    let name: String
    let repository: String
    let defaultBranch: String
    let autonomySummary: String
    let requiredGates: [String]
}
