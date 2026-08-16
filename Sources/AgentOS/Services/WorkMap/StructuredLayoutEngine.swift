import Foundation

enum StructuredLayoutEngine {
    private static let attemptSpacing = 84.0
    private static let columnSpacing = 76.0
    private static let taskLaneGap = 120.0

    static func canonicalLayout(
        for projection: WorkMapProjection,
        mode: WorkMapSceneMode,
        pins: [WorkMapNodeID: WorkMapPoint]
    ) -> WorkMapLayout {
        var positions: [WorkMapNodeID: WorkMapPoint]

        switch mode {
        case .constellation:
            positions = constellationPositions(for: projection.nodes)
        case .project(let projectNodeID):
            positions = projectPositions(for: projection.nodes, projectNodeID: projectNodeID)
        }

        let pinnedNodeIDs = Set(pins.keys).intersection(Set(positions.keys))
        for nodeID in pinnedNodeIDs {
            positions[nodeID] = pins[nodeID]
        }

        return WorkMapLayout(positions: positions, pinnedNodeIDs: pinnedNodeIDs)
    }

    private static func constellationPositions(for nodes: [WorkMapNode]) -> [WorkMapNodeID: WorkMapPoint] {
        let projects = nodes.filter { $0.kind == .project }.sorted(by: stableOrder)
        var positions = Dictionary(uniqueKeysWithValues: projects.enumerated().map { index, project in
            (project.id, pointOnRing(index: index))
        })
        let projectCenters = Dictionary(uniqueKeysWithValues: projects.compactMap { project in
            positions[project.id].map { (project.projectID, $0) }
        })
        let unanchoredCenter = WorkMapPoint(x: 0, y: 0)

        for (_, projectNodes) in Dictionary(grouping: nodes.filter { $0.kind != .project }, by: \.projectID) {
            let center = projectCenters[projectNodes[0].projectID] ?? unanchoredCenter
            for (index, node) in projectNodes.sorted(by: stableOrder).enumerated() {
                positions[node.id] = childPoint(index: index, around: center)
            }
        }

        return positions
    }

    private static func pointOnRing(index: Int) -> WorkMapPoint {
        let slotsPerRing = 8
        let ring = index / slotsPerRing
        let slot = index % slotsPerRing
        let angle = (2 * Double.pi * Double(slot)) / Double(slotsPerRing)
        let radius = 360 + Double(ring * 260)
        return WorkMapPoint(x: cos(angle) * radius, y: sin(angle) * radius)
    }

    private static func childPoint(index: Int, around center: WorkMapPoint) -> WorkMapPoint {
        let slotsPerRing = 6
        let ring = index / slotsPerRing
        let slot = index % slotsPerRing
        let angle = (2 * Double.pi * Double(slot)) / Double(slotsPerRing)
        let radius = 120 + Double(ring * 72)
        return WorkMapPoint(x: center.x + cos(angle) * radius, y: center.y + sin(angle) * radius)
    }

    private static func projectPositions(
        for nodes: [WorkMapNode],
        projectNodeID: WorkMapNodeID
    ) -> [WorkMapNodeID: WorkMapPoint] {
        guard let focusedProject = nodes.first(where: { $0.id == projectNodeID }) else {
            return [:]
        }

        let focusedNodes = nodes.filter { $0.projectID == focusedProject.projectID }
        let nodesByID = Dictionary(uniqueKeysWithValues: focusedNodes.map { ($0.id, $0) })
        let taskRoots = focusedNodes
            .filter { $0.kind == .taskRun && taskRootID(for: $0.id, nodesByID: nodesByID) == $0.id }
            .sorted(by: stableOrder)
        let taskRootIDs = Set(taskRoots.map(\.id))
        let attempts = focusedNodes.filter { $0.kind == .agentAttempt }
        let gates = focusedNodes.filter { $0.kind == .gate }
        let outputs = focusedNodes.filter { $0.kind == .artifact || $0.kind == .humanInput }
        let fallbackNodes = focusedNodes.filter {
            ![.project, .agentAttempt, .gate, .artifact, .humanInput].contains($0.kind)
                && !taskRootIDs.contains($0.id)
        }
        let attemptChildren = Dictionary(grouping: attempts, by: \.parentID)
        var positionedAttemptIDs: Set<WorkMapNodeID> = []
        var attemptsByTask: [WorkMapNodeID: [WorkMapNode]] = [:]

        for task in taskRoots {
            attemptsByTask[task.id] = attemptSubtree(
                below: task.id,
                children: attemptChildren,
                visited: &positionedAttemptIDs
            )
        }
        let taskY = taskLanes(
            for: taskRoots,
            attemptsByTask: attemptsByTask,
            gates: gates,
            outputs: outputs,
            fallbackNodes: fallbackNodes,
            nodesByID: nodesByID
        )
        var positions: [WorkMapNodeID: WorkMapPoint] = [:]

        for node in focusedNodes.sorted(by: stableOrder) where node.kind == .project {
            positions[node.id] = WorkMapPoint(x: -700, y: 0)
        }
        for task in taskRoots {
            positions[task.id] = WorkMapPoint(x: -420, y: taskY[task.id] ?? 0)
        }
        for task in taskRoots {
            placeAttempts(
                attemptsByTask[task.id] ?? [],
                around: taskY[task.id] ?? 0,
                nodesByID: nodesByID,
                into: &positions
            )
        }
        placeAttempts(
            attempts.filter { !positionedAttemptIDs.contains($0.id) }.sorted(by: stableOrder),
            around: 0,
            nodesByID: nodesByID,
            into: &positions
        )

        place(
            nodes: gates,
            x: 280,
            nodesByID: nodesByID,
            taskY: taskY,
            into: &positions
        )
        place(
            nodes: outputs,
            x: 520,
            nodesByID: nodesByID,
            taskY: taskY,
            into: &positions
        )
        place(
            nodes: fallbackNodes,
            x: 720,
            nodesByID: nodesByID,
            taskY: taskY,
            into: &positions
        )

        return positions
    }

