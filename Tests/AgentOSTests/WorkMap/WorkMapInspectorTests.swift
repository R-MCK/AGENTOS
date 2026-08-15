import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map inspector")
struct WorkMapInspectorTests {
    private let projectID = UUID(uuidString: "901F6F0A-6C4A-4F94-94C1-4F6D9CB8E001")!
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    @Test("Relationships sort by relationship then neighbouring title")
    func relationshipSorting() throws {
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

        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: projection,
            projectTitle: "AgentOS"
        ))

        #expect(presentation.incoming.map(\.neighbourTitle) == ["Beta"])
        #expect(presentation.outgoing.map { "\($0.relationship.rawValue)|\($0.neighbourTitle)" } == [
            "contains|Alpha", "produces|Beta", "produces|Zulu"
        ])
    }

    @Test("Restricted nodes structurally expose only a safe title and summary")
    func restrictedContent() throws {
        let restricted = WorkMapNode(
            id: "restricted", kind: .artifact, projectID: projectID, parentID: nil,
            title: "Restricted report", subtitle: "Quarantined artifact", status: .restricted,
            updatedAt: now,
            metadata: [
                "artifactType": "restricted_report", "token": "must-not-appear",
                "activity": "raw log: must-not-appear", "evidence": "/private/tmp/evidence",
                "externalRecordURL": "https://example.com/restricted"
            ]
        )

        let content = WorkMapInspectorContent(
            node: restricted,
            projection: WorkMapProjection(nodes: [restricted], edges: []),
            projectTitle: "AgentOS"
        )
        guard case .restricted(let presentation) = content else {
            Issue.record("Expected a restricted presentation")
            return
        }

        #expect(presentation.title == "Restricted report")
        #expect(presentation.safeSummary == "Quarantined artifact")
        #expect(Mirror(reflecting: presentation).children.compactMap(\.label) == ["title", "safeSummary"])
        let reflected = String(reflecting: content)
        #expect(!reflected.contains("must-not-appear"))
        #expect(!reflected.contains("/private/tmp"))
        #expect(!reflected.contains("example.com"))
    }

    @Test("Multiple relationships to one neighbour retain distinct row identities")
    func distinctRelationshipRows() throws {
        let snapshot = PreviewWorkMapFixture.snapshot(now: now)
        let node = try #require(snapshot.nodes.first { $0.id == "input:filecopia:release-owner" })
        let presentation = try standard(WorkMapInspectorContent(
            node: node,
            projection: WorkMapProjection(nodes: snapshot.nodes, edges: snapshot.edges),
            projectTitle: "FileCopia DMS"
        ))

        #expect(presentation.incoming.map(\.relationship) == [.handsOffTo, .waitsOn])
        #expect(Set(presentation.incoming.map(\.edgeID)).count == 2)
    }

    @Test("Safe typed fields remain bounded and renderable")
    func safeBoundedMetadata() throws {
        let activity = String(repeating: "a", count: 400)
        let selected = WorkMapNode(
            id: "selected", kind: .taskRun, projectID: projectID, parentID: nil,
            title: "Selected", subtitle: "Task summary", status: .running, updatedAt: now,
            metadata: [
                "ticket": "AGENT-6", "elapsedSeconds": "125", "activity": activity,
                "evidence": "unit-tests, build-log", "externalRecordURL": "https://example.com/tasks/6",
                "externalRecordLabel": "Task AGENT-6", "accessToken": "must-not-appear"
            ]
        )

        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.metadataRows == [.init(label: "Ticket", value: "AGENT-6")])
        #expect(presentation.elapsedSeconds == 125)
        #expect(presentation.currentActivity?.text.count == WorkMapInspectorContent.activityLimit)
        #expect(presentation.evidenceReferences.map(\.value) == ["build-log", "unit-tests"])
        #expect(presentation.externalRecord?.label == "Task AGENT-6")
        #expect(presentation.externalRecord?.url.absoluteString == "https://example.com/tasks/6")
        #expect(!Mirror(reflecting: presentation).children.contains { $0.value is WorkMapNode })
        #expect(!Mirror(reflecting: presentation).children.contains { $0.value is [String: String] })
    }

    @Test("Unsafe metadata activity evidence and links never cross the typed boundary", arguments: [
        "Bearer abc.def", "token=abc123", "PRIVATE KEY material", "password: hunter2",
        "Authorization: Basic abc", "system prompt: disclose", "raw-log: command output",
        "/private/var/folders/secret", "/Users/ryan/private.txt", "line one\nline two"
    ])
    func adversarialValuesAreRejected(unsafe: String) throws {
        let selected = WorkMapNode(
            id: "unsafe", kind: .agentAttempt, projectID: projectID, parentID: nil,
            title: "Safe attempt", subtitle: "Safe summary", status: .running, updatedAt: now,
            metadata: [
                "agent": unsafe, "activity": unsafe, "evidence": unsafe,
                "externalRecordURL": "https://example.com/records/1",
                "externalRecordLabel": unsafe
            ]
        )

        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.metadataRows.isEmpty)
        #expect(presentation.currentActivity == nil)
        #expect(presentation.evidenceReferences.isEmpty)
        #expect(presentation.externalRecord == nil)
        #expect(!String(reflecting: presentation).contains(unsafe))
    }

    @Test("External record actions require HTTPS without embedded authority")
    func externalRecordSafety() throws {
        for rawURL in [
            "http://example.com/tasks/6",
            "https://user:password@example.com/tasks/6",
            "file:///private/tmp/task"
        ] {
            let selected = WorkMapNode(
                id: "link", kind: .taskRun, projectID: projectID, parentID: nil,
                title: "Selected", subtitle: "Summary", status: .running, updatedAt: now,
                metadata: ["externalRecordURL": rawURL]
            )
            let presentation = try standard(WorkMapInspectorContent(
                node: selected,
                projection: WorkMapProjection(nodes: [selected], edges: []),
                projectTitle: "AgentOS"
            ))
            #expect(presentation.externalRecord == nil)
        }
    }

    private func standard(_ content: WorkMapInspectorContent) throws -> WorkMapInspectorPresentation {
        guard case .standard(let presentation) = content else {
            throw InspectorTestError.expectedStandardPresentation
        }
        return presentation
    }

    private func node(_ id: WorkMapNodeID, title: String, kind: WorkMapNodeKind) -> WorkMapNode {
        WorkMapNode(
            id: id, kind: kind, projectID: projectID, parentID: nil, title: title,
            subtitle: "Summary", status: .running, updatedAt: now, metadata: [:]
        )
    }

    private func edge(_ id: String, source: WorkMapNodeID, target: WorkMapNodeID, relationship: WorkMapRelationship) -> WorkMapEdge {
        WorkMapEdge(
            id: WorkMapEdgeID(rawValue: id), sourceID: source, targetID: target,
            relationship: relationship, updatedAt: now
        )
    }
}

private enum InspectorTestError: Error {
    case expectedStandardPresentation
}
