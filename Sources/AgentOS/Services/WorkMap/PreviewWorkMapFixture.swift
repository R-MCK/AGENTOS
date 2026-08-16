import Foundation

enum PreviewWorkMapFixture {
    static func snapshot(now: Date) -> WorkMapSnapshot {
        let agentOSProjectID = UUID(uuidString: "901F6F0A-6C4A-4F94-94C1-4F6D9CB8E001")!
        let fileCopiaProjectID = UUID(uuidString: "A20D5E6B-7C85-4C8E-87DF-5793D6A3F901")!
        let campaignCopilotProjectID = UUID(uuidString: "B3047F7C-1D16-4F70-9B7F-65B788B6B902")!
        let portfolioProjectID = UUID(uuidString: "C4E62A9D-5A45-4C5D-A17A-8A7C4B4EC903")!

        func timestamp(_ secondsBeforeNow: TimeInterval) -> Date {
            now.addingTimeInterval(-secondsBeforeNow)
        }

        return WorkMapSnapshot(
            sequence: 42,
            generatedAt: now,
            nodes: [
                WorkMapNode(id: "project:agentos", kind: .project, projectID: agentOSProjectID, parentID: nil, title: "AgentOS", subtitle: "Personal control plane", status: .running, updatedAt: timestamp(60), metadata: ["repository": "repo:ryanmckay/AgentOS"]),
                WorkMapNode(id: "project:filecopia-dms", kind: .project, projectID: fileCopiaProjectID, parentID: nil, title: "FileCopia DMS", subtitle: "Document management system", status: .running, updatedAt: timestamp(30), metadata: ["repository": "repo:filecopia-com/dms"]),
                WorkMapNode(id: "project:campaign-copilot", kind: .project, projectID: campaignCopilotProjectID, parentID: nil, title: "Campaign Copilot", subtitle: "Campaign operations", status: .queued, updatedAt: timestamp(300), metadata: ["repository": "repo:ryanmckay/Campaign-copilot"]),
                WorkMapNode(id: "project:portfolio", kind: .project, projectID: portfolioProjectID, parentID: nil, title: "Portfolio", subtitle: "Case studies", status: .completed, updatedAt: timestamp(172_800), metadata: [:]),

                WorkMapNode(id: "task:agentos:work-map", kind: .taskRun, projectID: agentOSProjectID, parentID: "project:agentos", title: "Build Work Map graph", subtitle: "Task 1: graph domain", status: .running, updatedAt: timestamp(60), metadata: ["task": "task:work-map"]),
                WorkMapNode(id: "task:filecopia:upload-admission", kind: .taskRun, projectID: fileCopiaProjectID, parentID: "project:filecopia-dms", title: "Harden upload admission", subtitle: "Policy-bound upload workflow", status: .blocked, updatedAt: timestamp(30), metadata: ["ticket": "ticket:FIL-468"]),
                WorkMapNode(id: "task:campaign:dispatch-hardening", kind: .taskRun, projectID: campaignCopilotProjectID, parentID: "project:campaign-copilot", title: "Harden dispatch", subtitle: "Queued for runner capacity", status: .queued, updatedAt: timestamp(300), metadata: ["issue": "issue:277"]),
                WorkMapNode(id: "task:portfolio:case-study", kind: .taskRun, projectID: portfolioProjectID, parentID: "project:portfolio", title: "Publish case study", subtitle: "Completed historical task", status: .completed, updatedAt: timestamp(172_800), metadata: [:]),

                WorkMapNode(id: "attempt:filecopia:builder", kind: .agentAttempt, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Builder", subtitle: "Implementing upload admission", status: .running, updatedAt: timestamp(30), metadata: ["agent": "builder"]),
                WorkMapNode(id: "attempt:filecopia:builder:retry-1", kind: .agentAttempt, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Builder retry 1", subtitle: "Superseded upload admission attempt", status: .failed, updatedAt: timestamp(3_600), metadata: ["retry": "1"]),
                WorkMapNode(id: "attempt:filecopia:review", kind: .agentAttempt, projectID: fileCopiaProjectID, parentID: "attempt:filecopia:builder", title: "Review subagent", subtitle: "Reviewing the builder attempt", status: .waiting, updatedAt: timestamp(120), metadata: ["agent": "reviewer"]),

                WorkMapNode(id: "gate:filecopia:test", kind: .gate, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Test gate", subtitle: "Focused validation in progress", status: .running, updatedAt: timestamp(45), metadata: ["gateType": "test"]),
                WorkMapNode(id: "gate:filecopia:policy", kind: .gate, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Policy gate", subtitle: "Release policy needs resolution", status: .blocked, updatedAt: timestamp(90), metadata: ["gateType": "policy"]),

                WorkMapNode(id: "artifact:filecopia:quarantined-report", kind: .artifact, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Restricted policy report", subtitle: "Quarantined artifact", status: .restricted, updatedAt: timestamp(90), metadata: ["artifactType": "restricted_report"]),
                WorkMapNode(id: "artifact:filecopia:pull-request", kind: .artifact, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Pull request", subtitle: "Review-ready change", status: .completed, updatedAt: timestamp(180), metadata: ["artifactType": "pull_request"]),

                WorkMapNode(id: "runner:mac-mini", kind: .runner, projectID: fileCopiaProjectID, parentID: nil, title: "Mac mini runner", subtitle: "FileCopia execution lease", status: .running, updatedAt: timestamp(15), metadata: ["runner": "runner:mac-mini"]),
                WorkMapNode(id: "input:filecopia:release-owner", kind: .humanInput, projectID: fileCopiaProjectID, parentID: "task:filecopia:upload-admission", title: "Release owner decision", subtitle: "Awaiting named policy authority", status: .waiting, updatedAt: timestamp(120), metadata: ["authority": "release_owner"]),
                WorkMapNode(id: "history:portfolio:case-study:1", kind: .historyGroup, projectID: portfolioProjectID, parentID: "project:portfolio", title: "Earlier portfolio history", subtitle: "One completed task hidden by default", status: .completed, updatedAt: timestamp(604_800), metadata: ["hiddenNodeCount": "1"])
            ],
            edges: [
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:agentos:contains-work-map"), sourceID: "project:agentos", targetID: "task:agentos:work-map", relationship: .contains, updatedAt: timestamp(60)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:contains-upload-admission"), sourceID: "project:filecopia-dms", targetID: "task:filecopia:upload-admission", relationship: .contains, updatedAt: timestamp(30)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:campaign:contains-dispatch-hardening"), sourceID: "project:campaign-copilot", targetID: "task:campaign:dispatch-hardening", relationship: .contains, updatedAt: timestamp(300)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:portfolio:contains-case-study"), sourceID: "project:portfolio", targetID: "task:portfolio:case-study", relationship: .contains, updatedAt: timestamp(172_800)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:task-contains-builder"), sourceID: "task:filecopia:upload-admission", targetID: "attempt:filecopia:builder", relationship: .contains, updatedAt: timestamp(30)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:task-contains-retry"), sourceID: "task:filecopia:upload-admission", targetID: "attempt:filecopia:builder:retry-1", relationship: .contains, updatedAt: timestamp(3_600)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:builder-delegates-review"), sourceID: "attempt:filecopia:builder", targetID: "attempt:filecopia:review", relationship: .delegatesTo, updatedAt: timestamp(120)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:runner-executes-builder"), sourceID: "runner:mac-mini", targetID: "attempt:filecopia:builder", relationship: .executes, updatedAt: timestamp(15)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:test-evaluates-builder"), sourceID: "gate:filecopia:test", targetID: "attempt:filecopia:builder", relationship: .evaluates, updatedAt: timestamp(45)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:builder-produces-pull-request"), sourceID: "attempt:filecopia:builder", targetID: "artifact:filecopia:pull-request", relationship: .produces, updatedAt: timestamp(180)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:policy-produces-report"), sourceID: "gate:filecopia:policy", targetID: "artifact:filecopia:quarantined-report", relationship: .produces, updatedAt: timestamp(90)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:policy-blocks-task"), sourceID: "gate:filecopia:policy", targetID: "task:filecopia:upload-admission", relationship: .blocks, updatedAt: timestamp(90)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:builder-waits-on-release-owner"), sourceID: "attempt:filecopia:builder", targetID: "input:filecopia:release-owner", relationship: .waitsOn, updatedAt: timestamp(120)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:filecopia:builder-hands-off-to-release-owner"), sourceID: "attempt:filecopia:builder", targetID: "input:filecopia:release-owner", relationship: .handsOffTo, updatedAt: timestamp(120)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:portfolio:contains-history"), sourceID: "project:portfolio", targetID: "history:portfolio:case-study:1", relationship: .contains, updatedAt: timestamp(604_800)),
                WorkMapEdge(id: WorkMapEdgeID(rawValue: "edge:agentos:work-map-hands-off-to-filecopia-upload"), sourceID: "task:agentos:work-map", targetID: "task:filecopia:upload-admission", relationship: .handsOffTo, updatedAt: timestamp(30))
            ]
        )
    }

    /// A deterministic, synthetic fixture for exercising the default drawing budget.
    /// It contains no production data and deliberately keeps every node live so the
    /// projection measures the requested graph rather than historical aggregation.
    static func performanceSnapshot(
        nodeCount: Int,
        edgeCount: Int,
        now: Date = Date(timeIntervalSince1970: 1_700_000_000)
    ) -> WorkMapSnapshot {
        precondition(nodeCount > 0)
        precondition(edgeCount >= 0)

        // One project makes all requested nodes and edges part of the same
        // focused render pass in the local performance-preview route.
        let projectCount = 1
        let projectIDs = (0..<projectCount).map { index in
            UUID(uuidString: String(format: "A9000000-0000-4000-8000-%012d", index + 1))!
        }
        var nodes: [WorkMapNode] = []
        nodes.reserveCapacity(nodeCount)

        for index in 0..<nodeCount {
            let projectIndex = index % projectCount
            let projectID = projectIDs[projectIndex]
            let isProject = index < projectCount
            let id = WorkMapNodeID(isProject ? "performance:project:\(index)" : "performance:node:\(index)")
            let parentID: WorkMapNodeID? = isProject ? nil : WorkMapNodeID("performance:project:\(projectIndex)")
            let kinds: [WorkMapNodeKind] = [.taskRun, .agentAttempt, .gate, .artifact, .runner, .humanInput]

            nodes.append(WorkMapNode(
                id: id,
                kind: isProject ? .project : kinds[(index - projectCount) % kinds.count],
                projectID: projectID,
                parentID: parentID,
                title: isProject ? "Performance Project \(index + 1)" : "Performance Node \(index + 1)",
                subtitle: "Synthetic local preview fixture",
                status: .running,
                updatedAt: now.addingTimeInterval(TimeInterval(-index)),
                metadata: [:]
            ))
        }

        var edges: [WorkMapEdge] = []
        edges.reserveCapacity(edgeCount)
        let nonProjectCount = max(0, nodeCount - projectCount)
        let containmentCount = min(edgeCount, nonProjectCount)

        for offset in 0..<containmentCount {
            let nodeIndex = projectCount + offset
            let projectIndex = nodeIndex % projectCount
            edges.append(WorkMapEdge(
                id: .init(rawValue: "performance:edge:\(edges.count)"),
                sourceID: WorkMapNodeID("performance:project:\(projectIndex)"),
                targetID: WorkMapNodeID("performance:node:\(nodeIndex)"),
                relationship: .contains,
                updatedAt: now
            ))
        }

        let relationships: [WorkMapRelationship] = [.executes, .delegatesTo, .evaluates, .produces, .blocks, .waitsOn, .handsOffTo]
        while edges.count < edgeCount {
            let index = edges.count
            let sourceIndex = index % nodeCount
            let targetIndex = (index * 17 + 11) % nodeCount
            let sourceID = sourceIndex < projectCount
                ? WorkMapNodeID("performance:project:\(sourceIndex)")
                : WorkMapNodeID("performance:node:\(sourceIndex)")
            let targetID = targetIndex < projectCount
                ? WorkMapNodeID("performance:project:\(targetIndex)")
                : WorkMapNodeID("performance:node:\(targetIndex)")
            edges.append(WorkMapEdge(
                id: .init(rawValue: "performance:edge:\(index)"),
                sourceID: sourceID,
                targetID: targetID,
                relationship: relationships[index % relationships.count],
                updatedAt: now
            ))
        }

        return WorkMapSnapshot(sequence: 1, generatedAt: now, nodes: nodes, edges: edges)
    }
}
