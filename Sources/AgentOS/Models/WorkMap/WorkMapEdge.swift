import Foundation

struct WorkMapEdgeID: RawRepresentable, Hashable, Codable, Sendable {
    let rawValue: String

    init(rawValue: String) { self.rawValue = rawValue }
}

enum WorkMapRelationship: String, Codable, Sendable {
    case contains, executes, delegatesTo, evaluates, produces, blocks, waitsOn, handsOffTo
}

struct WorkMapEdge: Identifiable, Hashable, Codable, Sendable {
    let id: WorkMapEdgeID
    let sourceID: WorkMapNodeID
    let targetID: WorkMapNodeID
    let relationship: WorkMapRelationship
    let updatedAt: Date
}
