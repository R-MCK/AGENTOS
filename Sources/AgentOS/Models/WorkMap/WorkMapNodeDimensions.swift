import Foundation

struct WorkMapCardSize: Equatable, Sendable {
    let width: Double
    let height: Double
}

enum WorkMapNodeDimensions {
    static let collisionPadding = 12.0

    static func size(for kind: WorkMapNodeKind) -> WorkMapCardSize {
        switch kind {
        case .project, .taskRun:
            WorkMapCardSize(width: 216, height: 96)
        case .historyGroup, .overflowGroup:
            WorkMapCardSize(width: 184, height: 68)
        default:
            WorkMapCardSize(width: 190, height: 74)
        }
    }

    static func rectanglesIntersect(
        _ lhsPoint: WorkMapPoint,
        kind lhsKind: WorkMapNodeKind,
        _ rhsPoint: WorkMapPoint,
        kind rhsKind: WorkMapNodeKind,
        padding: Double = collisionPadding
    ) -> Bool {
        let lhs = size(for: lhsKind)
        let rhs = size(for: rhsKind)
        return abs(lhsPoint.x - rhsPoint.x) < (lhs.width + rhs.width) / 2 + padding
            && abs(lhsPoint.y - rhsPoint.y) < (lhs.height + rhs.height) / 2 + padding
    }
}
