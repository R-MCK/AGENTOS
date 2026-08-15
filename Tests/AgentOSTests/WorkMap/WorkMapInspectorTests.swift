import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map inspector")
struct WorkMapInspectorTests {
    private let projectID = UUID(uuidString: "901F6F0A-6C4A-4F94-94C1-4F6D9CB8E001")!
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    @Test("Relationships sort by relationship then neighbouring title")
    func relationshipSorting() {
        let selected = node("selected", title: "Selected", kind: .taskRun)
        let alpha = node("alpha", title: "Alpha", kind: .agentAttempt)
        let beta = node("beta", title: "Beta", kind: .gate)
        let zulu = node("zulu", title: "Zulu", kind: .artifact)
        let projection = WorkMapProjection(
            nodes: [selected, zulu, beta, alpha],
            edges: [
                edge("3", source: selected.id, target: zulu.id, relationship: .produces),
                edge("1", source: beta.id, target: selected.id, relationship: .blocks),
                edge("2", source: selected.id, target: alpha.id, relationship: .contains),
                edge("4", source: selected.id, target: beta.id, relationship: .produces)
            ]
        )

        let content = WorkMapInspectorContent(node: selected, projection: projection, projectTitle: "AgentOS")

        #expect(content.incoming.map(\.neighbourTitle) == ["Beta"])
        #expect(content.outgoing.map { "\($0.relationship.rawValue)|\($0.neighbourTitle)" } == [
            "contains|Alpha",
            "produces|Beta",
            "produces|Zulu"
        ])
    }

    @Test("Restricted nodes expose only their safe summary")
    func restrictedContent() {
        let restricted = WorkMapNode(
            id: "restricted",
            kind: .artifact,
            projectID: projectID,
            parentID: nil,
            title: "Restricted report",
            subtitle: "Quarantined artifact",
            status: .restricted,
            updatedAt: now,
            metadata: [
                "artifactType": "restricted_report",
                "token": "must-not-appear",
                "activity": "must-not-appear"
            ]
        )

        let content = WorkMapInspectorContent(
            node: restricted,
            projection: WorkMapProjection(nodes: [restricted], edges: []),
            projectTitle: "AgentOS"
        )

        #expect(content.isRestricted)
        #expect(content.safeSummary == "Quarantined artifact")
        #expect(content.metadataRows.isEmpty)
        #expect(content.currentActivity == nil)
        #expect(content.evidenceReferences.isEmpty)
        #expect(content.externalRecord == nil)
    }

    @Test("Multiple relationships to one neighbour retain distinct row identities")
    func distinctRelationshipRows() throws {
        let snapshot = PreviewWorkMapFixture.snapshot(now: now)
        let node = try #require(snapshot.nodes.first { $0.id == "input:filecopia:release-owner" })
        let content = WorkMapInspectorContent(
            node: node,
            projection: WorkMapProjection(nodes: snapshot.nodes, edges: snapshot.edges),
            projectTitle: "FileCopia DMS"
        )

        #expect(content.incoming.map(\.relationship) == [.handsOffTo, .waitsOn])
        #expect(Set(content.incoming.map(\.edgeID)).count == 2)
    }

    @Test("Inspector bounds activity and admits only explicit safe metadata")
    func safeBoundedMetadata() {
        let activity = String(repeating: "a", count: 400)
        let selected = WorkMapNode(
            id: "selected",
            kind: .taskRun,
            projectID: projectID,
            parentID: nil,
            title: "Selected",
            subtitle: "Task summary",
            status: .running,
            updatedAt: now,
            metadata: [
                "ticket": "AGENT-6",
                "elapsedSeconds": "125",
                "activity": activity,
                "evidence": "unit-tests, build-log",
                "externalRecordURL": "https://example.com/tasks/6",
                "externalRecordLabel": "Task AGENT-6",
                "accessToken": "must-not-appear"
            ]
        )

        let content = WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        )

        #expect(content.metadataRows == [.init(label: "Ticket", value: "AGENT-6")])
        #expect(content.elapsedSeconds == 125)
        #expect(content.currentActivity?.count == WorkMapInspectorContent.activityLimit)
        #expect(content.evidenceReferences == ["build-log", "unit-tests"])
        #expect(content.externalRecord?.label == "Task AGENT-6")
        #expect(content.externalRecord?.url.absoluteString == "https://example.com/tasks/6")
    }

    private func node(
        _ id: WorkMapNodeID,
        title: String,
        kind: WorkMapNodeKind
    ) -> WorkMapNode {
        WorkMapNode(
            id: id,
            kind: kind,
            projectID: projectID,
            parentID: nil,
            title: title,
            subtitle: "Summary",
            status: .running,
            updatedAt: now,
            metadata: [:]
        )
    }

    private func edge(
        _ id: String,
        source: WorkMapNodeID,
        target: WorkMapNodeID,
        relationship: WorkMapRelationship
    ) -> WorkMapEdge {
        WorkMapEdge(
            id: WorkMapEdgeID(rawValue: id),
            sourceID: source,
            targetID: target,
            relationship: relationship,
            updatedAt: now
        )
    }
}
