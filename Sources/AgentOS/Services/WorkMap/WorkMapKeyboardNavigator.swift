import Foundation

enum WorkMapNavigationDirection: Sendable {
    case up, down, left, right
}

enum WorkMapKeyboardNavigator {
    static func destination(
        from selectedID: WorkMapNodeID,
        direction: WorkMapNavigationDirection,
        positions: [WorkMapNodeID: WorkMapPoint],
        edges: [WorkMapEdge]
    ) -> WorkMapNodeID? {
        guard let origin = positions[selectedID] else { return nil }
        let connected = Set(edges.compactMap { edge -> WorkMapNodeID? in
            if edge.sourceID == selectedID { return edge.targetID }
            if edge.targetID == selectedID { return edge.sourceID }
            return nil
        })

        return connected.compactMap { id -> Candidate? in
            guard let point = positions[id] else { return nil }
            let distance: Double = switch direction {
            case .up: origin.y - point.y
            case .down: point.y - origin.y
            case .left: origin.x - point.x
            case .right: point.x - origin.x
            }
            guard distance.isFinite, distance > 0 else { return nil }
            return Candidate(id: id, directionalDistance: distance)
        }
        .min {
            if $0.directionalDistance != $1.directionalDistance {
                return $0.directionalDistance < $1.directionalDistance
            }
            return $0.id.rawValue < $1.id.rawValue
        }?.id
    }
}

enum WorkMapFollowPresentation {
    static func label(isFollowing: Bool) -> String {
        isFollowing ? "Stop Following" : "Follow"
    }

    static func accessibilityValue(isFollowing: Bool) -> String {
        isFollowing ? "Following" : "Not following"
    }
}

private struct Candidate {
    let id: WorkMapNodeID
    let directionalDistance: Double
}