    private static func taskLanes(
        for taskRoots: [WorkMapNode],
        attemptsByTask: [WorkMapNodeID: [WorkMapNode]],
        gates: [WorkMapNode],
        outputs: [WorkMapNode],
        fallbackNodes: [WorkMapNode],
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> [WorkMapNodeID: Double] {
        var nextTop = 0.0
        var positions: [WorkMapNodeID: Double] = [:]

        for task in taskRoots {
            let groups = [
                (attemptsByTask[task.id]?.count ?? 0, attemptSpacing),
                (count(in: gates, for: task.id, nodesByID: nodesByID), columnSpacing),
                (count(in: outputs, for: task.id, nodesByID: nodesByID), columnSpacing),
                (count(in: fallbackNodes, for: task.id, nodesByID: nodesByID), columnSpacing)
            ]
            let halfHeight = groups.map { Double(max(0, $0.0 - 1)) * $0.1 / 2 }.max() ?? 0
            let center = nextTop + halfHeight
            positions[task.id] = center
            nextTop = center + halfHeight + taskLaneGap
        }

        return positions
    }

    private static func attemptSubtree(
        below parentID: WorkMapNodeID,
        children: [WorkMapNodeID?: [WorkMapNode]],
        visited: inout Set<WorkMapNodeID>
    ) -> [WorkMapNode] {
        var ordered: [WorkMapNode] = []

        for child in (children[parentID] ?? []).sorted(by: stableOrder) where visited.insert(child.id).inserted {
            ordered.append(child)
            ordered += attemptSubtree(below: child.id, children: children, visited: &visited)
        }

        return ordered
    }

    private static func placeAttempts(
        _ attempts: [WorkMapNode],
        around taskY: Double,
        nodesByID: [WorkMapNodeID: WorkMapNode],
        into positions: inout [WorkMapNodeID: WorkMapPoint]
    ) {
        for (index, attempt) in attempts.enumerated() {
            let depth = agentDepth(for: attempt.id, nodesByID: nodesByID)
            let x = min(Double(depth) * 56, 224)
            let y = taskY + centredY(index: index, count: attempts.count, spacing: attemptSpacing)
            positions[attempt.id] = WorkMapPoint(x: x, y: y)
        }
    }

    private static func place(
        nodes: [WorkMapNode],
        x: Double,
        nodesByID: [WorkMapNodeID: WorkMapNode],
        taskY: [WorkMapNodeID: Double],
        into positions: inout [WorkMapNodeID: WorkMapPoint]
    ) {
        for (rootID, group) in Dictionary(grouping: nodes, by: { taskRootID(for: $0.id, nodesByID: nodesByID) }) {
            let sortedGroup = group.sorted(by: stableOrder)
            for (index, node) in sortedGroup.enumerated() {
                let y = (rootID.flatMap { taskY[$0] } ?? 0) + centredY(index: index, count: sortedGroup.count, spacing: columnSpacing)
                positions[node.id] = WorkMapPoint(x: x, y: y)
            }
        }
    }

    private static func count(
        in nodes: [WorkMapNode],
        for taskID: WorkMapNodeID,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> Int {
        nodes.count { taskRootID(for: $0.id, nodesByID: nodesByID) == taskID }
    }

    private static func taskRootID(
        for nodeID: WorkMapNodeID,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> WorkMapNodeID? {
        var currentID: WorkMapNodeID? = nodeID
        var nearestTaskID: WorkMapNodeID?
        var visited: Set<WorkMapNodeID> = []

        while let current = currentID, let node = nodesByID[current], visited.insert(current).inserted {
            if node.kind == .taskRun { nearestTaskID = node.id }
            currentID = node.parentID
        }

        return nearestTaskID
    }

    private static func agentDepth(
        for nodeID: WorkMapNodeID,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> Int {
        var currentID = nodesByID[nodeID]?.parentID
        var depth = 0
        var visited: Set<WorkMapNodeID> = []

        while let current = currentID, let node = nodesByID[current], visited.insert(current).inserted {
            if node.kind == .agentAttempt { depth += 1 }
            currentID = node.parentID
        }

        return depth
    }

    private static func centredY(index: Int, count: Int, spacing: Double) -> Double {
        (Double(index) - Double(count - 1) / 2) * spacing
    }

    private static func stableOrder(_ lhs: WorkMapNode, _ rhs: WorkMapNode) -> Bool {
        lhs.id.rawValue < rhs.id.rawValue
    }
}
