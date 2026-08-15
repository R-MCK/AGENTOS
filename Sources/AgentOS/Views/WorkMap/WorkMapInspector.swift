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

struct WorkMapSafeActivity: Equatable, Sendable { let text: String }
struct WorkMapEvidenceReference: Equatable, Hashable, Sendable { let value: String }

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
    static let activityLimit = 180
    private static let summaryLimit = 240
    private static let metadataValueLimit = 160
    private static let evidenceLimit = 12

    case standard(WorkMapInspectorPresentation)
    case restricted(WorkMapRestrictedPresentation)

    init(node: WorkMapNode, projection: WorkMapProjection, projectTitle: String) {
        let title = Self.safeText(node.title, limit: Self.metadataValueLimit) ?? "Untitled node"
        let summary = Self.safeText(node.subtitle, limit: Self.summaryLimit) ?? ""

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
            projectTitle: Self.safeText(projectTitle, limit: Self.metadataValueLimit) ?? "Unknown project",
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
            neighbourTitle: safeText(neighbour.title, limit: metadataValueLimit) ?? "Untitled node"
        )
    }

    private static func safeMetadataRows(from metadata: [String: String]) -> [WorkMapMetadataRow] {
        let labels = [
            "repository": "Repository", "task": "Task", "ticket": "Ticket", "issue": "Issue",
            "agent": "Agent", "retry": "Retry", "gateType": "Gate type",
            "artifactType": "Artifact type", "runner": "Runner", "authority": "Authority"
        ]
        return metadata.compactMap { key, value in
            guard let label = labels[key], let safeValue = safeText(value, limit: metadataValueLimit) else {
                return nil
            }
            return WorkMapMetadataRow(label: label, value: safeValue)
        }
        .sorted { lhs, rhs in
            lhs.label == rhs.label ? lhs.value < rhs.value : lhs.label < rhs.label
        }
    }

    private static func elapsedSeconds(from metadata: [String: String]) -> Int? {
        guard let rawValue = metadata["elapsedSeconds"], isSafeSingleLine(rawValue),
              rawValue.allSatisfy(\.isNumber), let value = Int(rawValue), value >= 0
        else { return nil }
        return value
    }

    private static func activity(from metadata: [String: String]) -> WorkMapSafeActivity? {
        guard let rawValue = metadata["activity"], let text = safeText(rawValue, limit: activityLimit) else {
            return nil
        }
        return WorkMapSafeActivity(text: text)
    }

    private static func evidence(from metadata: [String: String]) -> [WorkMapEvidenceReference] {
        let rawValues = [metadata["evidence"], metadata["evidenceReferences"]].compactMap { $0 }
        let references = Set(rawValues.flatMap { rawValue -> [WorkMapEvidenceReference] in
            guard isSafeSingleLine(rawValue) else { return [] }
            return rawValue.split(separator: ",").compactMap { component in
                let value = String(component).trimmingCharacters(in: .whitespaces)
                guard let reference = safeReference(value, limit: metadataValueLimit) else { return nil }
                return WorkMapEvidenceReference(value: reference)
            }
        })
        return Array(references.sorted { $0.value < $1.value }.prefix(evidenceLimit))
    }

    private static func externalRecord(from metadata: [String: String]) -> WorkMapExternalRecord? {
        guard let rawURL = metadata["externalRecordURL"], isSafeSingleLine(rawURL),
              let url = URL(string: rawURL), url.scheme?.lowercased() == "https", url.host != nil,
              url.user == nil, url.password == nil,
              let label = safeText(metadata["externalRecordLabel"] ?? "Open external record", limit: metadataValueLimit)
        else { return nil }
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

    private static func safeText(_ value: String, limit: Int) -> String? {
        guard isSafeSingleLine(value), value.unicodeScalars.allSatisfy({ allowedTextCharacters.contains($0) }) else {
            return nil
        }
        let bounded = String(value.prefix(limit)).trimmingCharacters(in: .whitespaces)
        return bounded.isEmpty ? nil : bounded
    }

    private static func safeReference(_ value: String, limit: Int) -> String? {
        guard isSafeSingleLine(value), value.unicodeScalars.allSatisfy({ allowedReferenceCharacters.contains($0) }) else {
            return nil
        }
        let bounded = String(value.prefix(limit))
        return bounded.isEmpty ? nil : bounded
    }

    private static func isSafeSingleLine(_ value: String) -> Bool {
        guard !value.isEmpty, !value.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains),
              !value.contains("\n"), !value.contains("\r"), !looksLikePrivatePath(value)
        else { return false }

        let canonical = value.lowercased().replacingOccurrences(of: "_", with: "-")
        let blockedMarkers = [
            "authorization", "bearer", "credential", "token", "password", "private-key", "private key",
            "raw-log", "raw log", "prompt", "secret"
        ]
        return !blockedMarkers.contains(where: canonical.contains)
    }

    private static func looksLikePrivatePath(_ value: String) -> Bool {
        let lowered = value.lowercased()
        if lowered.hasPrefix("/") || lowered.hasPrefix("~/") || lowered.hasPrefix("file://") { return true }
        if lowered.contains("/users/") || lowered.contains("/private/") ||
            lowered.contains("/var/") || lowered.contains("/tmp/") { return true }
        let scalars = Array(lowered.unicodeScalars)
        return scalars.count >= 3 && CharacterSet.letters.contains(scalars[0]) &&
            scalars[1] == ":" && (scalars[2] == "\\" || scalars[2] == "/")
    }

    private static let allowedTextCharacters: CharacterSet = {
        var set = CharacterSet.alphanumerics
        set.formUnion(.whitespaces)
        set.formUnion(CharacterSet(charactersIn: ".,_:#@+/-()[]'&"))
        return set
    }()

    private static let allowedReferenceCharacters: CharacterSet = {
        var set = CharacterSet.alphanumerics
        set.formUnion(CharacterSet(charactersIn: "._:/#@+-"))
        return set
    }()
}

struct WorkMapInspector: View {
    let content: WorkMapInspectorContent
    let isPinned: Bool
    let canFollow: Bool
    let canFocus: Bool
    let canPin: Bool
    let follow: () -> Void
    let focus: () -> Void
    let togglePin: () -> Void
    let resetLayout: () -> Void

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
        .background(.bar)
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
                Button("Follow", systemImage: "scope", action: follow).disabled(!canFollow)
                    .help(canFollow ? "Keep this node centred" : "Follow mode arrives with live navigation")
                Button("Focus", systemImage: "viewfinder", action: focus).disabled(!canFocus)
                    .help(canFocus ? "Focus this node's local graph" : "Local node focus arrives with graph interaction")
            }
            HStack {
                Button(isPinned ? "Unpin" : "Pin", systemImage: isPinned ? "pin.slash" : "pin", action: togglePin)
                    .disabled(!canPin).help(canPin ? "Change this node's presentation position" : "Pinning arrives with graph interaction")
                Button("Reset Layout", systemImage: "arrow.counterclockwise", action: resetLayout)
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
}
