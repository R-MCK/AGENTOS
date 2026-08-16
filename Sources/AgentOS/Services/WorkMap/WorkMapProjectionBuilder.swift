import Foundation

struct WorkMapProjection: Hashable, Sendable {
    let nodes: [WorkMapNode]
    let edges: [WorkMapEdge]
}

enum WorkMapProjectionBuilder {
    static func build(
        snapshot: WorkMapSnapshot,
        filter: WorkMapFilter = .default,
        budget: WorkMapRenderBudget = .default,
        now: Date
    ) -> WorkMapProjection {
        let nodesByID = Dictionary(uniqueKeysWithValues: snapshot.nodes.map { ($0.id, $0) })
        let selectedScopeIDs = scopedNodeIDs(
            for: [filter.taskID, filter.agentID, filter.runnerID, filter.gateID].compactMap { $0 },
            nodes: snapshot.nodes,
            edges: snapshot.edges
        )
        let directlyVisible = Set(snapshot.nodes.lazy.filter {
            matches($0, filter: filter, selectedScopeIDs: selectedScopeIDs, now: now)
        }.map(\.id))
        let visibleIDs = includingAncestors(of: directlyVisible, nodesByID: nodesByID)

        return applyingBudget(
            to: visibleIDs,
            nodesByID: nodesByID,
            edges: snapshot.edges,
            budget: budget
        )
    }

    private static func matches(
        _ node: WorkMapNode,
        filter: WorkMapFilter,
        selectedScopeIDs: Set<WorkMapNodeID>?,
        now: Date
    ) -> Bool {
        guard filter.projectID == nil || node.projectID == filter.projectID else { return false }
        guard filter.kinds.isEmpty || filter.kinds.contains(node.kind) else { return false }
        guard filter.statuses.isEmpty || filter.statuses.contains(node.status) else { return false }
        guard selectedScopeIDs == nil || selectedScopeIDs!.contains(node.id) else { return false }
        guard matchesTimeRange(node, range: filter.timeRange, now: now) else { return false }

        let query = filter.query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return true }

