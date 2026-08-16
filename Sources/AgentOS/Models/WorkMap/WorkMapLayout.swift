import Foundation

struct WorkMapPoint: Hashable, Codable, Sendable {
    var x: Double
    var y: Double
}

struct WorkMapViewport: Hashable, Codable, Sendable {
    var offset: WorkMapPoint
    var scale: Double

    static let `default` = WorkMapViewport(offset: .init(x: 0, y: 0), scale: 1)
}

enum WorkMapSceneMode: Hashable, Codable, Sendable {
    case constellation
    case project(WorkMapNodeID)
}

struct WorkMapLayout: Equatable, Sendable {
    var positions: [WorkMapNodeID: WorkMapPoint]
    var pinnedNodeIDs: Set<WorkMapNodeID>
}

extension WorkMapTimeRange: Codable {
    private enum CodingValue: String, Codable {
        case live, hours24, days7, days30, all
    }

    init(from decoder: Decoder) throws {
        switch try CodingValue(from: decoder) {
        case .live: self = .live
        case .hours24: self = .hours24
        case .days7: self = .days7
        case .days30: self = .days30
        case .all: self = .all
        }
    }

    func encode(to encoder: Encoder) throws {
        let value: CodingValue
        switch self {
        case .live: value = .live
        case .hours24: value = .hours24
        case .days7: value = .days7
        case .days30: value = .days30
        case .all: value = .all
        }
        try value.encode(to: encoder)
    }
}

extension WorkMapFilter: Codable {
    private enum CodingKeys: String, CodingKey {
        case timeRange, query, statuses, kinds, projectID, runnerID, taskID, agentID, gateID
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            timeRange: try container.decode(WorkMapTimeRange.self, forKey: .timeRange),
            query: try container.decode(String.self, forKey: .query),
            statuses: try container.decode(Set<WorkMapNodeStatus>.self, forKey: .statuses),
            kinds: try container.decode(Set<WorkMapNodeKind>.self, forKey: .kinds),
            projectID: try container.decodeIfPresent(UUID.self, forKey: .projectID),
            runnerID: try container.decodeIfPresent(WorkMapNodeID.self, forKey: .runnerID),
            taskID: try container.decodeIfPresent(WorkMapNodeID.self, forKey: .taskID),
            agentID: try container.decodeIfPresent(WorkMapNodeID.self, forKey: .agentID),
            gateID: try container.decodeIfPresent(WorkMapNodeID.self, forKey: .gateID)
        )
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(timeRange, forKey: .timeRange)
        try container.encode(query, forKey: .query)
        try container.encode(statuses, forKey: .statuses)
        try container.encode(kinds, forKey: .kinds)
        try container.encodeIfPresent(projectID, forKey: .projectID)
        try container.encodeIfPresent(runnerID, forKey: .runnerID)
        try container.encodeIfPresent(taskID, forKey: .taskID)
        try container.encodeIfPresent(agentID, forKey: .agentID)
        try container.encodeIfPresent(gateID, forKey: .gateID)
    }
}
