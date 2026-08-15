import Foundation
import SwiftUI

struct WorkMapRelationshipSummary: Equatable, Sendable {
    let edgeID: WorkMapEdgeID
    let relationship: WorkMapRelationship
    let neighbourID: WorkMapNodeID
    let neighbourTitle: String
}

struct WorkMapMetadataRow: Equatable, Sendable {
    let label: String
    let value: String
}

struct WorkMapExternalRecord: Equatable, Sendable {
    let label: String
    let url: URL
}

struct WorkMapInspectorContent: Equatable, Sendable {
    static let activityLimit = 180
    private static let summaryLimit = 240
    private static let metadataValueLimit = 160

    let node: WorkMapNode
    let projectTitle: String
    let safeSummary: String
    let metadataRows: [WorkMapMetadataRow]
    let elapsedSeconds: Int?
    let currentActivity: String?
    let evidenceReferences: [String]
    let incoming: [WorkMapRelationshipSummary]
    let outgoing: [WorkMapRelationshipSummary]
    let externalRecord: WorkMapExternalRecord?

    var isRestricted: Bool { node.status == .restricted }

    init(node: WorkMapNode, projection: WorkMapProjection, projectTitle: String) {
        self.node = node
        self.projectTitle = projectTitle
        safeSummary = Self.bounded(node.subtitle, limit: Self.summaryLimit)

        if node.status == .restricted {
            metadataRows = []
            elapsedSeconds = nil
            currentActivity = nil
            evidenceReferences = []
            incoming = []
            outgoing = []
            externalRecord = nil
            return
        }

        metadataRows = Self.safeMetadataRows(from: node.metadata)
        elapsedSeconds = node.metadata["elapsedSeconds"].flatMap(Int.init).flatMap { $0 >= 0 ? $0 : nil }
        currentActivity = node.metadata["activity"].map {
            Self.bounded($0, limit: Self.activityLimit)
        }.flatMap { $0.isEmpty ? nil : $0 }
        evidenceReferences = Self.evidence(from: node.metadata)
        externalRecord = Self.externalRecord(from: node.metadata)

        let nodesByID = Dictionary(uniqueKeysWithValues: projection.nodes.map { ($0.id, $0) })
        incoming = Self.sortedRelationships(
            projection.edges.compactMap { edge in
                guard edge.targetID == node.id, let neighbour = nodesByID[edge.sourceID] else { return nil }
                return WorkMapRelationshipSummary(
                    edgeID: edge.id,
                    relationship: edge.relationship,
                    neighbourID: neighbour.id,
                    neighbourTitle: Self.bounded(neighbour.title, limit: Self.metadataValueLimit)
                )
            }
        )
        outgoing = Self.sortedRelationships(
            projection.edges.compactMap { edge in
                guard edge.sourceID == node.id, let neighbour = nodesByID[edge.targetID] else { return nil }
                return WorkMapRelationshipSummary(
                    edgeID: edge.id,
                    relationship: edge.relationship,
                    neighbourID: neighbour.id,
                    neighbourTitle: Self.bounded(neighbour.title, limit: Self.metadataValueLimit)
                )
            }
        )
    }

    private static func safeMetadataRows(from metadata: [String: String]) -> [WorkMapMetadataRow] {
        let labels = [
            "repository": "Repository",
            "task": "Task",
            "ticket": "Ticket",
            "issue": "Issue",
            "agent": "Agent",
            "retry": "Retry",
            "gateType": "Gate type",
            "artifactType": "Artifact type",
            "runner": "Runner",
            "authority": "Authority"
        ]

        return metadata.compactMap { key, value in
            guard let label = labels[key] else { return nil }
            let safeValue = bounded(value, limit: metadataValueLimit)
            guard !safeValue.isEmpty else { return nil }
            return WorkMapMetadataRow(label: label, value: safeValue)
        }
        .sorted { lhs, rhs in
            if lhs.label != rhs.label { return lhs.label < rhs.label }
            return lhs.value < rhs.value
        }
    }

    private static func evidence(from metadata: [String: String]) -> [String] {
        let rawValues = [metadata["evidence"], metadata["evidenceReferences"]].compactMap { $0 }
        let references = Set(rawValues.flatMap {
            $0.split(separator: ",").map {
                bounded(String($0).trimmingCharacters(in: .whitespacesAndNewlines), limit: metadataValueLimit)
            }
        }.filter { !$0.isEmpty })
        return Array(references.sorted().prefix(12))
    }

    private static func externalRecord(from metadata: [String: String]) -> WorkMapExternalRecord? {
        guard let rawURL = metadata["externalRecordURL"],
              let url = URL(string: rawURL),
              url.scheme == "https",
              url.host != nil
        else { return nil }

        let label = bounded(
            metadata["externalRecordLabel"] ?? "Open external record",
            limit: metadataValueLimit
        )
        return WorkMapExternalRecord(label: label.isEmpty ? "Open external record" : label, url: url)
    }

