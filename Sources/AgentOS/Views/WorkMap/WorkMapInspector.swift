import Foundation
import SwiftUI

struct WorkMapRelationshipSummary: Equatable, Sendable {
    let edgeID: WorkMapEdgeID
    let relationship: WorkMapRelationship
    let neighbourTitle: String
}

struct WorkMapMetadataRow: Equatable, Sendable {
    let label: String
    let value: String
}

enum WorkMapActivityCode: String, Equatable, Sendable {
    case awaitingAuthority = "awaiting_authority"
    case implementing
    case queued
    case reviewing
    case validating

    var label: String {
        switch self {
        case .awaitingAuthority: "Awaiting authority"
        case .implementing: "Implementing"
        case .queued: "Queued"
        case .reviewing: "Reviewing"
        case .validating: "Validating"
        }
    }
}

struct WorkMapSafeActivity: Equatable, Sendable {
    let code: WorkMapActivityCode
    var text: String { code.label }
}

enum WorkMapEvidenceKind: String, Equatable, Hashable, Sendable {
    case commit
    case pullRequest = "pr"
    case report
}

struct WorkMapEvidenceReference: Equatable, Hashable, Sendable {
    let kind: WorkMapEvidenceKind
    let identifier: String

    var value: String {
        switch kind {
        case .commit: "Commit \(identifier)"
        case .pullRequest: "PR #\(identifier)"
        case .report: "Report \(identifier)"
        }
    }
}

struct WorkMapExternalRecord: Equatable, Sendable {
    let label: String
    let url: URL
}

struct WorkMapInspectorPresentation: Equatable, Sendable {
    let kindLabel: String
    let title: String
    let safeSummary: String
    let status: WorkMapNodeStatus
    let projectTitle: String
    let updatedAt: Date
    let metadataRows: [WorkMapMetadataRow]
    let elapsedSeconds: Int?
    let currentActivity: WorkMapSafeActivity?
    let evidenceReferences: [WorkMapEvidenceReference]
    let incoming: [WorkMapRelationshipSummary]
    let outgoing: [WorkMapRelationshipSummary]
    let externalRecord: WorkMapExternalRecord?
}

struct WorkMapRestrictedPresentation: Equatable, Sendable {
    let title: String
    let safeSummary: String
}

enum WorkMapInspectorContent: Equatable, Sendable {
    private static let summaryLimit = 240
    private static let metadataValueLimit = 160
    private static let evidenceLimit = 12
    private static let stableIDLimit = 64

    case standard(WorkMapInspectorPresentation)
    case restricted(WorkMapRestrictedPresentation)

    init(node: WorkMapNode, projection: WorkMapProjection, projectTitle: String) {
        let title = Self.displayText(node.title, limit: Self.metadataValueLimit) ?? "Untitled node"
        let summary = Self.displayText(node.subtitle, limit: Self.summaryLimit) ?? ""

        guard node.status != .restricted else {
            self = .restricted(.init(title: title, safeSummary: summary))
            return
        }

        let nodesByID = Dictionary(uniqueKeysWithValues: projection.nodes.map { ($0.id, $0) })
        let incoming = Self.sortedRelationships(
            projection.edges.compactMap { edge in
                guard edge.targetID == node.id, let neighbour = nodesByID[edge.sourceID] else { return nil }
                return Self.relationshipSummary(edge: edge, neighbour: neighbour)
            }
        )
        let outgoing = Self.sortedRelationships(
            projection.edges.compactMap { edge in
                guard edge.sourceID == node.id, let neighbour = nodesByID[edge.targetID] else { return nil }
                return Self.relationshipSummary(edge: edge, neighbour: neighbour)
            }
        )

        self = .standard(.init(
            kindLabel: WorkMapVisualStyle.kindLabel(for: node.kind),
            title: title,
            safeSummary: summary,
            status: node.status,
            projectTitle: Self.displayText(projectTitle, limit: Self.metadataValueLimit) ?? "Unknown project",
            updatedAt: node.updatedAt,
            metadataRows: Self.safeMetadataRows(from: node.metadata),
            elapsedSeconds: Self.elapsedSeconds(from: node.metadata),
            currentActivity: Self.activity(from: node.metadata),
            evidenceReferences: Self.evidence(from: node.metadata),
            incoming: incoming,
            outgoing: outgoing,
            externalRecord: Self.externalRecord(from: node.metadata)
        ))
    }

