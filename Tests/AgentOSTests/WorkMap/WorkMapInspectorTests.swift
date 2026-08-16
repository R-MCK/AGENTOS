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

    @Test("Known typed fields remain bounded and renderable")
    func safeTypedMetadata() throws {
        let selected = WorkMapNode(
            id: "selected", kind: .taskRun, projectID: projectID, parentID: nil,
            title: "Selected", subtitle: "Task summary", status: .running, updatedAt: now,
            metadata: [
                "repository": "repo:filecopia-com/dms", "task": "task:work-map",
                "ticket": "ticket:FIL-468", "issue": "issue:277",
                "runner": "runner:mac-mini", "retry": "2",
                "gateType": "policy", "artifactType": "pull_request", "model": "gpt-5-codex",
                "agent": "builder", "authority": "release_owner", "elapsedSeconds": "125",
                "activity": "validating", "evidence": "pr:42,commit:abcdef1,report:policy-check",
                "externalRecordKind": "github_pull_request",
                "externalRecordURL": "https://github.com/openai/agentos/pull/42",
                "unknown": "must-not-appear"
            ]
        )

        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.metadataRows == [
            .init(label: "Agent", value: "Builder"),
            .init(label: "Artifact type", value: "Pull request"),
            .init(label: "Attempt", value: "2"),
            .init(label: "Authority", value: "Release owner"),
            .init(label: "Gate type", value: "Policy"),
            .init(label: "Issue", value: "277"),
            .init(label: "Model", value: "GPT-5 Codex"),
            .init(label: "Repository", value: "filecopia-com/dms"),
            .init(label: "Runner", value: "Mac mini"),
            .init(label: "Task", value: "Work Map"),
            .init(label: "Ticket", value: "FIL-468")
        ])
        #expect(presentation.elapsedSeconds == 125)
        #expect(presentation.currentActivity?.text == "Validating")
        #expect(presentation.evidenceReferences.map(\.value) == [
            "Commit abcdef1", "PR #42", "Report Policy check"
        ])
        #expect(presentation.externalRecord?.label == "GitHub pull request #42")
        #expect(presentation.externalRecord?.url.absoluteString == "https://github.com/openai/agentos/pull/42")
        #expect(!Mirror(reflecting: presentation).children.contains { $0.value is WorkMapNode })
        #expect(!Mirror(reflecting: presentation).children.contains { $0.value is [String: String] })
    }

    @Test("Legitimate domain titles and summaries are not keyword filtered", arguments: [
        ("Token refresh", "Rotating a safe integration reference"),
        ("Prompt design", "Evaluation workflow"),
        ("Secret management", "Documented security controls")
    ])
    func legitimateDomainTextSurvives(title: String, subtitle: String) throws {
        let selected = WorkMapNode(
            id: "legitimate", kind: .taskRun, projectID: projectID, parentID: nil,
            title: title, subtitle: subtitle, status: .running, updatedAt: now, metadata: [:]
        )
        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.title == title)
        #expect(presentation.safeSummary == subtitle)
    }

    @Test("Unstructured metadata never crosses the typed boundary", arguments: [
        "apikey=abc123", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature",
        "session-key=abc123", "sk-live-abc123", "/private/var/folders/value",
        "../relative/path", "raw log line\nsecond line", "unknown_code"
    ])
    func adversarialMetadataIsRejected(unsafe: String) throws {
        let selected = WorkMapNode(
            id: "unsafe", kind: .agentAttempt, projectID: projectID, parentID: nil,
            title: "Safe attempt", subtitle: "Safe summary", status: .running, updatedAt: now,
            metadata: [
                "repository": unsafe, "task": unsafe, "ticket": unsafe, "issue": unsafe,
                "runner": unsafe, "agent": unsafe, "retry": unsafe, "gateType": unsafe,
                "artifactType": unsafe, "model": unsafe, "authority": unsafe,
                "elapsedSeconds": unsafe, "activity": unsafe, "evidence": unsafe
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
        #expect(!String(reflecting: presentation).contains(unsafe))
    }

    @Test("Tagged credential-shaped and unknown codes are rejected", arguments: [
        ("repository", "repo:sk-live-abc123"),
        ("repository", "repo:apikey/session-key"),
        ("task", "task:sk-live-abc123"),
        ("task", "task:unknown-code"),
        ("ticket", "ticket:sk-live-abc123"),
        ("ticket", "ticket:eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature"),
        ("issue", "issue:apikey"),
        ("runner", "runner:session-key"),
        ("agent", "sk-live-abc123"),
        ("authority", "unknown_authority"),
        ("model", "unknown_model"),
        ("gateType", "unknown_gate"),
        ("artifactType", "unknown_artifact"),
        ("activity", "unknown_activity")
    ])
    func taggedCredentialCodesAreRejected(field: String, unsafe: String) throws {
        let selected = WorkMapNode(
            id: "tagged-unsafe", kind: .taskRun, projectID: projectID, parentID: nil,
            title: "Safe task", subtitle: "Safe summary", status: .running, updatedAt: now,
            metadata: [field: unsafe]
        )
        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.metadataRows.isEmpty)
        #expect(presentation.currentActivity == nil)
        #expect(!String(reflecting: presentation).contains(unsafe))
    }

    @Test("Report references use a closed registry")
    func reportReferenceRegistry() throws {
        for unsafe in [
            "report:sk-live-abc123", "report:apikey", "report:unknown-report",
            "report:eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature"
        ] {
            let selected = WorkMapNode(
                id: "unsafe-report", kind: .artifact, projectID: projectID, parentID: nil,
                title: "Report", subtitle: "Safe summary", status: .completed, updatedAt: now,
                metadata: ["evidence": unsafe]
            )
            let presentation = try standard(WorkMapInspectorContent(
                node: selected,
                projection: WorkMapProjection(nodes: [selected], edges: []),
                projectTitle: "AgentOS"
            ))
            #expect(presentation.evidenceReferences.isEmpty)
            #expect(!String(reflecting: presentation).contains(unsafe))
        }
    }

    @Test("Preview fixture closed codes render fixed labels")
    func previewFixtureRegistryCoverage() throws {
        let snapshot = PreviewWorkMapFixture.snapshot(now: now)
        let projection = WorkMapProjection(nodes: snapshot.nodes, edges: snapshot.edges)
        let expectedRows: [WorkMapNodeID: WorkMapMetadataRow] = [
            "project:agentos": .init(label: "Repository", value: "ryanmckay/AgentOS"),
            "project:filecopia-dms": .init(label: "Repository", value: "filecopia-com/dms"),
            "project:campaign-copilot": .init(label: "Repository", value: "ryanmckay/Campaign-copilot"),
            "task:agentos:work-map": .init(label: "Task", value: "Work Map"),
            "task:filecopia:upload-admission": .init(label: "Ticket", value: "FIL-468"),
            "task:campaign:dispatch-hardening": .init(label: "Issue", value: "277"),
            "attempt:filecopia:builder": .init(label: "Agent", value: "Builder"),
            "attempt:filecopia:review": .init(label: "Agent", value: "Reviewer"),
            "gate:filecopia:test": .init(label: "Gate type", value: "Test"),
            "gate:filecopia:policy": .init(label: "Gate type", value: "Policy"),
            "artifact:filecopia:pull-request": .init(label: "Artifact type", value: "Pull request"),
            "runner:mac-mini": .init(label: "Runner", value: "Mac mini"),
            "input:filecopia:release-owner": .init(label: "Authority", value: "Release owner")
        ]

        for (nodeID, expectedRow) in expectedRows {
            let node = try #require(snapshot.nodes.first { $0.id == nodeID })
            let presentation = try standard(WorkMapInspectorContent(
                node: node, projection: projection, projectTitle: "Fixture project"
            ))
            #expect(presentation.metadataRows.contains(expectedRow))
        }
    }

    @Test("PR and mixed-case commit references are structural")
    func structuralEvidenceReferences() throws {
        let selected = WorkMapNode(
            id: "evidence", kind: .artifact, projectID: projectID, parentID: nil,
            title: "Evidence", subtitle: "Safe summary", status: .completed, updatedAt: now,
            metadata: ["evidence": "pr:7,commit:AbCdEf1"]
        )
        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.evidenceReferences.map(\.value) == ["Commit AbCdEf1", "PR #7"])
    }

    @Test("Unknown activity and evidence codes are rejected")
    func unknownTypedCodes() throws {
        let selected = WorkMapNode(
            id: "unknown-codes", kind: .taskRun, projectID: projectID, parentID: nil,
            title: "Selected", subtitle: "Summary", status: .running, updatedAt: now,
            metadata: ["activity": "streaming_raw_log", "evidence": "trace:raw-log"]
        )
        let presentation = try standard(WorkMapInspectorContent(
            node: selected,
            projection: WorkMapProjection(nodes: [selected], edges: []),
            projectTitle: "AgentOS"
        ))

        #expect(presentation.currentActivity == nil)
        #expect(presentation.evidenceReferences.isEmpty)
    }

    @Test("External records require a known kind host and canonical path")
    func externalRecordSafety() throws {
        for invalidRecord in [
            ("github_pull_request", "http://github.com/openai/agentos/pull/42"),
            ("github_pull_request", "https://user:password@github.com/openai/agentos/pull/42"),
            ("github_pull_request", "https://github.com/openai/agentos/pull/42?apikey=abc"),
            ("github_pull_request", "https://github.com/openai/agentos/pull/42%3Ftoken%3Dabc"),
            ("github_pull_request", "https://github.com/openai/agentos/pull/%2e%2e/token"),
            ("github_pull_request", "/openai/agentos/pull/42"),
            ("github_pull_request", "file:///private/tmp/task"),
            ("github_pull_request", "https://example.com/openai/agentos/pull/42"),
            ("unknown_provider", "https://github.com/openai/agentos/pull/42"),
            ("github_commit", "https://github.com/openai/agentos/commit/sk-live-abc123")
        ] {
            let selected = WorkMapNode(
                id: "link", kind: .taskRun, projectID: projectID, parentID: nil,
                title: "Selected", subtitle: "Summary", status: .running, updatedAt: now,
                metadata: ["externalRecordKind": invalidRecord.0, "externalRecordURL": invalidRecord.1]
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
