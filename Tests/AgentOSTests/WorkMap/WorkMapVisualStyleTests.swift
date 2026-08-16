import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map visual semantics")
struct WorkMapVisualStyleTests {
    @Test("Accessibility surface variants use explicit solid bordered roles")
    func accessibilitySurfaces() {
        #expect(WorkMapVisualStyle.surfaceRole(reduceTransparency: false, increasedContrast: false) == .material)
        #expect(WorkMapVisualStyle.surfaceRole(reduceTransparency: true, increasedContrast: false) == .solidBordered)
        #expect(WorkMapVisualStyle.surfaceRole(reduceTransparency: false, increasedContrast: true) == .solidBordered)
    }
    @Test("Every status has non-colour semantics")
    func statusSemantics() {
        #expect(WorkMapVisualStyle.nodeRole(for: .running) == .active)
        #expect(WorkMapVisualStyle.nodeRole(for: .completed) == .success)
        #expect(WorkMapVisualStyle.nodeEmphasis(for: .completed) == .faded)
        #expect(WorkMapVisualStyle.nodeEmphasis(for: .running) == .standard)
        #expect(WorkMapVisualStyle.nodeEmphasis(for: .completed).opacity < 1)
        #expect(WorkMapVisualStyle.nodeRole(for: .restricted) == .restricted)

        for status in WorkMapNodeStatus.allCases {
            #expect(!WorkMapVisualStyle.statusLabel(for: status).isEmpty)
            #expect(!WorkMapVisualStyle.statusIcon(for: status).isEmpty)
        }
    }

    @Test("Semantic edge roles have a non-colour pattern or textual cue")
    func relationshipSemantics() {
        let expected: [(WorkMapRelationship, WorkMapEdgeRole, WorkMapEdgePattern)] = [
            (.contains, .active, .solid), (.executes, .active, .solid), (.delegatesTo, .active, .solid),
            (.evaluates, .policy, .dotDash), (.produces, .policy, .dotDash),
            (.blocks, .blocked, .dashed), (.waitsOn, .waiting, .dashed), (.handsOffTo, .waiting, .dashed)
        ]

        for (relationship, role, pattern) in expected {
            let cue = WorkMapVisualStyle.edgeCue(for: relationship)
            #expect(cue.role == role)
            #expect(cue.pattern == pattern)
            #expect(!cue.label.isEmpty)
            #expect(!cue.icon.isEmpty)
            switch role {
            case .active: #expect(cue.pattern == .solid)
            case .policy: #expect(cue.pattern == .dotDash)
            case .waiting, .blocked: #expect(cue.pattern == .dashed)
            }
        }
    }

    @Test("Policy and evidence edges use a distinct dot-dash cue")
    func policyEvidenceCue() {
        #expect(WorkMapVisualStyle.edgePattern(for: .evaluates) == .dotDash)
        #expect(WorkMapVisualStyle.edgePattern(for: .produces) == .dotDash)
        #expect(WorkMapVisualStyle.edgePattern(for: .contains) == .solid)
        #expect(WorkMapVisualStyle.edgePattern(for: .blocks) == .dashed)
    }

    @Test("Completed edges fade without changing relationship pattern")
    func completedEdgeSemantics() {
        #expect(WorkMapVisualStyle.edgeEmphasis(sourceStatus: .completed, targetStatus: .completed) == .faded)
        #expect(WorkMapVisualStyle.edgeEmphasis(sourceStatus: .completed, targetStatus: .running) == .standard)
        #expect(WorkMapVisualStyle.edgePattern(for: .produces) == .dotDash)
        #expect(WorkMapVisualStyle.edgePattern(for: .blocks) == .dashed)
    }
}