    private static func relationshipSummary(edge: WorkMapEdge, neighbour: WorkMapNode) -> WorkMapRelationshipSummary {
        WorkMapRelationshipSummary(
            edgeID: edge.id,
            relationship: edge.relationship,
            neighbourTitle: displayText(neighbour.title, limit: metadataValueLimit) ?? "Untitled node"
        )
    }

    private static func safeMetadataRows(from metadata: [String: String]) -> [WorkMapMetadataRow] {
        var rows: [WorkMapMetadataRow] = []
        appendMappedCode(metadata["repository"], label: "Repository", values: repositoryLabels, to: &rows)
        appendMappedCode(metadata["task"], label: "Task", values: taskLabels, to: &rows)
        appendMappedCode(metadata["ticket"], label: "Ticket", values: ticketLabels, to: &rows)
        appendMappedCode(metadata["issue"], label: "Issue", values: issueLabels, to: &rows)
        appendMappedCode(metadata["runner"], label: "Runner", values: runnerLabels, to: &rows)
        appendMappedCode(metadata["agent"], label: "Agent", values: agentLabels, to: &rows)
        appendMappedCode(metadata["gateType"], label: "Gate type", values: gateLabels, to: &rows)
        appendMappedCode(metadata["artifactType"], label: "Artifact type", values: artifactLabels, to: &rows)
        appendMappedCode(metadata["model"], label: "Model", values: modelLabels, to: &rows)
        appendMappedCode(metadata["authority"], label: "Authority", values: authorityLabels, to: &rows)
        if let attempt = boundedInteger(metadata["retry"], range: 0...99) {
            rows.append(.init(label: "Attempt", value: String(attempt)))
        }
        return rows
        .sorted { lhs, rhs in
            lhs.label == rhs.label ? lhs.value < rhs.value : lhs.label < rhs.label
        }
    }

    private static func elapsedSeconds(from metadata: [String: String]) -> Int? {
        boundedInteger(metadata["elapsedSeconds"], range: 0...31_536_000)
    }

    private static func activity(from metadata: [String: String]) -> WorkMapSafeActivity? {
        guard let rawValue = metadata["activity"], let code = WorkMapActivityCode(rawValue: rawValue) else { return nil }
        return WorkMapSafeActivity(code: code)
    }

    private static func evidence(from metadata: [String: String]) -> [WorkMapEvidenceReference] {
        let rawValues = [metadata["evidence"], metadata["evidenceReferences"]].compactMap { $0 }
        let references = Set(rawValues.flatMap { rawValue -> [WorkMapEvidenceReference] in
            guard isSingleLine(rawValue) else { return [] }
            return rawValue.split(separator: ",").compactMap { component in
                let value = String(component).trimmingCharacters(in: .whitespaces)
                return evidenceReference(value)
            }
        })
        return Array(references.sorted {
            if $0.kind.rawValue != $1.kind.rawValue { return $0.kind.rawValue < $1.kind.rawValue }
            return $0.identifier < $1.identifier
        }.prefix(evidenceLimit))
    }

