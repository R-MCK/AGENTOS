import SwiftUI

struct ProjectConstellationView: View {
    let store: WorkMapStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast
    @FocusState private var focusedNodeID: WorkMapNodeID?
    @State private var panOrigin: WorkMapViewport?
    @State private var magnificationOrigin: WorkMapViewport?
    @State private var pointerAnchor = WorkMapPoint(x: 0, y: 0)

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
                size: geometry.size,
                viewport: store.viewport,
                sceneCentre: store.layoutCentre
            )

            ZStack(alignment: .topLeading) {
                Color.clear
                    .contentShape(Rectangle())
                    .gesture(backgroundPanGesture)
                    .simultaneousGesture(backgroundZoomGesture)
                Canvas { context, _ in
                    for edge in crossProjectEdges {
                        guard let source = store.layout.positions[edge.sourceID],
                              let target = store.layout.positions[edge.targetID]
                        else { continue }

                        guard let connector = ConstellationConnectorGeometry.segment(
                            sourceCentre: transform.point(source),
                            targetCentre: transform.point(target),
                            sourceSize: ProjectCardGeometry.size,
                            targetSize: ProjectCardGeometry.size
                        ) else { continue }
                        var path = Path()
                        path.move(to: connector.source)
                        path.addLine(to: connector.target)
                        context.stroke(
                            path,
                            with: .color(.secondary.opacity(0.55)),
                            style: StrokeStyle(
                                lineWidth: 1.5,
                                dash: edge.relationship.isWaitingRelationship ? [6, 5] : []
                            )
                        )

                        let arrow = ConstellationArrowhead(segment: connector)
                        var arrowhead = Path()
                        arrowhead.move(to: connector.target)
                        arrowhead.addLine(to: arrow.left)
                        arrowhead.addLine(to: arrow.right)
                        arrowhead.closeSubpath()
                        context.fill(arrowhead, with: .color(.secondary.opacity(0.72)))
                    }
                }
                .allowsHitTesting(WorkMapLayerInteraction.connectorAllowsHitTesting)
                .accessibilityHidden(true)

                ForEach(projectNodes) { project in
                    if let position = store.layout.positions[project.id] {
                        ProjectClusterButton(
                            project: project,
                            nodes: store.projection.nodes.filter { $0.projectID == project.projectID },
                            keyboardFocus: $focusedNodeID,
                            relationshipSummaries: ProjectRelationshipAccessibility.summaries(
                                for: project.id,
                                edges: crossProjectEdges,
                                projects: projectNodes
                            ),
                            isSelected: store.selectedNodeID == project.id,
                            isPinned: store.layout.pinnedNodeIDs.contains(project.id),
                            select: { store.select(project.id) },
                            focus: { store.focusProject(project.id) },
                            beginDrag: { store.beginDrag(project.id) },
                            updateDrag: { value in
                                store.updateDrag(project.id, translation: sceneTranslation(value.translation))
                            },
                            endDrag: { value in
                                store.endDrag(
                                    project.id,
                                    translation: sceneTranslation(value.translation),
                                    predictedEndTranslation: sceneTranslation(value.predictedEndTranslation),
                                    reduceMotion: reduceMotion
                                )
                            },
                            togglePin: {
                                if store.layout.pinnedNodeIDs.contains(project.id) {
                                    store.unpin(project.id)
                                } else {
                                    store.pin(project.id)
                                }
                            },
                            reduceTransparency: reduceTransparency,
                            increasedContrast: contrast == .increased
                        )
                        .position(transform.point(position))
                        .opacity(WorkMapVisualStyle.nodeEmphasis(for: project.status).opacity)
                    }
                }

                Label("Confirmed relationships only", systemImage: "point.3.connected.trianglepath.dotted")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(12)
            }
            .onContinuousHover { phase in
                if case .active(let point) = phase {
                    pointerAnchor = WorkMapPoint(x: point.x - geometry.size.width / 2, y: point.y - geometry.size.height / 2)
                }
            }
            .workMapScrollWheel { delta, location in
                pointerAnchor = WorkMapPoint(x: location.x - geometry.size.width / 2, y: location.y - geometry.size.height / 2)
                store.zoom(by: exp(-Double(delta.height) * 0.012), anchoredAt: pointerAnchor)
            }
            .onAppear { store.setReduceMotion(reduceMotion) }
            .onChange(of: reduceMotion) { _, value in store.setReduceMotion(value) }
        }
        .background(.background)
        .onChange(of: focusedNodeID) { _, nodeID in
            store.establishKeyboardFocus(nodeID)
        }
        .onChange(of: store.keyboardFocusedNodeID) { _, nodeID in
            guard nodeID == nil || projectNodes.contains(where: { $0.id == nodeID }) else { return }
            focusedNodeID = nodeID
        }
        .onAppear {
            if let nodeID = store.keyboardFocusedNodeID,
               projectNodes.contains(where: { $0.id == nodeID }) {
                focusedNodeID = nodeID
            }
        }
    }

    private func sceneTranslation(_ translation: CGSize) -> WorkMapPoint {
        WorkMapPoint(
            x: translation.width / store.viewport.scale,
            y: translation.height / store.viewport.scale
        )
    }

    private var backgroundPanGesture: some Gesture {
        DragGesture(minimumDistance: WorkMapGestureClassifier.dragThreshold)
            .onChanged { value in
                if panOrigin == nil { panOrigin = store.viewport }
                guard let panOrigin else { return }
                store.setViewport(WorkMapViewportTransform.pan(
                    panOrigin,
                    by: WorkMapPoint(x: value.translation.width, y: value.translation.height)
                ))
            }
            .onEnded { _ in panOrigin = nil }
    }

    private var backgroundZoomGesture: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                if magnificationOrigin == nil { magnificationOrigin = store.viewport }
                guard let magnificationOrigin else { return }
                store.setViewport(WorkMapViewportTransform.zoom(
                    magnificationOrigin,
                    by: value.magnification,
                    anchoredAt: pointerAnchor
                ))
            }
            .onEnded { _ in magnificationOrigin = nil }
    }
}

