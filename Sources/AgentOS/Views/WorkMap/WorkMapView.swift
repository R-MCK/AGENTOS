import SwiftUI

struct WorkMapView: View {
    @State private var store: WorkMapStore
    private let initialProjectID: WorkMapNodeID?

    init(arguments: [String] = ProcessInfo.processInfo.arguments) {
        let configuration = WorkMapPreviewLaunchConfiguration.resolve(arguments: arguments)
        _store = State(initialValue: WorkMapStore(
            repository: configuration.repository,
            preferences: configuration.preferences,
            sourceLabel: configuration.sourceLabel
        ))
        initialProjectID = configuration.initialProjectID
    }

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
                            projection: store.renderedProjection,
                            projectTitle: projectTitle(for: selectedNode)
                        ),
                        isPinned: store.layout.pinnedNodeIDs.contains(selectedNode.id),
                        isFollowing: store.followedNodeID == selectedNode.id,
                        canFollow: true,
                        canFocus: true,
                        canPin: true,
                        follow: { store.toggleFollowSelected() },
                        focus: {
                            if selectedNode.kind == .project && store.mode == .constellation {
                                store.focusProject(selectedNode.id)
                            } else {
                                store.focusSelectedSubgraph()
                            }
                        },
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
            if let initialProjectID {
                store.focusProject(initialProjectID)
            }
        }
        .onExitCommand {
            store.handleEscape()
        }
        .onKeyPress { press in
            guard press.modifiers.subtracting([.capsLock, .numericPad]).isEmpty else { return .ignored }
            switch press.key {
            case .upArrow: guard store.moveSelection(.up) else { return .ignored }
            case .downArrow: guard store.moveSelection(.down) else { return .ignored }
            case .leftArrow: guard store.moveSelection(.left) else { return .ignored }
            case .rightArrow: guard store.moveSelection(.right) else { return .ignored }
            case .space:
                guard store.selectedNodeID != nil else { return .ignored }
                store.focusSelectedSubgraph()
            case .return:
                guard let selectedNodeID = store.selectedNodeID else { return .ignored }
                store.select(selectedNodeID)
            default: return .ignored
            }
            return .handled
        }
        .toolbar {
            ToolbarItemGroup(placement: .secondaryAction) {
                Button("Search", systemImage: "magnifyingglass") { WorkMapCommandBus.post(.search) }
                    .keyboardShortcut("f", modifiers: [.command])
                Button("Zoom Out", systemImage: "minus.magnifyingglass") { store.zoom(by: 0.9) }
                    .keyboardShortcut("-", modifiers: [.command])
                Button("Zoom In", systemImage: "plus.magnifyingglass") { store.zoom(by: 1.1) }
                    .keyboardShortcut("+", modifiers: [.command])
                Button("Recenter", systemImage: "scope") { store.recenterViewport() }
                    .keyboardShortcut("0", modifiers: [.command])
                Button(store.isFollowing ? "Stop Following" : "Follow", systemImage: "location") {
                    store.toggleFollowSelected()
                }
                .disabled(store.selectedNodeID == nil)
                Button("Focus", systemImage: "viewfinder") { store.focusSelectedSubgraph() }
                    .disabled(store.selectedNodeID == nil)
                Button(store.layout.pinnedNodeIDs.contains(store.selectedNodeID ?? "") ? "Unpin" : "Pin", systemImage: "pin") {
                    guard let id = store.selectedNodeID else { return }
                    if store.layout.pinnedNodeIDs.contains(id) { store.unpin(id) } else { store.pin(id) }
                }
                .disabled(store.selectedNodeID == nil)
                Button("Reset Layout", systemImage: "arrow.counterclockwise") { store.requestResetLayout() }
                    .disabled(!store.canResetLayout)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .workMapCommand)) { note in
            guard let raw = note.object as? String, let command = WorkMapCommand(rawValue: raw) else { return }
            switch command {
            case .search: break
            case .clearFilters: store.clearFilters()
            case .zoomOut: store.zoom(by: 0.9)
            case .zoomIn: store.zoom(by: 1.1)
            case .recenter: store.recenterViewport()
            case .follow: store.toggleFollowSelected()
            case .focus: store.focusSelectedSubgraph()
            case .pin:
                guard let id = store.selectedNodeID else { return }
                if store.layout.pinnedNodeIDs.contains(id) { store.unpin(id) } else { store.pin(id) }
            case .reset: store.requestResetLayout()
            }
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
            Text("This removes saved positions for the current project and restores its canonical layout.")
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
        case .loaded, .stale, .reconciling, .layoutUnstable:
            if !store.hasConfiguredProjects {
                ContentUnavailableView {
                    Label("Add your first project", systemImage: "folder.badge.plus")
                } description: {
                    Text("Configure a project source to begin mapping agents, tasks, gates, and handoffs.")
                }
            } else if store.projection.nodes.isEmpty {
                ContentUnavailableView {
                    Label("No matching work", systemImage: "line.3.horizontal.decrease.circle")
                } description: {
                    Text("The current filters hide every confirmed node.")
                } actions: {
                    Button("Clear Filters", action: store.clearFilters)
                }
            } else {
                switch store.mode {
                case .constellation:
                    ProjectConstellationView(store: store)
                case .project:
                    ProjectWorkGraphView(store: store)
                }
            }
        }
    }

    private func projectTitle(for node: WorkMapNode) -> String {
        store.projection.nodes.first {
            $0.kind == .project && $0.projectID == node.projectID
        }?.title ?? "Unknown project"
    }
}

enum WorkMapCommand: String {
    case search, clearFilters, zoomOut, zoomIn, recenter, follow, focus, pin, reset
}

enum WorkMapCommandBus {
    static func post(_ command: WorkMapCommand) {
        NotificationCenter.default.post(name: .workMapCommand, object: command.rawValue)
    }
}

extension Notification.Name {
    static let workMapCommand = Notification.Name("AgentOS.WorkMap.Command")
}
