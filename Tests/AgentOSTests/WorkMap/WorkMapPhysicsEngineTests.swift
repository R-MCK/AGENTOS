import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map physics")
struct WorkMapPhysicsEngineTests {
    private let moving: WorkMapNodeID = "agent:moving"
    private let neighbour: WorkMapNodeID = "gate:neighbour"
    private let anchor: WorkMapNodeID = "task:anchor"

    @Test("Dragged position tracks its target exactly while only connected visible neighbours yield")
    func directDragAndConnectedYield() throws {
        let hidden: WorkMapNodeID = "gate:hidden"
        let disconnected: WorkMapNodeID = "artifact:disconnected"
        let layout = WorkMapLayout(
            positions: [
                moving: .init(x: 0, y: 0),
                neighbour: .init(x: 90, y: 0),
                hidden: .init(x: 90, y: 0),
                disconnected: .init(x: 90, y: 0)
            ],
            pinnedNodeIDs: []
        )
        let result = WorkMapPhysicsEngine.resolveDrag(
            draggedID: moving,
            target: .init(x: 40, y: 10),
            layout: layout,
            pinnedNodeIDs: [],
            edges: [edge(moving, neighbour), edge(moving, hidden)],
            visibleNodeIDs: [moving, neighbour, disconnected],
            taskAnchorIDs: []
        )

        #expect(result.positions[moving] == WorkMapPoint(x: 40, y: 10))
        #expect(result.positions[hidden] == layout.positions[hidden])
        #expect(result.positions[disconnected] == layout.positions[disconnected])
        let original = try #require(layout.positions[neighbour])
        let yielded = try #require(result.positions[neighbour])
        #expect(hypot(yielded.x - original.x, yielded.y - original.y) <= 24.000_001)
        #expect(yielded != original)
    }

    @Test("Pinned nodes and task anchors do not yield but anchors can be explicitly dragged")
    func anchorsDoNotYield() {
        let layout = WorkMapLayout(
            positions: [moving: .init(x: 0, y: 0), neighbour: .init(x: 80, y: 0), anchor: .init(x: 90, y: 0)],
            pinnedNodeIDs: [neighbour]
        )
        let result = WorkMapPhysicsEngine.resolveDrag(
            draggedID: moving,
            target: .init(x: 70, y: 0),
            layout: layout,
            pinnedNodeIDs: [neighbour],
            edges: [edge(moving, neighbour), edge(moving, anchor)],
            visibleNodeIDs: Set(layout.positions.keys),
            taskAnchorIDs: [anchor]
        )
        #expect(result.positions[neighbour] == layout.positions[neighbour])
        #expect(result.positions[anchor] == layout.positions[anchor])

        let anchorDrag = WorkMapPhysicsEngine.resolveDrag(
            draggedID: anchor,
            target: .init(x: 144, y: 22),
            layout: layout,
            pinnedNodeIDs: [],
            edges: [],
            visibleNodeIDs: Set(layout.positions.keys),
            taskAnchorIDs: [anchor]
        )
        #expect(anchorDrag.positions[anchor] == WorkMapPoint(x: 144, y: 22))
    }

