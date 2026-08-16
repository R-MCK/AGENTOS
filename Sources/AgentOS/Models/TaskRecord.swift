import Foundation

enum TaskPriority: String, CaseIterable, Codable, Sendable {
    case low
    case normal
    case high
    case critical

    var label: String { rawValue.capitalized }
}

enum RunState: String, CaseIterable, Codable, Sendable {
    case draft
    case admitted
    case queued
    case running
    case validating
    case publishingPR = "publishing_pr"
    case readyForHuman = "ready_for_human"
    case awaitingInput = "awaiting_input"
    case remediating
    case failed
    case cancelled
    case closed

    var label: String {
        switch self {
        case .publishingPR: "Publishing PR"
        case .readyForHuman: "Ready for human"
        case .awaitingInput: "Awaiting input"
        default: rawValue.capitalized
        }
    }
}

enum EvidenceResult: String, Codable, Sendable {
    case pass = "PASS"
    case fail = "FAIL"
    case unknown = "UNKNOWN"
}

struct EvidenceRecord: Identifiable, Hashable, Sendable {
    let id: UUID
    let name: String
    let source: String
    let result: EvidenceResult
    let summary: String

    init(
        id: UUID = UUID(),
        name: String,
        source: String,
        result: EvidenceResult,
        summary: String
    ) {
        self.id = id
        self.name = name
        self.source = source
        self.result = result
        self.summary = summary
    }
}

struct TaskRecord: Identifiable, Hashable, Sendable {
    let id: UUID
    var title: String
    var projectName: String
    var summary: String
    var definitionOfDone: [String]
    var priority: TaskPriority
    var runState: RunState
    var updatedAt: Date
    var pullRequestNumber: Int?
    var evidence: [EvidenceRecord]

    var needsAttention: Bool {
        runState == .awaitingInput || runState == .readyForHuman || evidence.contains { $0.result != .pass }
    }

    init(
        id: UUID = UUID(),
        title: String,
        projectName: String,
        summary: String,
        definitionOfDone: [String],
        priority: TaskPriority,
        runState: RunState,
        updatedAt: Date = .now,
        pullRequestNumber: Int? = nil,
        evidence: [EvidenceRecord] = []
    ) {
        self.id = id
        self.title = title
        self.projectName = projectName
        self.summary = summary
        self.definitionOfDone = definitionOfDone
        self.priority = priority
        self.runState = runState
        self.updatedAt = updatedAt
        self.pullRequestNumber = pullRequestNumber
        self.evidence = evidence
    }
}
