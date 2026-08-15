import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map visual semantics")
struct WorkMapVisualStyleTests {
    @Test("Every status has non-colour semantics")
    func statusSemantics() {
        #expect(WorkMapVisualStyle.nodeRole(for: .running) == .active)
        #expect(WorkMapVisualStyle.nodeRole(for: .completed) == .faded)
        #expect(WorkMapVisualStyle.nodeRole(for: .restricted) == .restricted)

        for status in WorkMapNodeStatus.allCases {
            #expect(!WorkMapVisualStyle.statusLabel(for: status).isEmpty)
            #expect(!WorkMapVisualStyle.statusIcon(for: status).isEmpty)
        }
    }

    @Test("Every relationship has a label, icon, and line pattern")
    func relationshipSemantics() {
        #expect(WorkMapVisualStyle.edgePattern(for: .contains) == .solid)
        #expect(WorkMapVisualStyle.edgePattern(for: .blocks) == .dashed)
        #expect(WorkMapVisualStyle.edgeRole(for: .blocks) == .blocked)

        let relationships: [WorkMapRelationship] = [
            .contains, .executes, .delegatesTo, .evaluates,
            .produces, .blocks, .waitsOn, .handsOffTo
        ]
        for relationship in relationships {
            #expect(!WorkMapVisualStyle.relationshipLabel(for: relationship).isEmpty)
            #expect(!WorkMapVisualStyle.relationshipIcon(for: relationship).isEmpty)
        }
    }

    @Test("Completed relationships fade without changing their type")
    func completedEdgeSemantics() {
        #expect(
            WorkMapVisualStyle.edgePattern(
                for: .produces,
                sourceStatus: .completed,
                targetStatus: .completed
            ) == .faded
        )
        #expect(
            WorkMapVisualStyle.edgePattern(
                for: .blocks,
                sourceStatus: .completed,
                targetStatus: .completed
            ) == .dashed
        )
    }
}
