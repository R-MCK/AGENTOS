import Foundation

enum WorkMapTimeRange: Hashable, Sendable {
    case live
    case hours24
    case days7
    case days30
    case all

    func cutoff(relativeTo now: Date) -> Date? {
        let interval: TimeInterval

        switch self {
        case .live, .all:
            return nil
        case .hours24:
            interval = 24 * 60 * 60
        case .days7:
            interval = 7 * 24 * 60 * 60
        case .days30:
            interval = 30 * 24 * 60 * 60
        }

        return now.addingTimeInterval(-interval)
    }
}

struct WorkMapFilter: Hashable, Sendable {
    var timeRange: WorkMapTimeRange
    var query: String
    var statuses: Set<WorkMapNodeStatus>
    var kinds: Set<WorkMapNodeKind>
    var projectID: UUID?
    var runnerID: WorkMapNodeID?

    static let `default` = WorkMapFilter(
        timeRange: .live,
        query: "",
        statuses: Set(WorkMapNodeStatus.allCases),
        kinds: Set(WorkMapNodeKind.allCases),
        projectID: nil,
        runnerID: nil
    )
}

struct WorkMapRenderBudget: Hashable, Sendable {
    var maxNodes: Int
    var maxEdges: Int

    static let `default` = WorkMapRenderBudget(maxNodes: 250, maxEdges: 500)
}