    private static func sortedRelationships(
        _ relationships: [WorkMapRelationshipSummary]
    ) -> [WorkMapRelationshipSummary] {
        relationships.sorted { lhs, rhs in
            let lhsLabel = WorkMapVisualStyle.relationshipLabel(for: lhs.relationship)
            let rhsLabel = WorkMapVisualStyle.relationshipLabel(for: rhs.relationship)
            if lhsLabel != rhsLabel { return lhsLabel < rhsLabel }
            if lhs.neighbourTitle != rhs.neighbourTitle { return lhs.neighbourTitle < rhs.neighbourTitle }
            if lhs.neighbourID != rhs.neighbourID { return lhs.neighbourID.rawValue < rhs.neighbourID.rawValue }
            return lhs.edgeID.rawValue < rhs.edgeID.rawValue
        }
    }

    private static func bounded(_ value: String, limit: Int) -> String {
        String(value.prefix(limit))
    }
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
                header

                if content.isRestricted {
                    restrictedDetails
                } else {
                    fullDetails
                }

                if !content.isRestricted {
                    Divider()
                    presentationActions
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

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(WorkMapVisualStyle.kindLabel(for: content.node.kind).uppercased())
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
                .tracking(0.6)
            Text(content.node.title)
                .font(.title3.weight(.semibold))
                .textSelection(.enabled)
            if !content.safeSummary.isEmpty {
                Text(content.safeSummary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
        }
    }

    private var restrictedDetails: some View {
        VStack(alignment: .leading, spacing: 12) {
            Divider()
            LabeledContent("Status") {
                Label(
                    WorkMapVisualStyle.statusLabel(for: content.node.status),
                    systemImage: WorkMapVisualStyle.statusIcon(for: content.node.status)
                )
                .foregroundStyle(WorkMapVisualStyle.nodeRole(for: content.node.status).color)
            }
            Label("Restricted content is not exposed in Work Map.", systemImage: "hand.raised.fill")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private var fullDetails: some View {
        VStack(alignment: .leading, spacing: 18) {
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                LabeledContent("Project", value: content.projectTitle)
                LabeledContent("Status") {
                    Label(
                        WorkMapVisualStyle.statusLabel(for: content.node.status),
                        systemImage: WorkMapVisualStyle.statusIcon(for: content.node.status)
                    )
                    .foregroundStyle(WorkMapVisualStyle.nodeRole(for: content.node.status).color)
                }
                LabeledContent("Last confirmed") {
                    Text(content.node.updatedAt, style: .relative)
                }
                if let elapsedSeconds = content.elapsedSeconds {
                    LabeledContent("Elapsed", value: elapsedLabel(elapsedSeconds))
                }
                ForEach(content.metadataRows, id: \.label) { row in
                    LabeledContent(row.label, value: row.value)
                }
            }

            if let activity = content.currentActivity {
                inspectorSection("Current activity", systemImage: "waveform.path.ecg") {
                    Text(activity)
                        .font(.callout)
                        .textSelection(.enabled)
                }
            }

            if !content.evidenceReferences.isEmpty {
                inspectorSection("Evidence", systemImage: "doc.text.magnifyingglass") {
                    ForEach(content.evidenceReferences, id: \.self) { reference in
                        Label(reference, systemImage: "checkmark.circle")
                            .font(.callout)
                            .textSelection(.enabled)
                    }
                }
            }

            relationshipSection("Incoming", relationships: content.incoming, directionIcon: "arrow.down.left")
            relationshipSection("Outgoing", relationships: content.outgoing, directionIcon: "arrow.up.right")

            if let record = content.externalRecord {
                Link(destination: record.url) {
                    Label(record.label, systemImage: "arrow.up.right.square")
                }
                .help("Open this referenced record in the default browser")
            }
        }
    }

    private var presentationActions: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Presentation")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)

            HStack {
                Button("Follow", systemImage: "scope", action: follow)
                    .disabled(!canFollow)
                    .help(canFollow ? "Keep this node centred" : "Follow mode arrives with live navigation")
                Button("Focus", systemImage: "viewfinder", action: focus)
                    .disabled(!canFocus)
                    .help(canFocus ? "Focus this node's local graph" : "Local node focus arrives with graph interaction")
            }
            HStack {
                Button(isPinned ? "Unpin" : "Pin", systemImage: isPinned ? "pin.slash" : "pin", action: togglePin)
                    .disabled(!canPin)
                    .help(canPin ? "Change this node's presentation position" : "Pinning arrives with graph interaction")
                Button("Reset Layout", systemImage: "arrow.counterclockwise", action: resetLayout)
                    .help("Restore the deterministic project layout")
            }
        }
        .controlSize(.small)
    }

    private func relationshipSection(
        _ title: String,
        relationships: [WorkMapRelationshipSummary],
        directionIcon: String
    ) -> some View {
        inspectorSection(title, systemImage: directionIcon) {
            if relationships.isEmpty {
                Text("No confirmed relationships")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(relationships, id: \.edgeID) { relationship in
                    VStack(alignment: .leading, spacing: 2) {
                        Label(
                            WorkMapVisualStyle.relationshipLabel(for: relationship.relationship),
                            systemImage: WorkMapVisualStyle.relationshipIcon(for: relationship.relationship)
                        )
                        .font(.caption.weight(.semibold))
                        Text(relationship.neighbourTitle)
                            .font(.callout)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func inspectorSection<Content: View>(
        _ title: String,
        systemImage: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: systemImage)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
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
