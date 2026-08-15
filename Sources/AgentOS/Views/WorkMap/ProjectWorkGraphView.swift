import SwiftUI

struct ProjectWorkGraphView: View {
    let store: WorkMapStore

    private var projectNode: WorkMapNode? {
        guard case .project(let projectNodeID) = store.mode else { return nil }
        return store.projection.nodes.first { $0.id == projectNodeID && $0.kind == .project }
    }

    private var visibleNodes: [WorkMapNode] {
        let positionedIDs = Set(store.layout.positions.keys)
        return store.projection.nodes
            .filter { positionedIDs.contains($0.id) }
            .sorted { $0.id.rawValue < $1.id.rawValue }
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
            let sceneSize = WorkGraphSceneGeometry.contentSize(
                positions: Array(store.layout.positions.values),
                viewportSize: proxy.size,
                scale: CGFloat(store.viewport.scale)
            )
            let transform = WorkGraphTransform(
                positions: Array(store.layout.positions.values),
                size: sceneSize,
                viewport: store.viewport
            )
            let displayPositions = Dictionary(uniqueKeysWithValues: store.layout.positions.map {
                ($0.key, transform.point($0.value))
            })

            ScrollView([.horizontal, .vertical]) {
                ZStack {
                    WorkGraphCanvas(
                        nodes: visibleNodes,
                        edges: visibleEdges,
                        positions: displayPositions,
                        gridOffset: transform.gridOffset,
                        gridScale: transform.scale,
                        nodeScale: transform.scale
                    )

                    ForEach(visibleNodes) { node in
                        if let position = displayPositions[node.id] {
                            WorkMapNodeView(
                                node: node,
                                projectTitle: projectTitle,
                                isSelected: store.selectedNodeID == node.id,
                                isPinned: store.layout.pinnedNodeIDs.contains(node.id),
                                select: { store.select(node.id) },
                                focus: nil
                            )
                            .scaleEffect(transform.scale)
                            .position(position)
                        }
                    }
                }
                .frame(width: sceneSize.width, height: sceneSize.height)
            }
            .defaultScrollAnchor(.center)
            .overlay(alignment: .topLeading) {
                projectHeader
                    .padding(16)
            }
            .overlay(alignment: .bottomLeading) {
                edgeLegend
                    .padding(16)
            }
        }
        .background(.background)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(projectTitle) focused work graph")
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
                Text("\(visibleNodes.count) nodes · \(visibleEdges.count) confirmed relationships")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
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
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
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
}