enum WorkMapLayerInteraction {
    static let connectorAllowsHitTesting = false
}

private struct ProjectClusterButton: View {
    let project: WorkMapNode
    let nodes: [WorkMapNode]
    let keyboardFocus: FocusState<WorkMapNodeID?>.Binding
    let relationshipSummaries: [String]
    let isSelected: Bool
    let isPinned: Bool
    let select: () -> Void
    let focus: () -> Void
    let beginDrag: () -> Void
    let updateDrag: (DragGesture.Value) -> Void
    let endDrag: (DragGesture.Value) -> Void
    let togglePin: () -> Void
    let reduceTransparency: Bool
    let increasedContrast: Bool

    private var summary: ProjectSummary {
        ProjectSummary(project: project, nodes: nodes)
    }

    private var isKeyboardFocused: Bool { keyboardFocus.wrappedValue == project.id }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "folder.fill")
                        .font(.title3)
                        .foregroundStyle(WorkMapVisualStyle.nodeRole(for: project.status).color)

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

                    if isPinned {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Pinned")
                    }

                    Text(project.status.displayName)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(WorkMapVisualStyle.nodeRole(for: project.status).color)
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
        .frame(
            width: ProjectCardGeometry.size.width,
            height: ProjectCardGeometry.size.height,
            alignment: .topLeading
        )
        .background(
            usesSolidSurface ? AnyShapeStyle(Color(nsColor: .controlBackgroundColor)) : AnyShapeStyle(.regularMaterial),
            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
        )
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(
                    isSelected || isKeyboardFocused ? Color.accentColor : Color.secondary.opacity(0.22),
                    lineWidth: isSelected || isKeyboardFocused ? 2 : (increasedContrast ? 2 : 1)
                )
        }
        .overlay {
            if isKeyboardFocused {
                RoundedRectangle(cornerRadius: 17, style: .continuous)
                    .stroke(Color.accentColor.opacity(0.75), lineWidth: 1)
                    .padding(-4)
            }
        }
        .shadow(color: .black.opacity(0.1), radius: 8, y: 3)
        .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .workMapNodeGesture(
            select: select,
            focus: focus,
            beginDrag: beginDrag,
            updateDrag: updateDrag,
            endDrag: endDrag
        )
        .contextMenu {
            Button("Inspect", systemImage: "sidebar.right", action: select)
            Button("Focus", systemImage: "viewfinder", action: focus)
            Button(isPinned ? "Unpin Position" : "Pin Position", systemImage: isPinned ? "pin.slash" : "pin") {
                togglePin()
            }
        }
        .focusable()
        .focused(keyboardFocus, equals: project.id)
        .onKeyPress { press in
            guard let action = ProjectCardKeyboardIntent.action(
                for: press.key,
                modifiers: press.modifiers
            ) else {
                return .ignored
            }
            switch action {
            case .select:
                select()
            case .focus:
                focus()
            }
            return .handled
        }
        .help("Click to inspect; double-click to focus")
        .accessibilityLabel(accessibilitySummary)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction {
            select()
        }
        .accessibilityAction(named: "Focus Project") {
            focus()
        }
        .accessibilityAction(named: isPinned ? "Unpin Position" : "Pin Position") {
            togglePin()
        }
    }

    private var accessibilitySummary: String {
        let metrics = "\(summary.activeTasks) active tasks, \(summary.activeAgents) active agents, " +
            "\(summary.waitingAgents) waiting agents, \(summary.pendingHumans) pending human decisions"
        let relationships = relationshipSummaries.isEmpty
            ? ""
            : ", \(relationshipSummaries.joined(separator: ", "))"
        return "Project, \(project.title), \(project.status.displayName), \(metrics)\(relationships)"
    }

    private var usesSolidSurface: Bool {
        WorkMapVisualStyle.surfaceRole(
            reduceTransparency: reduceTransparency,
            increasedContrast: increasedContrast
        ) == .solidBordered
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
            gateColor = WorkMapVisualStyle.nodeRole(for: current.status).color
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

enum ProjectCardKeyboardAction: Equatable, Sendable {
    case select
    case focus
}

enum ProjectCardKeyboardIntent {
    private static let benignModifiers: EventModifiers = [.capsLock, .numericPad]

    static func action(
        for key: KeyEquivalent,
        modifiers: EventModifiers,
        canFocus: Bool = true
    ) -> ProjectCardKeyboardAction? {
        let meaningfulModifiers = modifiers.subtracting(benignModifiers)
        guard meaningfulModifiers.isEmpty else { return nil }

        if key == .return { return .select }
        if key == .space, canFocus { return .focus }
        return nil
    }
}

enum ProjectRelationshipAccessibility {
    static func summaries(
        for projectID: WorkMapNodeID,
        edges: [ConstellationEdge],
        projects: [WorkMapNode]
    ) -> [String] {
        let titles = Dictionary(
            uniqueKeysWithValues: projects
                .filter { $0.kind == .project }
                .map { ($0.id, $0.title) }
        )

        return edges.compactMap { edge in
            if edge.sourceID == projectID, let targetTitle = titles[edge.targetID] {
                return "Outgoing \(edge.relationship.accessibilityName) to \(targetTitle)"
            }
            if edge.targetID == projectID, let sourceTitle = titles[edge.sourceID] {
                return "Incoming \(edge.relationship.accessibilityName) from \(sourceTitle)"
            }
            return nil
        }
    }
}

enum ProjectCardGeometry {
    static let size = CGSize(
        width: WorkMapNodeDimensions.constellationProjectSize.width,
        height: WorkMapNodeDimensions.constellationProjectSize.height
    )
}

struct ConstellationConnectorSegment: Equatable {
    let source: CGPoint
    let target: CGPoint
}

enum ConstellationConnectorGeometry {
    private static let minimumVisibleLength: CGFloat = 12

    static func segment(
        sourceCentre: CGPoint,
        targetCentre: CGPoint,
        sourceSize: CGSize,
        targetSize: CGSize
    ) -> ConstellationConnectorSegment? {
        guard sourceCentre.x.isFinite,
              sourceCentre.y.isFinite,
              targetCentre.x.isFinite,
              targetCentre.y.isFinite,
              sourceSize.width > 0,
              sourceSize.height > 0,
              targetSize.width > 0,
              targetSize.height > 0
        else { return nil }

        let deltaX = targetCentre.x - sourceCentre.x
        let deltaY = targetCentre.y - sourceCentre.y
        let length = hypot(deltaX, deltaY)
        guard length.isFinite, length > 0 else { return nil }

        let unitX = deltaX / length
        let unitY = deltaY / length
        let sourceInset = rayRectangleIntersectionDistance(unitX: unitX, unitY: unitY, size: sourceSize)
        let targetInset = rayRectangleIntersectionDistance(unitX: -unitX, unitY: -unitY, size: targetSize)
        let visibleLength = length - sourceInset - targetInset
        guard sourceInset.isFinite,
              targetInset.isFinite,
              visibleLength >= minimumVisibleLength
        else { return nil }

        return ConstellationConnectorSegment(
            source: CGPoint(
                x: sourceCentre.x + unitX * sourceInset,
                y: sourceCentre.y + unitY * sourceInset
            ),
            target: CGPoint(
                x: targetCentre.x - unitX * targetInset,
                y: targetCentre.y - unitY * targetInset
            )
        )
    }

    private static func rayRectangleIntersectionDistance(
        unitX: CGFloat,
        unitY: CGFloat,
        size: CGSize
    ) -> CGFloat {
        let xDistance = abs(unitX) > .ulpOfOne ? size.width / 2 / abs(unitX) : .infinity
        let yDistance = abs(unitY) > .ulpOfOne ? size.height / 2 / abs(unitY) : .infinity
        return min(xDistance, yDistance)
    }
}

private struct ConstellationArrowhead {
    let left: CGPoint
    let right: CGPoint

    init(segment: ConstellationConnectorSegment) {
        let deltaX = segment.target.x - segment.source.x
        let deltaY = segment.target.y - segment.source.y
        let length = max(hypot(deltaX, deltaY), 1)
        let unitX = deltaX / length
        let unitY = deltaY / length
        let arrowLength: CGFloat = 10
        let arrowWidth: CGFloat = 5

        left = CGPoint(
            x: segment.target.x - unitX * arrowLength - unitY * arrowWidth,
            y: segment.target.y - unitY * arrowLength + unitX * arrowWidth
        )
        right = CGPoint(
            x: segment.target.x - unitX * arrowLength + unitY * arrowWidth,
            y: segment.target.y - unitY * arrowLength - unitX * arrowWidth
        )
    }
}

private struct ConstellationTransform {
    let size: CGSize
    let viewport: WorkMapViewport
    let sceneCentre: WorkMapPoint

    func point(_ point: WorkMapPoint) -> CGPoint {
        CGPoint(
            x: size.width / 2 + (point.x - sceneCentre.x) * viewport.scale + viewport.offset.x,
            y: size.height / 2 + (point.y - sceneCentre.y) * viewport.scale + viewport.offset.y
        )
    }
}

private extension WorkMapRelationship {
    var accessibilityName: String {
        switch self {
        case .contains: "containment"
        case .executes: "execution"
        case .delegatesTo: "delegation"
        case .evaluates: "evaluation"
        case .produces: "output"
        case .blocks: "blocker"
        case .waitsOn: "dependency"
        case .handsOffTo: "handoff"
        }
    }

    var isWaitingRelationship: Bool {
        self == .waitsOn || self == .handsOffTo || self == .blocks
    }
}

extension WorkMapNodeStatus {
    var displayName: String {
        rawValue.prefix(1).uppercased() + rawValue.dropFirst()
    }

}
