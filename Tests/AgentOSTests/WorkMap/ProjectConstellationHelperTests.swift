import CoreGraphics
import SwiftUI
import Testing
@testable import AgentOS

@Suite("Project constellation helpers")
struct ProjectConstellationHelperTests {
    @Test("Connector canvas never intercepts background or card input")
    func connectorLayerIsInputTransparent() {
        #expect(WorkMapLayerInteraction.connectorAllowsHitTesting == false)
    }
    @Test("Unmodified Return selects and unmodified Space focuses")
    func keyboardSelectionIntents() {
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [], canFocus: true) == .select)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [], canFocus: true) == .focus)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [], canFocus: false) == nil)
    }

    @Test("Modified activation keys and unrelated keys propagate")
    func modifiedKeyboardIntents() {
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [.command], canFocus: true) == nil)
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [.shift], canFocus: true) == nil)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [.option], canFocus: true) == nil)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [.control], canFocus: true) == nil)
        #expect(ProjectCardKeyboardIntent.action(for: KeyEquivalent("x"), modifiers: [], canFocus: true) == nil)
    }

    @available(macOS, deprecated: 12.0, message: "Exercises SwiftUI's deprecated function modifier")
    @Test("Function-modified activation keys propagate")
    func functionModifiedKeyboardIntents() {
        let functionModifier = EventModifiers.function

        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: functionModifier) == nil)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: functionModifier) == nil)
        #expect(
            ProjectCardKeyboardIntent.action(
                for: .space,
                modifiers: [functionModifier, .numericPad]
            ) == nil
        )
    }

    @Test("Caps Lock and numeric-pad flags preserve activation intents")
    func benignKeyboardModifiers() {
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [.capsLock]) == .select)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [.capsLock]) == .focus)
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [.numericPad]) == .select)
        #expect(ProjectCardKeyboardIntent.action(for: .space, modifiers: [.numericPad]) == .focus)
    }

    @Test("Meaningful and benign modifiers together propagate")
    func combinedKeyboardModifiers() {
        #expect(ProjectCardKeyboardIntent.action(for: .return, modifiers: [.command, .capsLock]) == nil)
    }

    @Test("Cross-project handoff is announced directionally once")
    func accessibleRelationshipSummaries() {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: .default,
            now: snapshot.generatedAt
        )
        let edges = CrossProjectEdgeExtractor.edges(in: projection)

        #expect(
            ProjectRelationshipAccessibility.summaries(
                for: "project:agentos",
                edges: edges,
                projects: projection.nodes
            ) == ["Outgoing handoff to FileCopia DMS"]
        )
        #expect(
            ProjectRelationshipAccessibility.summaries(
                for: "project:filecopia-dms",
                edges: edges,
                projects: projection.nodes
            ) == ["Incoming handoff from AgentOS"]
        )
        #expect(
            ProjectRelationshipAccessibility.summaries(
                for: "project:campaign-copilot",
                edges: edges,
                projects: projection.nodes
            ).isEmpty
        )
    }

    @Test("Minimum zoom connector remains finite, forward, and outside card interiors")
    func connectorAtMinimumZoom() throws {
        let sourceCentre = CGPoint(x: 0, y: 0)
        let targetCentre = CGPoint(x: 600 * 0.55, y: 0)
        let segment = try #require(
            ConstellationConnectorGeometry.segment(
                sourceCentre: sourceCentre,
                targetCentre: targetCentre,
                sourceSize: ProjectCardGeometry.size,
                targetSize: ProjectCardGeometry.size
            )
        )

        #expect(segment.source.x.isFinite)
        #expect(segment.source.y.isFinite)
        #expect(segment.target.x.isFinite)
        #expect(segment.target.y.isFinite)
        #expect(segment.source.x < segment.target.x)
        #expect(segment.source.x >= sourceCentre.x + ProjectCardGeometry.size.width / 2)
        #expect(segment.target.x <= targetCentre.x - ProjectCardGeometry.size.width / 2)
    }

    @Test("Overlapping cards omit their connector")
    func overlappingCardsOmitConnector() {
        #expect(
            ConstellationConnectorGeometry.segment(
                sourceCentre: CGPoint(x: 0, y: 0),
                targetCentre: CGPoint(x: 200, y: 0),
                sourceSize: ProjectCardGeometry.size,
                targetSize: ProjectCardGeometry.size
            ) == nil
        )
    }
}
