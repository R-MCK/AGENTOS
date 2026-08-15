import Foundation

struct WorkMapSnapshot: Hashable, Codable, Sendable {
    var sequence: Int64
    var generatedAt: Date
    var nodes: [WorkMapNode]
    var edges: [WorkMapEdge]

    mutating func sortGraph() {
        nodes.sort { $0.id.rawValue < $1.id.rawValue }
        edges.sort { $0.id.rawValue < $1.id.rawValue }
    }
}
