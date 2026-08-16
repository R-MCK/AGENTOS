import SwiftUI

struct WorkMapView: View {
    @State private var store = WorkMapStore(repository: PreviewWorkMapRepository())

    var body: some View {
        VStack(spacing: 0) {
            WorkMapStatusBanner(store: store)
            WorkMapControls(store: store)
            Divider()

            HSplitView {
                graphContent
                    .frame(minWidth: 560, maxWidth: .infinity, maxHeight: .infinity)

                if let selectedNode = store.selectedNode {
                    WorkMapInspector(
                        content: WorkMapInspectorContent(
                            node: selectedNode,
                            projection: store.projection,
                            projectTitle: projectTitle(for: selectedNode)
                        ),
                        isPinned: store.layout.pinnedNodeIDs.contains(selectedNode.id),
                        canFollow: false,
                        canFocus: selectedNode.kind == .project && store.mode == .constellation,
                        canPin: store.mode != .constellation,
                        follow: {},
                        focus: { store.focusProject(selectedNode.id) },
                        togglePin: {
                            if store.layout.pinnedNodeIDs.contains(selectedNode.id) {
                                store.unpin(selectedNode.id)
                            } else {
                                store.pin(selectedNode.id)
                            }
                        },
                        resetLayout: store.requestResetLayout
                    )
                    .frame(minWidth: 280, idealWidth: 320, maxWidth: 380, maxHeight: .infinity)
                }
            }
        }
        .task {
            guard store.loadingState == .idle else { return }
            await store.load()
        }
        .onExitCommand {
            store.clearFocus()
        }
        .confirmationDialog(
            "Reset pinned positions?",
            isPresented: Binding(
                get: { store.isResetConfirmationPresented },
                set: { if !$0 { store.cancelResetLayout() } }
            )
        ) {
            Button("Reset Project Pins", role: .destructive) {
                store.confirmResetLayout()
            }
            Button("Cancel", role: .cancel) {
                store.cancelResetLayout()
            }
        } message: {
            Text("This removes saved positions for the focused project and restores its canonical layout.")
        }
    }

    @ViewBuilder
    private var graphContent: some View {
        switch store.loadingState {
        case .idle, .loading:
            ContentUnavailableView {
                Label("Loading Work Map", systemImage: "point.3.connected.trianglepath.dotted")
            } description: {
                Text("Building the local constellation from confirmed preview records.")
            }
        case .failed(let message):
            ContentUnavailableView {
                Label("Work Map unavailable", systemImage: "exclamationmark.triangle")
            } description: {
                Text(message)
            } actions: {
                Button("Retry") {
                    Task { await store.load() }
                }
            }
        case .loaded:
            switch store.mode {
            case .constellation:
                ProjectConstellationView(store: store)
            case .project:
                ProjectWorkGraphView(store: store)
            }
        }
    }

    private func projectTitle(for node: WorkMapNode) -> String {
        store.projection.nodes.first {
            $0.kind == .project && $0.projectID == node.projectID
        }?.title ?? "Unknown project"
    }
}
