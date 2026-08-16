import Foundation

struct WorkMapPhysicsResolution: Equatable, Sendable {
    var positions: [WorkMapNodeID: WorkMapPoint]
    var affectedNodeIDs: Set<WorkMapNodeID>
}

enum WorkMapPhysicsEngine {
    static let neighbourMaximumStep = 24.0
    static let springResponse = 0.35
    static let springDamping = 1.0

    private static let neighbourSeparation = 190.0

    static func resolveDrag(
        draggedID: WorkMapNodeID,
        target: WorkMapPoint,
        layout: WorkMapLayout,
        pinnedNodeIDs: Set<WorkMapNodeID>,
        edges: [WorkMapEdge],
        visibleNodeIDs: Set<WorkMapNodeID>,
        taskAnchorIDs: Set<WorkMapNodeID>
    ) -> WorkMapPhysicsResolution {
        guard layout.positions[draggedID] != nil, visibleNodeIDs.contains(draggedID) else {
            return WorkMapPhysicsResolution(positions: layout.positions, affectedNodeIDs: [])
        }

        var positions = layout.positions
        positions[draggedID] = target
        var affected: Set<WorkMapNodeID> = [draggedID]
        let connected = Set(edges.compactMap { edge -> WorkMapNodeID? in
            if edge.sourceID == draggedID { return edge.targetID }
            if edge.targetID == draggedID { return edge.sourceID }
            return nil
        })

        for neighbourID in connected.sorted(by: { $0.rawValue < $1.rawValue }) {
            guard neighbourID != draggedID,
                  visibleNodeIDs.contains(neighbourID),
                  !pinnedNodeIDs.contains(neighbourID),
                  !taskAnchorIDs.contains(neighbourID),
                  let origin = layout.positions[neighbourID]
            else { continue }

            let dx = origin.x - target.x
            let dy = origin.y - target.y
            let distance = hypot(dx, dy)
            guard distance < neighbourSeparation else { continue }

            let direction: WorkMapPoint
            if distance > .ulpOfOne {
                direction = WorkMapPoint(x: dx / distance, y: dy / distance)
            } else {
                direction = deterministicDirection(for: neighbourID)
            }
            let step = min(neighbourMaximumStep, neighbourSeparation - distance)
            positions[neighbourID] = WorkMapPoint(
                x: origin.x + direction.x * step,
                y: origin.y + direction.y * step
            )
            affected.insert(neighbourID)
        }

        return WorkMapPhysicsResolution(positions: positions, affectedNodeIDs: affected)
    }

    static func releaseVelocity(
        translation: WorkMapPoint,
        predictedEndTranslation: WorkMapPoint
    ) -> WorkMapPoint {
        WorkMapPoint(
            x: predictedEndTranslation.x - translation.x,
            y: predictedEndTranslation.y - translation.y
        )
    }

    static func springPosition(
        from start: WorkMapPoint,
        to target: WorkMapPoint,
        initialVelocity: WorkMapPoint,
        elapsed: Double
    ) -> WorkMapPoint {
        guard elapsed > 0 else { return start }
        let omega = 2 * Double.pi / springResponse
        return WorkMapPoint(
            x: criticallyDamped(
                start: start.x,
                target: target.x,
                velocity: initialVelocity.x,
                elapsed: elapsed,
                omega: omega
            ),
            y: criticallyDamped(
                start: start.y,
                target: target.y,
                velocity: initialVelocity.y,
                elapsed: elapsed,
                omega: omega
            )
        )
    }

    private static func criticallyDamped(
        start: Double,
        target: Double,
        velocity: Double,
        elapsed: Double,
        omega: Double
    ) -> Double {
        let displacement = start - target
        return target + (displacement + (velocity + omega * displacement) * elapsed) * exp(-omega * elapsed)
    }

    private static func deterministicDirection(for nodeID: WorkMapNodeID) -> WorkMapPoint {
        let checksum = nodeID.rawValue.utf8.reduce(0) { ($0 &* 31) &+ Int($1) }
        let angle = Double(checksum % 360) * .pi / 180
        return WorkMapPoint(x: cos(angle), y: sin(angle))
    }
}