    private static func externalRecord(from metadata: [String: String]) -> WorkMapExternalRecord? {
        guard let kind = metadata["externalRecordKind"], let rawURL = metadata["externalRecordURL"],
              isSingleLine(rawURL), let normalized = rawURL.removingPercentEncoding,
              let components = URLComponents(string: normalized), components.scheme?.lowercased() == "https",
              components.host?.lowercased() == "github.com", components.port == nil,
              components.user == nil, components.password == nil,
              components.query == nil, components.fragment == nil
        else { return nil }

        let path = components.path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard path.count == 5, path[0].isEmpty, stableSegment(path[1]), stableSegment(path[2]) else { return nil }

        let label: String
        switch kind {
        case "github_pull_request":
            guard path[3] == "pull", let number = boundedInteger(path[4], range: 1...999_999_999) else { return nil }
            label = "GitHub pull request #\(number)"
        case "github_commit":
            guard path[3] == "commit", isCommitID(path[4], fullLength: true) else { return nil }
            label = "GitHub commit \(path[4].prefix(12))"
        default:
            return nil
        }

        var canonical = URLComponents()
        canonical.scheme = "https"
        canonical.host = "github.com"
        canonical.path = "/" + path.dropFirst().joined(separator: "/")
        guard let url = canonical.url else { return nil }
        return WorkMapExternalRecord(label: label, url: url)
    }

    private static func sortedRelationships(_ relationships: [WorkMapRelationshipSummary]) -> [WorkMapRelationshipSummary] {
        relationships.sorted { lhs, rhs in
            let lhsLabel = WorkMapVisualStyle.relationshipLabel(for: lhs.relationship)
            let rhsLabel = WorkMapVisualStyle.relationshipLabel(for: rhs.relationship)
            if lhsLabel != rhsLabel { return lhsLabel < rhsLabel }
            if lhs.neighbourTitle != rhs.neighbourTitle { return lhs.neighbourTitle < rhs.neighbourTitle }
            return lhs.edgeID.rawValue < rhs.edgeID.rawValue
        }
    }

    private static func appendMappedCode(
        _ rawValue: String?, label: String, values: [String: String], to rows: inout [WorkMapMetadataRow]
    ) {
        guard let rawValue, let value = values[rawValue] else { return }
        rows.append(.init(label: label, value: value))
    }

    private static func displayText(_ value: String, limit: Int) -> String? {
        guard isSingleLine(value) else { return nil }
        let normalized = value.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let bounded = String(normalized.prefix(limit)).trimmingCharacters(in: .whitespaces)
        return bounded.isEmpty ? nil : bounded
    }