        return ([node.title, node.subtitle, node.id.rawValue] + Array(node.metadata.values))
            .contains { $0.range(of: query, options: .caseInsensitive) != nil }
    }

    private static func matchesTimeRange(_ node: WorkMapNode, range: WorkMapTimeRange, now: Date) -> Bool {
        if range == .live {
            return [.queued, .running, .waiting, .blocked, .unknown].contains(node.status)
        }

        guard let cutoff = range.cutoff(relativeTo: now) else { return true }
        return node.updatedAt >= cutoff
    }

    private static func scopedNodeIDs(
        for selectedIDs: [WorkMapNodeID],
        nodes: [WorkMapNode],
        edges: [WorkMapEdge]
    ) -> Set<WorkMapNodeID>? {
        guard !selectedIDs.isEmpty else { return nil }

        let children = Dictionary(grouping: nodes.compactMap { node in
            node.parentID.map { ($0, node.id) }
        }, by: \.0)
        let scopes = selectedIDs.map {
            expandedScope(from: $0, children: children, edges: edges)
        }
        return scopes.dropFirst().reduce(scopes[0]) { result, scope in
            result.intersection(scope)
        }
    }

    private static func expandedScope(
        from selectedID: WorkMapNodeID,
        children: [WorkMapNodeID: [(WorkMapNodeID, WorkMapNodeID)]],
        edges: [WorkMapEdge]
    ) -> Set<WorkMapNodeID> {
        var scopedIDs: Set<WorkMapNodeID> = [selectedID]
        var pending = [selectedID]
        while let sourceID = pending.popLast() {
            for child in children[sourceID, default: []].map(\.1)
                where scopedIDs.insert(child).inserted {
                pending.append(child)
            }
            for edge in edges where edge.sourceID == sourceID && scopedIDs.insert(edge.targetID).inserted {
                pending.append(edge.targetID)
            }
        }
        return scopedIDs
    }

    private static func includingAncestors(
        of directlyVisible: Set<WorkMapNodeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> Set<WorkMapNodeID> {
        var visibleIDs = directlyVisible
        var pending = Array(directlyVisible)

        while let nodeID = pending.popLast(), let parentID = nodesByID[nodeID]?.parentID {
            if visibleIDs.insert(parentID).inserted, nodesByID[parentID] != nil {
                pending.append(parentID)
            }
        }

        return visibleIDs
    }

    private static func applyingBudget(
        to visibleIDs: Set<WorkMapNodeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode],
        edges: [WorkMapEdge],
        budget: WorkMapRenderBudget
    ) -> WorkMapProjection {
        let maxNodes = max(0, budget.maxNodes)
        let maxEdges = max(0, budget.maxEdges)
        guard maxNodes > 0 else { return WorkMapProjection(nodes: [], edges: []) }

        let completedRoots = completedTaskRoots(in: visibleIDs, nodesByID: nodesByID)
        var hiddenIDs: Set<WorkMapNodeID> = []
        var hiddenRoots: [WorkMapNode] = []

        for root in completedRoots {
            guard !fitsBudget(
                visibleIDs: visibleIDs.subtracting(hiddenIDs),
                hiddenRoots: hiddenRoots,
                nodesByID: nodesByID,
                edges: edges,
                budget: budget
            ) else { break }

            let subgraphIDs = descendants(of: root.id, within: visibleIDs, nodesByID: nodesByID)
            guard hiddenIDs.isDisjoint(with: subgraphIDs) else { continue }

            hiddenIDs.formUnion(subgraphIDs)
            hiddenRoots.append(root)
        }

        let historyGroups = historyGroups(for: hiddenRoots, hiddenIDs: hiddenIDs, nodesByID: nodesByID)
        let allNodes = visibleIDs.subtracting(hiddenIDs).compactMap { nodesByID[$0] } + historyGroups
        let allNodeIDs = Set(allNodes.map(\.id))
        let allEdges = edges
            .filter { allNodeIDs.contains($0.sourceID) && allNodeIDs.contains($0.targetID) }
            .sorted { $0.id.rawValue < $1.id.rawValue }

        guard allNodes.count > maxNodes || allEdges.count > maxEdges else {
            return WorkMapProjection(
                nodes: allNodes.sorted { $0.id.rawValue < $1.id.rawValue },
                edges: allEdges
            )
        }

        return overflowingProjection(
            from: allNodes,
            edges: allEdges,
            maxNodes: maxNodes,
            maxEdges: maxEdges
        )
    }

    private static func overflowingProjection(
        from nodes: [WorkMapNode],
        edges: [WorkMapEdge],
        maxNodes: Int,
        maxEdges: Int
    ) -> WorkMapProjection {
        let nodesByID = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0) })
        let contentCapacity = maxNodes - 1
        var retainedIDs: Set<WorkMapNodeID> = []

        for candidate in nodes.sorted(by: overflowPriority) {
            let requiredIDs = ancestorChain(for: candidate.id, nodesByID: nodesByID)
            let newIDs = requiredIDs.subtracting(retainedIDs)
            guard retainedIDs.count + newIDs.count <= contentCapacity else { continue }
            retainedIDs.formUnion(newIDs)
        }

        let retainedNodes = retainedIDs.compactMap { nodesByID[$0] }
        let retainedEdges = edges
            .filter { retainedIDs.contains($0.sourceID) && retainedIDs.contains($0.targetID) }
            .prefix(maxEdges)
        let hiddenNodeIDs = Set(nodes.map(\.id)).subtracting(retainedIDs)
        let hiddenEdgeIDs = Set(edges.map(\.id)).subtracting(retainedEdges.map(\.id))
        let overflow = overflowGroup(
            scopeNodes: nodes,
            hiddenNodeIDs: hiddenNodeIDs,
            hiddenEdgeIDs: hiddenEdgeIDs,
            nodesByID: nodesByID,
            edgesByID: Dictionary(uniqueKeysWithValues: edges.map { ($0.id, $0) })
        )

        return WorkMapProjection(
            nodes: (retainedNodes + [overflow]).sorted { $0.id.rawValue < $1.id.rawValue },
            edges: Array(retainedEdges)
        )
    }

    private static func overflowPriority(_ lhs: WorkMapNode, _ rhs: WorkMapNode) -> Bool {
        let lhsRank = overflowPriorityRank(for: lhs)
        let rhsRank = overflowPriorityRank(for: rhs)
        guard lhsRank == rhsRank else { return lhsRank < rhsRank }

        if lhsRank == 0 { return lhs.id.rawValue < rhs.id.rawValue }
        if lhs.updatedAt != rhs.updatedAt { return lhs.updatedAt > rhs.updatedAt }
        return lhs.id.rawValue < rhs.id.rawValue
    }

    private static func overflowPriorityRank(for node: WorkMapNode) -> Int {
        if node.kind == .project { return 0 }

        switch node.status {
        case .blocked: return 1
        case .waiting: return 2
        case .failed: return 3
        case .restricted: return 4
        default: return 5
        }
    }

    private static func ancestorChain(
        for nodeID: WorkMapNodeID,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> Set<WorkMapNodeID> {
        var requiredIDs: Set<WorkMapNodeID> = []
        var currentID: WorkMapNodeID? = nodeID

        while let current = currentID, let node = nodesByID[current], requiredIDs.insert(current).inserted {
            currentID = node.parentID
        }

        return requiredIDs
    }

    private static func overflowGroup(
        scopeNodes: [WorkMapNode],
        hiddenNodeIDs: Set<WorkMapNodeID>,
        hiddenEdgeIDs: Set<WorkMapEdgeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode],
        edgesByID: [WorkMapEdgeID: WorkMapEdge]
    ) -> WorkMapNode {
        let hiddenStableIDs = hiddenNodeIDs.map(\.rawValue) + hiddenEdgeIDs.map(\.rawValue)
        let firstHiddenID = hiddenStableIDs.sorted().first!
        let projectIDs = Set(scopeNodes.map(\.projectID)).sorted { $0.uuidString < $1.uuidString }
        let scope = projectIDs.count == 1 ? projectIDs[0].uuidString : "all"
        let projectID = projectIDs[0]
        let hiddenDates = hiddenNodeIDs.compactMap { nodesByID[$0]?.updatedAt } + hiddenEdgeIDs.compactMap { edgesByID[$0]?.updatedAt }

        return WorkMapNode(
            id: WorkMapNodeID("overflow:\(scope):\(firstHiddenID):\(hiddenNodeIDs.count):\(hiddenEdgeIDs.count)"),
            kind: .overflowGroup,
            projectID: projectID,
            parentID: nil,
            title: "Additional active work",
            subtitle: "Focus or filter to inspect active overflow",
            status: .unknown,
            updatedAt: hiddenDates.max() ?? .distantPast,
            metadata: [
                "hiddenNodeCount": String(hiddenNodeIDs.count),
                "hiddenEdgeCount": String(hiddenEdgeIDs.count),
                "guidance": "Focus or filter to inspect active overflow"
            ]
        )
    }

    private static func fitsBudget(
        visibleIDs: Set<WorkMapNodeID>,
        hiddenRoots: [WorkMapNode],
        nodesByID: [WorkMapNodeID: WorkMapNode],
        edges: [WorkMapEdge],
        budget: WorkMapRenderBudget
    ) -> Bool {
        let groupCount = Set(hiddenRoots.map(\.projectID)).count
        let nodeCount = visibleIDs.count + groupCount
        let edgeCount = edges.lazy.filter { visibleIDs.contains($0.sourceID) && visibleIDs.contains($0.targetID) }.count
        return nodeCount <= max(0, budget.maxNodes) && edgeCount <= max(0, budget.maxEdges)
    }

    private static func completedTaskRoots(
        in visibleIDs: Set<WorkMapNodeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> [WorkMapNode] {
        visibleIDs.compactMap { nodesByID[$0] }
            .filter { $0.kind == .taskRun && $0.status == .completed }
            .filter { node in
                var parentID = node.parentID
                while let currentParentID = parentID, let parent = nodesByID[currentParentID] {
                    if parent.kind == .taskRun { return false }
                    parentID = parent.parentID
                }
                return true
            }
            .sorted {
                ($0.updatedAt, $0.id.rawValue) < ($1.updatedAt, $1.id.rawValue)
            }
    }

    private static func descendants(
        of rootID: WorkMapNodeID,
        within visibleIDs: Set<WorkMapNodeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> Set<WorkMapNodeID> {
        var descendants: Set<WorkMapNodeID> = [rootID]
        var pending = [rootID]

        while let parentID = pending.popLast() {
            for node in nodesByID.values where node.parentID == parentID && visibleIDs.contains(node.id) {
                if descendants.insert(node.id).inserted {
                    pending.append(node.id)
                }
            }
        }

        return descendants
    }

    private static func historyGroups(
        for hiddenRoots: [WorkMapNode],
        hiddenIDs: Set<WorkMapNodeID>,
        nodesByID: [WorkMapNodeID: WorkMapNode]
    ) -> [WorkMapNode] {
        Dictionary(grouping: hiddenRoots, by: \.projectID)
            .values
            .compactMap { roots in
                guard let firstRoot = roots.sorted(by: { ($0.updatedAt, $0.id.rawValue) < ($1.updatedAt, $1.id.rawValue) }).first else {
                    return nil
                }
                let projectHiddenIDs = hiddenIDs.filter { nodesByID[$0]?.projectID == firstRoot.projectID }
                let latestUpdate = projectHiddenIDs.compactMap { nodesByID[$0]?.updatedAt }.max() ?? firstRoot.updatedAt
                let parentIDs = Set(roots.map(\.parentID))
                let parentID = parentIDs.count == 1 ? parentIDs.first! : nil
                let count = projectHiddenIDs.count

                return WorkMapNode(
                    id: WorkMapNodeID("history:\(firstRoot.projectID.uuidString):\(firstRoot.id.rawValue):\(count)"),
                    kind: .historyGroup,
                    projectID: firstRoot.projectID,
                    parentID: parentID,
                    title: "Earlier history",
                    subtitle: "\(count) completed nodes hidden by budget",
                    status: .completed,
                    updatedAt: latestUpdate,
                    metadata: ["hiddenNodeCount": String(count)]
                )
            }
    }
}
