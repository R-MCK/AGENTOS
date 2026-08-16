import SwiftUI

struct ProjectWorkGraphView: View {
    let store: WorkMapStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast
    @State private var panOrigin: WorkMapViewport?
    @State private var magnificationOrigin: WorkMapViewport?
    @State private var pointerAnchor = WorkMapPoint(x: 0, y: 0)
    @State private var framedProjectID: WorkMapNodeID?
    @FocusState private var focusedNodeID: WorkMapNodeID?

    private var projectNode: WorkMapNode? {
        guard case .project(let projectNodeID) = store.mode else { return nil }
        return store.projection.nodes.first { $0.id == projectNodeID && $0.kind == .project }
    }

    private var visibleNodes: [WorkMapNode] {
        let positionedIDs = Set(store.layout.positions.keys)
        let localIDs = store.locallyVisibleNodeIDs
        return store.projection.nodes
            .filter { positionedIDs.contains($0.id) && (localIDs == nil || localIDs!.contains($0.id)) }
    }

    private var visibleEdges: [WorkMapEdge] {
        let visibleIDs = Set(visibleNodes.map(\.id))
        return store.projection.edges.filter {
            visibleIDs.contains($0.sourceID) && visibleIDs.contains($0.targetID)
        }
    }

    private var projectTitle: String {
        projectNode?.title ?? "Focused project"
    }

    var body: some View {
        GeometryReader { proxy in
            let sceneSize = proxy.size
            let transform = WorkGraphTransform(
                size: sceneSize,
                viewport: store.viewport,
                sceneCentre: store.layoutCentre
            )
            let displayPositions = Dictionary(uniqueKeysWithValues: store.layout.positions.map {
                ($0.key, transform.point($0.value))
            })

            ZStack {
                    Color.clear
                        .contentShape(Rectangle())
                        .gesture(backgroundPanGesture)
                        .simultaneousGesture(backgroundZoomGesture)

                    WorkGraphCanvas(
                        nodes: visibleNodes,
                        edges: visibleEdges,
                        positions: displayPositions,
                        gridOffset: transform.gridOffset,
                        gridScale: transform.scale,
                        nodeScale: transform.scale
                    )
                    .allowsHitTesting(WorkMapLayerInteraction.connectorAllowsHitTesting)

                    ForEach(visibleNodes) { node in
                        if let position = displayPositions[node.id] {
                            WorkMapNodeView(
                                node: node,
                                projectTitle: projectTitle,
                                keyboardFocus: $focusedNodeID,
                                isSelected: store.selectedNodeID == node.id,
                                isPinned: store.layout.pinnedNodeIDs.contains(node.id),
                                select: { store.select(node.id) },
                                focus: {
                                    store.select(node.id)
                                    store.focusSelectedSubgraph()
                                },
                                beginDrag: { store.beginDrag(node.id) },
                                updateDrag: { value in
                                    store.updateDrag(
                                        node.id,
                                        translation: sceneTranslation(value.translation)
                                    )
                                },
                                endDrag: { value in
                                    store.endDrag(
                                        node.id,
                                        translation: sceneTranslation(value.translation),
                                        predictedEndTranslation: sceneTranslation(value.predictedEndTranslation),
                                        reduceMotion: reduceMotion
                                    )
                                },
                                togglePin: {
                                    if store.layout.pinnedNodeIDs.contains(node.id) {
                                        store.unpin(node.id)
                                    } else {
                                        store.pin(node.id)
                                    }
                                }
                            )
                            .scaleEffect(transform.scale)
                            .position(position)
                        }
                    }
            }
            .frame(width: sceneSize.width, height: sceneSize.height)
            .clipped()
            .onAppear { store.setReduceMotion(reduceMotion) }
            .onChange(of: reduceMotion) { _, value in store.setReduceMotion(value) }
            .onContinuousHover { phase in
                if case .active(let location) = phase {
                    pointerAnchor = centeredAnchor(location, in: sceneSize)
                }
            }
            .workMapScrollWheel { delta, location in
                pointerAnchor = centeredAnchor(location, in: sceneSize)
                let factor = exp(-Double(delta.height) * 0.012)
                store.zoom(by: factor, anchoredAt: pointerAnchor)
            }
            .overlay(alignment: .topLeading) {
                projectHeader
                    .padding(16)
            }
            .overlay(alignment: .bottomLeading) {
                edgeLegend
                    .padding(16)
            }
            .onAppear {
                frameInitialProjectIfNeeded(in: sceneSize)
            }
            .onChange(of: projectNode?.id) { _, _ in
                frameInitialProjectIfNeeded(in: sceneSize)
            }
        }
        .background(.background)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(projectTitle) focused work graph")
        .onChange(of: focusedNodeID) { _, nodeID in
            store.establishKeyboardFocus(nodeID)
        }
        .onChange(of: store.keyboardFocusedNodeID) { _, nodeID in
            guard nodeID == nil || visibleNodes.contains(where: { $0.id == nodeID }) else { return }
            focusedNodeID = nodeID
        }
        .onAppear {
            if let nodeID = store.keyboardFocusedNodeID,
               visibleNodes.contains(where: { $0.id == nodeID }) {
                focusedNodeID = nodeID
            }
        }
    }

