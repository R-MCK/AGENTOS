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
    var taskID: WorkMapNodeID?
    var agentID: WorkMapNodeID?
    var gateID: WorkMapNodeID?

    init(
        timeRange: WorkMapTimeRange,
        query: String,
        statuses: Set<WorkMapNodeStatus>,
        kinds: Set<WorkMapNodeKind>,
        projectID: UUID?,
        runnerID: WorkMapNodeID?,
        taskID: WorkMapNodeID? = nil,
        agentID: WorkMapNodeID? = nil,
        gateID: WorkMapNodeID? = nil
    ) {
        self.timeRange = timeRange
        self.query = query
        self.statuses = statuses
        self.kinds = kinds
        self.projectID = projectID
        self.runnerID = runnerID
        self.taskID = taskID
        self.agentID = agentID
        self.gateID = gateID
    }

    static let `default` = WorkMapFilter(
        timeRange: .live,
        query: "",
        statuses: Set(WorkMapNodeStatus.allCases),
        kinds: Set(WorkMapNodeKind.allCases),
        projectID: nil,
        runnerID: nil,
        taskID: nil,
        agentID: nil,
        gateID: nil
    )
}

struct WorkMapRenderBudget: Hashable, Sendable {
    var maxNodes: Int
    var maxEdges: Int

    static let `default` = WorkMapRenderBudget(maxNodes: 250, maxEdges: 500)
}

struct WorkMapProjectionExpansion: Hashable, Sendable {
    var focusedGroupID: WorkMapNodeID?
    var zoomedGroupID: WorkMapNodeID?
    var memberIDs: Set<WorkMapNodeID>
    var edgeIDs: Set<WorkMapEdgeID>
    var title: String?
    var kind: WorkMapNodeKind?

    init(
        focusedGroupID: WorkMapNodeID?,
        zoomedGroupID: WorkMapNodeID?,
        memberIDs: Set<WorkMapNodeID> = [],
        edgeIDs: Set<WorkMapEdgeID> = [],
        title: String? = nil,
        kind: WorkMapNodeKind? = nil
    ) {
        self.focusedGroupID = focusedGroupID
        self.zoomedGroupID = zoomedGroupID
        self.memberIDs = memberIDs
        self.edgeIDs = edgeIDs
        self.title = title
        self.kind = kind
    }

    static let none = WorkMapProjectionExpansion(focusedGroupID: nil, zoomedGroupID: nil)

    var requestedGroupID: WorkMapNodeID? { focusedGroupID ?? zoomedGroupID }
}
