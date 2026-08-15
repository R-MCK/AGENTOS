import Foundation

struct WorkMapSnapshotReducer: Sendable {
    private(set) var snapshot: WorkMapSnapshot

    init(snapshot: WorkMapSnapshot) {
        self.snapshot = snapshot
    }

    mutating func apply(_ event: WorkMapEvent) -> WorkMapApplyOutcome {
        guard event.sequence > snapshot.sequence else {
            return .duplicate
        }

        guard event.sequence == snapshot.sequence + 1 else {
            return .gap(expected: snapshot.sequence + 1, received: event.sequence)
        }

        switch event.mutation {
        case .upsertNode(let node):
            snapshot.nodes.removeAll { $0.id == node.id }
            snapshot.nodes.append(node)
        case .removeNode(let nodeID):
            snapshot.nodes.removeAll { $0.id == nodeID }
            snapshot.edges.removeAll { $0.sourceID == nodeID || $0.targetID == nodeID }
        case .upsertEdge(let edge):
            snapshot.edges.removeAll { $0.id == edge.id }
            snapshot.edges.append(edge)
        case .removeEdge(let edgeID):
            snapshot.edges.removeAll { $0.id == edgeID }
        }

        snapshot.sequence = event.sequence
        snapshot.sortGraph()
        return .applied
    }
}
