import Foundation

struct WorkMapCardSize: Equatable, Sendable {
    let width: Double
    let height: Double

    func scaled(by factor: Double) -> WorkMapCardSize {
        WorkMapCardSize(width: width * factor, height: height * factor)
    }
}

enum WorkMapNodeDimensions {
    static let collisionPadding = 12.0
    static let constellationProjectSize = WorkMapCardSize(width: 252, height: 184)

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

enum WorkMapRenderScene: Equatable, Sendable {
    case constellation
    case focusedProject
}

struct WorkMapRenderGeometry: Equatable, Sendable {
    let scene: WorkMapRenderScene
    let viewportScale: Double

    init(scene: WorkMapRenderScene, viewportScale: Double) {
        self.scene = scene
        self.viewportScale = viewportScale.isFinite && viewportScale > 0 ? viewportScale : 1
    }

    init(mode: WorkMapSceneMode, viewportScale: Double) {
        self.init(
            scene: mode == .constellation ? .constellation : .focusedProject,
            viewportScale: viewportScale
        )
    }

    static let defaultFocusedProject = WorkMapRenderGeometry(scene: .focusedProject, viewportScale: 1)

    func sceneSize(for kind: WorkMapNodeKind) -> WorkMapCardSize {
        if scene == .constellation, kind == .project {
            return WorkMapNodeDimensions.constellationProjectSize.scaled(by: 1 / viewportScale)
        }
        return WorkMapNodeDimensions.size(for: kind)
    }

    func screenSize(for kind: WorkMapNodeKind) -> WorkMapCardSize {
        if scene == .constellation, kind == .project {
            return WorkMapNodeDimensions.constellationProjectSize
        }
        return WorkMapNodeDimensions.size(for: kind).scaled(by: viewportScale)
    }

    var sceneCollisionPadding: Double {
        scene == .constellation ? WorkMapNodeDimensions.collisionPadding / viewportScale
            : WorkMapNodeDimensions.collisionPadding
    }

    func rectanglesIntersect(
        _ lhsPoint: WorkMapPoint,
        kind lhsKind: WorkMapNodeKind,
        _ rhsPoint: WorkMapPoint,
        kind rhsKind: WorkMapNodeKind
    ) -> Bool {
        let lhs = sceneSize(for: lhsKind)
        let rhs = sceneSize(for: rhsKind)
        return abs(lhsPoint.x - rhsPoint.x) < (lhs.width + rhs.width) / 2 + sceneCollisionPadding
            && abs(lhsPoint.y - rhsPoint.y) < (lhs.height + rhs.height) / 2 + sceneCollisionPadding
    }
}
