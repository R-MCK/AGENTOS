import SwiftUI

struct ProjectConstellationView: View {
    let store: WorkMapStore

    private var projectNodes: [WorkMapNode] {
        store.projection.nodes
            .filter { $0.kind == .project && store.layout.positions[$0.id] != nil }
            .sorted { $0.id.rawValue < $1.id.rawValue }
    }

    private var crossProjectEdges: [ConstellationEdge] {
        CrossProjectEdgeExtractor.edges(in: store.projection)
    }

    var body: some View {
        GeometryReader { geometry in
            let transform = ConstellationTransform(
                positions: projectNodes.compactMap { store.layout.positions[$0.id] },
                size: geometry.size,
                viewport: store.viewport
            )

            ZStack(alignment: .topLeading) {
                Canvas { context, _ in
                    for edge in crossProjectEdges {
                        guard let source = store.layout.positions[edge.sourceID],
                              let target = store.layout.positions[edge.targetID]
                        else { continue }

                        let endpoints = ConstellationEdgeEndpoints(
                            source: transform.point(source),
                            target: transform.point(target)
                        )
                        var path = Path()
                        path.move(to: endpoints.source)
                        path.addLine(to: endpoints.target)
                        context.stroke(
                            path,
                            with: .color(.secondary.opacity(0.55)),
                            style: StrokeStyle(
                                lineWidth: 1.5,
                                dash: edge.relationship.isWaitingRelationship ? [6, 5] : []
                            )
                        )

                        var arrowhead = Path()
                        arrowhead.move(to: endpoints.target)
                        arrowhead.addLine(to: endpoints.arrowLeft)
                        arrowhead.addLine(to: endpoints.arrowRight)
                        arrowhead.closeSubpath()
                        context.fill(arrowhead, with: .color(.secondary.opacity(0.72)))
                    }
                }
                .accessibilityHidden(true)

                ForEach(projectNodes) { project in
                    if let position = store.layout.positions[project.id] {
                        ProjectClusterButton(
                            project: project,
                            nodes: store.projection.nodes.filter { $0.projectID == project.projectID },
                            isSelected: store.selectedNodeID == project.id,
                            select: { store.select(project.id) },
                            focus: { store.focusProject(project.id) }
                        )
                        .position(transform.point(position))
                    }
                }

                Label("Confirmed relationships only", systemImage: "point.3.connected.trianglepath.dotted")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(12)
            }
        }
        .background(.background)
    }
}

private struct ProjectClusterButton: View {
    let project: WorkMapNode
    let nodes: [WorkMapNode]
    let isSelected: Bool
    let select: () -> Void
    let focus: () -> Void
    @GestureState private var isPressed = false

    private var summary: ProjectSummary {
        ProjectSummary(project: project, nodes: nodes)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "folder.fill")
                        .font(.title3)
                        .foregroundStyle(project.status.displayColor)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(project.title)
                            .font(.headline)
                            .lineLimit(1)
                        Text(project.subtitle)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    Text(project.status.displayName)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(project.status.displayColor)
                }

                HStack(spacing: 16) {
                    ProjectMetric(value: summary.activeTasks, label: "Active tasks")
                    ProjectMetric(value: summary.pendingHumans, label: "Pending human")
                }

                Label(
                    "\(summary.activeAgents) active · \(summary.waitingAgents) waiting agents",
                    systemImage: "person.2"
                )
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)

                Label(summary.gateSummary, systemImage: summary.gateSystemImage)
                    .font(.caption)
                    .foregroundStyle(summary.gateColor)
                    .lineLimit(1)

                HStack {
                    Text("Last confirmed")
                    Spacer()
                    Text(summary.lastUpdatedAt, style: .relative)
                }
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(width: 252, height: 184, alignment: .topLeading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(
                    isSelected ? Color.accentColor : Color.secondary.opacity(0.22),
                    lineWidth: isSelected ? 2 : 1
                )
        }
        .shadow(color: .black.opacity(isPressed ? 0.04 : 0.1), radius: 8, y: 3)
        .scaleEffect(isPressed ? 0.98 : 1)
        .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .gesture(
            TapGesture(count: 2)
                .exclusively(before: TapGesture(count: 1))
                .onEnded { gesture in
                    switch gesture {
                    case .first:
                        focus()
                    case .second:
                        select()
                    }
                }
        )
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .updating($isPressed) { _, pressed, _ in
                    pressed = true
                }
        )
        .help("Click to inspect; double-click to focus")
        .accessibilityLabel(
            "Project, \(project.title), \(project.status.displayName), " +
            "\(summary.activeTasks) active tasks, \(summary.activeAgents) active agents, " +
            "\(summary.waitingAgents) waiting agents, \(summary.pendingHumans) pending human decisions"
        )
        .accessibilityAddTraits(.isButton)
        .accessibilityAction {
            select()
        }
        .accessibilityAction(named: "Focus Project") {
            focus()
        }
    }
}

private struct ProjectMetric: View {
    let value: Int
    let label: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(value, format: .number)
                .font(.headline.monospacedDigit())
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
    }
}

private struct ProjectSummary {
    let activeTasks: Int
    let activeAgents: Int
    let waitingAgents: Int
    let pendingHumans: Int
    let gateSummary: String
    let gateSystemImage: String
    let gateColor: Color
    let lastUpdatedAt: Date