    private static func isSingleLine(_ value: String) -> Bool {
        !value.isEmpty && !value.contains("\n") && !value.contains("\r") &&
            !value.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains)
    }

    private static func stableSegment(_ value: String) -> Bool {
        guard value != ".", value != "..", value.count <= stableIDLimit else { return false }
        return value.range(of: #"^[A-Za-z0-9][A-Za-z0-9._-]*$"#, options: .regularExpression) != nil
    }

    private static func boundedInteger(_ rawValue: String?, range: ClosedRange<Int>) -> Int? {
        guard let rawValue, !rawValue.isEmpty,
              rawValue.unicodeScalars.allSatisfy(CharacterSet.decimalDigits.contains),
              let value = Int(rawValue), range.contains(value)
        else { return nil }
        return value
    }

    private static func evidenceReference(_ value: String) -> WorkMapEvidenceReference? {
        let components = value.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        guard components.count == 2, let kind = WorkMapEvidenceKind(rawValue: components[0]) else { return nil }
        let identifier = components[1]
        switch kind {
        case .pullRequest:
            guard boundedInteger(identifier, range: 1...999_999_999) != nil else { return nil }
        case .commit:
            guard isCommitID(identifier, fullLength: false) else { return nil }
        case .report:
            guard let label = reportLabels[identifier] else { return nil }
            return WorkMapEvidenceReference(kind: kind, identifier: label)
        }
        return WorkMapEvidenceReference(kind: kind, identifier: identifier)
    }

    private static func isCommitID(_ value: String, fullLength: Bool) -> Bool {
        let length = value.count
        guard fullLength ? length == 40 : (7...40).contains(length) else { return false }
        return value.range(of: #"^[0-9A-Fa-f]+$"#, options: .regularExpression) != nil
    }

    private static let repositoryLabels = [
        "repo:ryanmckay/AgentOS": "ryanmckay/AgentOS",
        "repo:filecopia-com/dms": "filecopia-com/dms",
        "repo:ryanmckay/Campaign-copilot": "ryanmckay/Campaign-copilot"
    ]
    private static let taskLabels = ["task:work-map": "Work Map"]
    private static let ticketLabels = ["ticket:FIL-468": "FIL-468"]
    private static let issueLabels = ["issue:277": "277"]
    private static let runnerLabels = ["runner:mac-mini": "Mac mini"]
    private static let agentLabels = [
        "builder": "Builder", "coordinator": "Coordinator", "reviewer": "Reviewer"
    ]
    private static let authorityLabels = [
        "operator": "Operator", "release_owner": "Release owner", "security_owner": "Security owner"
    ]
    private static let modelLabels = ["gpt-5": "GPT-5", "gpt-5-codex": "GPT-5 Codex"]
    private static let gateLabels = [
        "human_approval": "Human approval", "policy": "Policy", "security": "Security", "test": "Test"
    ]
    private static let artifactLabels = [
        "build_report": "Build report", "change_set": "Change set", "pull_request": "Pull request",
        "restricted_report": "Restricted report", "test_report": "Test report"
    ]
    private static let reportLabels = ["policy-check": "Policy check"]
}

struct WorkMapInspector: View {
    let content: WorkMapInspectorContent
    let isPinned: Bool
    let isFollowing: Bool
    let capabilities: WorkMapCapabilities
    let follow: () -> Void
    let focus: () -> Void
    let togglePin: () -> Void
    let resetLayout: () -> Void
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                switch content {
                case .restricted(let presentation): restrictedView(presentation)
                case .standard(let presentation): standardView(presentation)
                }
                Label("Read-only local preview", systemImage: "lock")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .padding(18)
        }
        .background(usesSolidSurface ? AnyShapeStyle(Color(nsColor: .windowBackgroundColor)) : AnyShapeStyle(.bar))
        .overlay(alignment: .leading) {
            if contrast == .increased { Rectangle().fill(Color.primary).frame(width: 1) }
        }
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func restrictedView(_ presentation: WorkMapRestrictedPresentation) -> some View {
        header(kindLabel: "Restricted", title: presentation.title, summary: presentation.safeSummary)
        Divider()
        LabeledContent("Status") {
            Label(WorkMapVisualStyle.statusLabel(for: .restricted), systemImage: WorkMapVisualStyle.statusIcon(for: .restricted))
                .foregroundStyle(WorkMapVisualStyle.nodeRole(for: .restricted).color)
        }
        Label("Restricted content is not exposed in Work Map.", systemImage: "hand.raised.fill")
            .font(.caption)
            .foregroundStyle(.secondary)
    }

    @ViewBuilder
    private func standardView(_ presentation: WorkMapInspectorPresentation) -> some View {
        header(kindLabel: presentation.kindLabel, title: presentation.title, summary: presentation.safeSummary)
        fullDetails(presentation)
        Divider()
        presentationActions
    }

    private func header(kindLabel: String, title: String, summary: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(kindLabel.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).tracking(0.6)
            Text(title).font(.title3.weight(.semibold)).textSelection(.enabled)
            if !summary.isEmpty {
                Text(summary).font(.subheadline).foregroundStyle(.secondary).textSelection(.enabled)
            }
        }
    }

    private func fullDetails(_ presentation: WorkMapInspectorPresentation) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                LabeledContent("Project", value: presentation.projectTitle)
                LabeledContent("Status") {
                    Label(WorkMapVisualStyle.statusLabel(for: presentation.status), systemImage: WorkMapVisualStyle.statusIcon(for: presentation.status))
                        .foregroundStyle(WorkMapVisualStyle.nodeRole(for: presentation.status).color)
                }
                LabeledContent("Last confirmed") { Text(presentation.updatedAt, style: .relative) }
                if let elapsedSeconds = presentation.elapsedSeconds { LabeledContent("Elapsed", value: elapsedLabel(elapsedSeconds)) }
                ForEach(presentation.metadataRows, id: \.label) { row in LabeledContent(row.label, value: row.value) }
            }
            if let activity = presentation.currentActivity {
                inspectorSection("Current activity", systemImage: "waveform.path.ecg") {
                    Text(activity.text).font(.callout).textSelection(.enabled)
                }
            }
            if !presentation.evidenceReferences.isEmpty {
                inspectorSection("Evidence", systemImage: "doc.text.magnifyingglass") {
                    ForEach(presentation.evidenceReferences, id: \.self) { reference in
                        Label(reference.value, systemImage: "checkmark.circle").font(.callout).textSelection(.enabled)
                    }
                }
            }
            relationshipSection("Incoming", relationships: presentation.incoming, directionIcon: "arrow.down.left")
            relationshipSection("Outgoing", relationships: presentation.outgoing, directionIcon: "arrow.up.right")
            if let record = presentation.externalRecord {
                Link(destination: record.url) { Label(record.label, systemImage: "arrow.up.right.square") }
                    .help("Open this referenced record in the default browser")
            }
        }
    }

    private var presentationActions: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Presentation").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            HStack {
                Button(
                    WorkMapFollowPresentation.label(isFollowing: isFollowing),
                    systemImage: "scope",
                    action: follow
                )
                .disabled(!capabilities.canFollow)
                .tint(isFollowing ? .accentColor : nil)
                .accessibilityValue(WorkMapFollowPresentation.accessibilityValue(isFollowing: isFollowing))
                .help(isFollowing ? "Stop keeping this node centred" : "Keep this node centred")
                Button("Focus", systemImage: "viewfinder", action: focus).disabled(!capabilities.canFocus)
                    .help(capabilities.canFocus ? "Focus this node's local graph" : "This node is already the current focus")
            }
            HStack {
                Button(isPinned ? "Unpin" : "Pin", systemImage: isPinned ? "pin.slash" : "pin", action: togglePin)
                    .disabled(!capabilities.canPin).help(capabilities.canPin ? "Change this node's presentation position" : "Select a positioned node to pin it")
                Button("Reset Layout", systemImage: "arrow.counterclockwise", action: resetLayout)
                    .disabled(!capabilities.canReset)
                    .help("Restore the deterministic project layout")
            }
        }
        .controlSize(.small)
    }

    private func relationshipSection(_ title: String, relationships: [WorkMapRelationshipSummary], directionIcon: String) -> some View {
        inspectorSection(title, systemImage: directionIcon) {
            if relationships.isEmpty {
                Text("No confirmed relationships").font(.callout).foregroundStyle(.secondary)
            } else {
                ForEach(relationships, id: \.edgeID) { relationship in
                    VStack(alignment: .leading, spacing: 2) {
                        Label(WorkMapVisualStyle.relationshipLabel(for: relationship.relationship), systemImage: WorkMapVisualStyle.relationshipIcon(for: relationship.relationship))
                            .font(.caption.weight(.semibold))
                        Text(relationship.neighbourTitle).font(.callout)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func inspectorSection<Content: View>(_ title: String, systemImage: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: systemImage).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            content()
        }
    }

    private func elapsedLabel(_ seconds: Int) -> String {
        let formatter = DateComponentsFormatter()
        formatter.allowedUnits = seconds >= 3_600 ? [.hour, .minute] : [.minute, .second]
        formatter.unitsStyle = .abbreviated
        return formatter.string(from: TimeInterval(seconds)) ?? "\(seconds)s"
    }

    private var usesSolidSurface: Bool {
        WorkMapVisualStyle.surfaceRole(
            reduceTransparency: reduceTransparency,
            increasedContrast: contrast == .increased
        ) == .solidBordered
    }
}
