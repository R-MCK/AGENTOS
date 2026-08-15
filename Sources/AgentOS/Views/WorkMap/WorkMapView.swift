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
                    WorkMapInspectorPlaceholder(
                        node: selectedNode,
                        focusProject: { store.focusProject(selectedNode.id) }
                    )
                        .frame(minWidth: 240, idealWidth: 280, maxWidth: 340, maxHeight: .infinity)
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
            case .project(let projectID):
                FocusedProjectPlaceholder(
                    project: store.projection.nodes.first { $0.id == projectID },
                    clearFocus: store.clearFocus
                )
            }
        }
    }
}

private struct FocusedProjectPlaceholder: View {
    let project: WorkMapNode?
    let clearFocus: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "scope")
                .font(.system(size: 36, weight: .medium))
                .foregroundStyle(.secondary)

            Text(project?.title ?? "Focused project")
                .font(.title2.weight(.semibold))

            Text("Project focus is active. The detailed task and agent graph arrives in the next Work Map slice.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
                .frame(maxWidth: 420)

            Button {
                clearFocus()
            } label: {
                Label("Back to constellation", systemImage: "arrow.backward")
            }
            .buttonStyle(.borderedProminent)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
    }
}

private struct WorkMapInspectorPlaceholder: View {
    let node: WorkMapNode
    let focusProject: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Selection")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(node.title)
                    .font(.title3.weight(.semibold))
                Text(node.subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }

            Divider()

            LabeledContent("Type", value: node.kind.displayName)
            LabeledContent("Status") {
                Label(node.status.displayName, systemImage: node.status.systemImage)
                    .foregroundStyle(node.status.displayColor)
            }
            LabeledContent("Last confirmed") {
                Text(node.updatedAt, style: .relative)
            }

            if node.kind == .project {
                Button {
                    focusProject()
                } label: {
                    Label("Focus Project", systemImage: "scope")
                }
                .keyboardShortcut(.return, modifiers: [.command])
                .help("Focus project (⌘↩)")
            }

            Spacer()

            Label("Read-only local preview", systemImage: "lock")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(18)
        .background(.bar)
        .accessibilityElement(children: .contain)
    }
}

private extension WorkMapNodeKind {
    var displayName: String {
        switch self {
        case .project: "Project"
        case .taskRun: "Task run"
        case .agentAttempt: "Agent attempt"
        case .gate: "Gate"
        case .artifact: "Artifact"
        case .runner: "Runner"
        case .humanInput: "Human input"
        case .historyGroup: "History group"
        case .overflowGroup: "Overflow group"
        }
    }
}

private extension WorkMapNodeStatus {
    var systemImage: String {
        switch self {
        case .running: "play.circle.fill"
        case .queued: "clock"
        case .waiting: "pause.circle.fill"
        case .blocked: "exclamationmark.triangle.fill"
        case .passed, .completed: "checkmark.circle.fill"
        case .failed, .cancelled: "xmark.circle.fill"
        case .unknown: "questionmark.circle"
        case .restricted: "lock.fill"
        }
    }
}
