import CoreGraphics
import SwiftUI
import Testing
@testable import AgentOS

@Suite("Project constellation helpers")
struct ProjectConstellationHelperTests {
    @Test("Return and Space are immediate card selection intents")
    func keyboardSelectionIntents() {
        #expect(ProjectCardKeyboardIntent.action(for: .return) == .select)
        #expect(ProjectCardKeyboardIntent.action(for: .space) == .select)
        #expect(ProjectCardKeyboardIntent.action(for: KeyEquivalent("x")) == nil)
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