    private func frameInitialProjectIfNeeded(in size: CGSize) {
        guard let projectNode, framedProjectID != projectNode.id else { return }
        guard !store.hasSavedViewportForCurrentScene else {
            framedProjectID = projectNode.id
            return
        }
        let viewport = WorkGraphInitialFraming.viewport(
            nodes: visibleNodes,
            positions: store.layout.positions,
            sceneCentre: store.layoutCentre,
            availableSize: WorkMapSize(width: Double(size.width), height: Double(size.height)),
            insets: .focusedGraph
        )
        store.setViewport(viewport)
        framedProjectID = projectNode.id
    }

    private var backgroundPanGesture: some Gesture {
        DragGesture(minimumDistance: WorkMapGestureClassifier.dragThreshold)
            .onChanged { value in
                if panOrigin == nil { panOrigin = store.viewport }
                guard let panOrigin else { return }
                store.setViewport(
                    WorkMapViewportTransform.pan(
                        panOrigin,
                        by: WorkMapPoint(x: value.translation.width, y: value.translation.height)
                    )
                )
            }
            .onEnded { _ in panOrigin = nil }
    }

    private var backgroundZoomGesture: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                if magnificationOrigin == nil { magnificationOrigin = store.viewport }
                guard let magnificationOrigin else { return }
                store.setViewport(
                    WorkMapViewportTransform.zoom(
                        magnificationOrigin,
                        by: value.magnification,
                        anchoredAt: pointerAnchor
                    )
                )
            }
            .onEnded { _ in magnificationOrigin = nil }
    }

    private func sceneTranslation(_ translation: CGSize) -> WorkMapPoint {
        WorkMapPoint(
            x: translation.width / store.viewport.scale,
            y: translation.height / store.viewport.scale
        )
    }

    private func centeredAnchor(_ point: CGPoint, in size: CGSize) -> WorkMapPoint {
        WorkMapPoint(x: point.x - size.width / 2, y: point.y - size.height / 2)
    }

    private var projectHeader: some View {
        HStack(spacing: 12) {
            Button {
                store.clearFocus()
            } label: {
                Label("All Projects", systemImage: "chevron.backward")
            }
            .buttonStyle(.bordered)
            .help("Return to the project constellation")

            Divider()
                .frame(height: 26)

            VStack(alignment: .leading, spacing: 2) {
                Text(projectTitle)
                    .font(.headline)
                if let title = store.localFocusTitle {
                    HStack(spacing: 8) {
                        Text("Focused on \(title)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.tint)
                        Button("Show Full Project") { store.showFullProject() }
                            .buttonStyle(.link)
                            .controlSize(.small)
                    }
                }
                if let expanded = store.projection.expandedGroup {
                    HStack(spacing: 8) {
                        Label("Expanded \(expanded.title)", systemImage: "rectangle.expand.vertical")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.tint)
                        Button("Show Full Project") { store.showFullProject() }
                            .buttonStyle(.link)
                            .controlSize(.small)
                    }
                    .accessibilityElement(children: .combine)
                }
                Text("\(visibleNodes.count) nodes · \(visibleEdges.count) confirmed relationships")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(10)
        .background(
            usesSolidSurface ? AnyShapeStyle(Color(nsColor: .controlBackgroundColor)) : AnyShapeStyle(.regularMaterial),
            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
        )
        .overlay {
            if contrast == .increased {
                RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(.primary, lineWidth: 1)
            }
        }
    }

    private var edgeLegend: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 14) { edgeLegendItems }
            VStack(alignment: .leading, spacing: 5) { edgeLegendItems }
        }
        .font(.caption2)
        .foregroundStyle(.secondary)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(
            usesSolidSurface ? AnyShapeStyle(Color(nsColor: .controlBackgroundColor)) : AnyShapeStyle(.regularMaterial),
            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
        )
        .overlay {
            if contrast == .increased {
                RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(.primary, lineWidth: 1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Edge legend: solid lines are confirmed flow, dot-dash lines are policy or evidence, dashed lines are waits or blocks, faded lines are completed history")
    }

    @ViewBuilder
    private var edgeLegendItems: some View {
        Label("Confirmed flow", systemImage: "arrow.right")
        Label("Policy or evidence · —", systemImage: "checkmark.shield")
        Label("Wait or block – –", systemImage: "hourglass")
        Label("Completed history", systemImage: "clock.arrow.circlepath")
    }

    private var usesSolidSurface: Bool {
        WorkMapVisualStyle.surfaceRole(
            reduceTransparency: reduceTransparency,
            increasedContrast: contrast == .increased
        ) == .solidBordered
    }
}
