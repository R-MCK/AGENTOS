import Foundation

struct WorkMapSnapshot: Hashable, Codable, Sendable {
    var sequence: Int64
    var generatedAt: Date
    var nodes: [WorkMapNode]
    var edges: [WorkMapEdge]
}