    @Test("Release velocity uses predicted translation delta and spring is critical")
    func releaseVelocityAndSpring() {
        #expect(
            WorkMapPhysicsEngine.releaseVelocity(
                translation: .init(x: 12, y: -4),
                predictedEndTranslation: .init(x: 42, y: 11)
            ) == WorkMapPoint(x: 30, y: 15)
        )
        #expect(WorkMapPhysicsEngine.springResponse == 0.35)
        #expect(WorkMapPhysicsEngine.springDamping == 1)
        #expect(
            WorkMapPhysicsEngine.springPosition(
                from: .init(x: 10, y: 20),
                to: .init(x: 110, y: 120),
                initialVelocity: .init(x: 30, y: -10),
                elapsed: 0
            ) == WorkMapPoint(x: 10, y: 20)
        )
    }

    @Test("Confirmed changes move only eligible connected neighbours by a deterministic bounded step")
    func confirmedChangeClusterIsBoundedAndDeterministic() throws {
        let pinned: WorkMapNodeID = "gate:pinned"
        let disconnected: WorkMapNodeID = "artifact:disconnected"
        let layout = WorkMapLayout(
            positions: [
                moving: .init(x: 0, y: 0), neighbour: .init(x: 90, y: 0),
                pinned: .init(x: 80, y: 20), anchor: .init(x: 70, y: -20),
                disconnected: .init(x: 12, y: 12)
            ],
            pinnedNodeIDs: [pinned]
        )
        let arguments = (
            changedNodeIDs: Set([moving]), previousNodeIDs: Set(layout.positions.keys), layout: layout,
            edges: [edge(moving, neighbour), edge(moving, pinned), edge(moving, anchor)],
            visibleNodeIDs: Set(layout.positions.keys), taskAnchorIDs: Set([anchor])
        )
        let first = WorkMapPhysicsEngine.resolveConfirmedChange(
            changedNodeIDs: arguments.changedNodeIDs,
            previousNodeIDs: arguments.previousNodeIDs,
            layout: arguments.layout,
            edges: arguments.edges,
            visibleNodeIDs: arguments.visibleNodeIDs,
            taskAnchorIDs: arguments.taskAnchorIDs
        )
        let second = WorkMapPhysicsEngine.resolveConfirmedChange(
            changedNodeIDs: arguments.changedNodeIDs,
            previousNodeIDs: arguments.previousNodeIDs,
            layout: arguments.layout,
            edges: arguments.edges,
            visibleNodeIDs: arguments.visibleNodeIDs,
            taskAnchorIDs: arguments.taskAnchorIDs
        )

        #expect(first == second)
        #expect(first.affectedNodeIDs == [moving, neighbour])
        #expect(first.positions[moving] == layout.positions[moving])
        #expect(first.positions[pinned] == layout.positions[pinned])
        #expect(first.positions[anchor] == layout.positions[anchor])
        #expect(first.positions[disconnected] == layout.positions[disconnected])
        let original = try #require(layout.positions[neighbour])
        let yielded = try #require(first.positions[neighbour])
        #expect(hypot(yielded.x - original.x, yielded.y - original.y) <= WorkMapPhysicsEngine.neighbourMaximumStep)
    }

    @Test("Inserted rendered card rectangles do not intersect across overview zoom scales")
    func confirmedInsertionUsesScaleAwareRenderGeometry() throws {
        let inserted: WorkMapNodeID = "attempt:inserted"
        let horizontal: WorkMapNodeID = "attempt:horizontal"
        let diagonal: WorkMapNodeID = "attempt:diagonal"
        for scale in [0.35, 1.0, 2.5] {
            let layout = WorkMapLayout(
                positions: [
                    inserted: .init(x: 0, y: 0),
                    horizontal: .init(x: 240 / scale, y: 0),
                    diagonal: .init(x: 100 / scale, y: 30 / scale)
                ],
                pinnedNodeIDs: [horizontal]
            )
            let geometry = WorkMapRenderGeometry(scene: .constellation, viewportScale: scale)
            let result = WorkMapPhysicsEngine.resolveConfirmedChange(
                changedNodeIDs: [inserted],
                previousNodeIDs: [horizontal, diagonal],
                layout: layout,
                edges: [],
                visibleNodeIDs: Set(layout.positions.keys),
                taskAnchorIDs: [diagonal],
                nodeKindsByID: [inserted: .project, horizontal: .project, diagonal: .project],
                renderGeometry: geometry
            )
            let insertedPoint = try #require(result.positions[inserted])
            let screenInserted = WorkMapPoint(x: insertedPoint.x * scale, y: insertedPoint.y * scale)
            for neighbourID in [horizontal, diagonal] {
                let neighbourPoint = try #require(result.positions[neighbourID])
                let screenNeighbour = WorkMapPoint(x: neighbourPoint.x * scale, y: neighbourPoint.y * scale)
                #expect(!rectanglesIntersect(
                    screenInserted, size: geometry.screenSize(for: .project),
                    screenNeighbour, size: geometry.screenSize(for: .project)
                ))
                #expect(result.positions[neighbourID] == layout.positions[neighbourID])
            }
        }
    }

    @Test("Focused graph card geometry scales with the viewport without changing scene clearance")
    func focusedInsertionUsesScaledRenderGeometry() throws {
        let inserted: WorkMapNodeID = "attempt:inserted"
        let neighbour: WorkMapNodeID = "attempt:neighbour"
        for scale in [0.35, 1.0, 2.5] {
            let layout = WorkMapLayout(
                positions: [inserted: .init(x: 0, y: 0), neighbour: .init(x: 180, y: 20)],
                pinnedNodeIDs: []
            )
            let geometry = WorkMapRenderGeometry(scene: .focusedProject, viewportScale: scale)
            let result = WorkMapPhysicsEngine.resolveConfirmedChange(
                changedNodeIDs: [inserted], previousNodeIDs: [neighbour], layout: layout,
                edges: [], visibleNodeIDs: Set(layout.positions.keys), taskAnchorIDs: [],
                nodeKindsByID: [inserted: .agentAttempt, neighbour: .agentAttempt],
                renderGeometry: geometry
            )
            let insertedPoint = try #require(result.positions[inserted])
            let neighbourPoint = try #require(result.positions[neighbour])
            #expect(!rectanglesIntersect(
                .init(x: insertedPoint.x * scale, y: insertedPoint.y * scale),
                size: geometry.screenSize(for: .agentAttempt),
                .init(x: neighbourPoint.x * scale, y: neighbourPoint.y * scale),
                size: geometry.screenSize(for: .agentAttempt)
            ))
            #expect(result.positions[neighbour] == layout.positions[neighbour])
        }
    }

    private func rectanglesIntersect(
        _ lhsPoint: WorkMapPoint,
        size lhsSize: WorkMapCardSize,
        _ rhsPoint: WorkMapPoint,
        size rhsSize: WorkMapCardSize
    ) -> Bool {
        abs(lhsPoint.x - rhsPoint.x) < (lhsSize.width + rhsSize.width) / 2
            && abs(lhsPoint.y - rhsPoint.y) < (lhsSize.height + rhsSize.height) / 2
    }

    private func edge(_ source: WorkMapNodeID, _ target: WorkMapNodeID) -> WorkMapEdge {
        WorkMapEdge(
            id: .init(rawValue: "\(source.rawValue)->\(target.rawValue)"),
            sourceID: source,
            targetID: target,
            relationship: .executes,
            updatedAt: .distantPast
        )
    }
}