    init(project: WorkMapNode, nodes: [WorkMapNode]) {
        let activeStatuses: Set<WorkMapNodeStatus> = [.queued, .running, .waiting, .blocked, .unknown]
        activeTasks = nodes.count { $0.kind == .taskRun && activeStatuses.contains($0.status) }
        activeAgents = nodes.count { $0.kind == .agentAttempt && [.queued, .running].contains($0.status) }
        waitingAgents = nodes.count { $0.kind == .agentAttempt && [.waiting, .blocked].contains($0.status) }
        pendingHumans = nodes.count { $0.kind == .humanInput && [.waiting, .blocked].contains($0.status) }
        lastUpdatedAt = nodes.map(\.updatedAt).max() ?? project.updatedAt

        let currentGate = nodes
            .filter { $0.kind == .gate && activeStatuses.contains($0.status) }
            .sorted { lhs, rhs in
                if lhs.status == .blocked { return rhs.status != .blocked }
                if rhs.status == .blocked { return false }
                return lhs.updatedAt > rhs.updatedAt
            }
            .first
        let blocker = nodes
            .filter { $0.status == .blocked }
            .sorted { $0.updatedAt > $1.updatedAt }
            .first

        if let current = currentGate ?? blocker {
            gateSummary = "\(current.title) · \(current.status.displayName)"
            gateSystemImage = current.status == .blocked ? "exclamationmark.triangle.fill" : "checkmark.shield"
            gateColor = current.status == .blocked ? .orange : current.status.displayColor
        } else {
            gateSummary = "No current gate or blocker"
            gateSystemImage = "checkmark.circle"
            gateColor = .secondary
        }
    }
}

struct ConstellationEdge: Equatable, Sendable {
    let sourceID: WorkMapNodeID
    let targetID: WorkMapNodeID
    let relationship: WorkMapRelationship
}

enum CrossProjectEdgeExtractor {
    static func edges(in projection: WorkMapProjection) -> [ConstellationEdge] {
        let nodesByID = Dictionary(uniqueKeysWithValues: projection.nodes.map { ($0.id, $0) })
        let projectsByID = Dictionary(
            uniqueKeysWithValues: projection.nodes
                .filter { $0.kind == .project }
                .map { ($0.projectID, $0) }
        )
        var seen: Set<String> = []

        return projection.edges
            .sorted { $0.id.rawValue < $1.id.rawValue }
            .compactMap { edge in
                guard let source = nodesByID[edge.sourceID],
                      let target = nodesByID[edge.targetID],
                      source.projectID != target.projectID,
                      let sourceProject = projectsByID[source.projectID],
                      let targetProject = projectsByID[target.projectID]
                else { return nil }

                let key = "\(sourceProject.id.rawValue)|\(targetProject.id.rawValue)|\(edge.relationship.rawValue)"
                guard seen.insert(key).inserted else { return nil }

                return ConstellationEdge(
                    sourceID: sourceProject.id,
                    targetID: targetProject.id,
                    relationship: edge.relationship
                )
            }
    }
}

private struct ConstellationEdgeEndpoints {
    let source: CGPoint
    let target: CGPoint
    let arrowLeft: CGPoint
    let arrowRight: CGPoint

    init(source sourceCentre: CGPoint, target targetCentre: CGPoint) {
        let deltaX = targetCentre.x - sourceCentre.x
        let deltaY = targetCentre.y - sourceCentre.y
        let length = max(hypot(deltaX, deltaY), 1)
        let unitX = deltaX / length
        let unitY = deltaY / length
        let cardClearance: CGFloat = 134
        let arrowLength: CGFloat = 10
        let arrowWidth: CGFloat = 5

        source = CGPoint(
            x: sourceCentre.x + unitX * cardClearance,
            y: sourceCentre.y + unitY * cardClearance
        )
        target = CGPoint(
            x: targetCentre.x - unitX * cardClearance,
            y: targetCentre.y - unitY * cardClearance
        )
        arrowLeft = CGPoint(
            x: target.x - unitX * arrowLength - unitY * arrowWidth,
            y: target.y - unitY * arrowLength + unitX * arrowWidth
        )
        arrowRight = CGPoint(
            x: target.x - unitX * arrowLength + unitY * arrowWidth,
            y: target.y - unitY * arrowLength - unitX * arrowWidth
        )
    }
}

private struct ConstellationTransform {
    let positions: [WorkMapPoint]
    let size: CGSize
    let viewport: WorkMapViewport

    func point(_ point: WorkMapPoint) -> CGPoint {
        CGPoint(
            x: size.width / 2 + (point.x - centre.x) * viewport.scale + viewport.offset.x,
            y: size.height / 2 + (point.y - centre.y) * viewport.scale + viewport.offset.y
        )
    }

    private var centre: WorkMapPoint {
        guard let first = positions.first else { return .init(x: 0, y: 0) }
        let xRange = positions.dropFirst().reduce((first.x, first.x)) { range, point in
            (min(range.0, point.x), max(range.1, point.x))
        }
        let yRange = positions.dropFirst().reduce((first.y, first.y)) { range, point in
            (min(range.0, point.y), max(range.1, point.y))
        }
        return WorkMapPoint(x: (xRange.0 + xRange.1) / 2, y: (yRange.0 + yRange.1) / 2)
    }
}

private extension WorkMapRelationship {
    var isWaitingRelationship: Bool {
        self == .waitsOn || self == .handsOffTo || self == .blocks
    }
}

extension WorkMapNodeStatus {
    var displayName: String {
        rawValue.prefix(1).uppercased() + rawValue.dropFirst()
    }

    var displayColor: Color {
        switch self {
        case .running, .passed: .green
        case .queued, .unknown: .secondary
        case .waiting: .blue
        case .blocked: .orange
        case .failed, .cancelled: .red
        case .completed: .secondary
        case .restricted: .purple
        }
    }
}
