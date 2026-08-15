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
        let runnerScopedIDs = scopedNodeIDs(for: filter.runnerID, edges: snapshot.edges)
        let directlyVisible = Set(snapshot.nodes.lazy.filter {
            matches($0, filter: filter, runnerScopedIDs: runnerScopedIDs, now: now)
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
        runnerScopedIDs: Set<WorkMapNodeID>?,
        now: Date
    ) -> Bool {
        guard filter.projectID == nil || node.projectID == filter.projectID else { return false }
        guard filter.kinds.isEmpty || filter.kinds.contains(node.kind) else { return false }
        guard filter.statuses.isEmpty || filter.statuses.contains(node.status) else { return false }
        guard runnerScopedIDs == nil || runnerScopedIDs!.contains(node.id) else { return false }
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

    private static func scopedNodeIDs(for runnerID: WorkMapNodeID?, edges: [WorkMapEdge]) -> Set<WorkMapNodeID>? {
        guard let runnerID else { return nil }

        var scopedIDs: Set<WorkMapNodeID> = [runnerID]
        var pending = [runnerID]

        while let sourceID = pending.popLast() {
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
        let retainedNodes = visibleIDs.subtracting(hiddenIDs).compactMap { nodesByID[$0] }
        let allNodes = retainedNodes + historyGroups
        let visibleNodeIDs = Set(allNodes.map(\.id))
        let retainedEdges = edges.filter { visibleNodeIDs.contains($0.sourceID) && visibleNodeIDs.contains($0.targetID) }

        return WorkMapProjection(
            nodes: allNodes.sorted { $0.id.rawValue < $1.id.rawValue },
            edges: retainedEdges.sorted { $0.id.rawValue < $1.id.rawValue }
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
