import SwiftUI

struct WorkMapControls: View {
    let store: WorkMapStore
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast
    @FocusState private var searchFocused: Bool

    private let ranges: [(WorkMapTimeRange, String)] = [
        (.live, "Live"), (.hours24, "24h"), (.days7, "7d"), (.days30, "30d"), (.all, "All")
    ]

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 12) {
                Picker("Time range", selection: binding(\.timeRange)) {
                    ForEach(ranges, id: \.0) { range, title in Text(title).tag(range) }
                }
                .pickerStyle(.segmented)
                .frame(width: 290)

                TextField("Search Work Map", text: binding(\.query))
                    .textFieldStyle(.roundedBorder)
                    .frame(minWidth: 180, idealWidth: 230, maxWidth: 280)
                    .focused($searchFocused)

                filterMenu
                Spacer(minLength: 8)
                viewportControls
            }

            HStack(spacing: 14) {
                filterPicker("Project", keyPath: \.projectID, options: projectOptions)
                nodePicker("Task", kind: .taskRun, keyPath: \.taskID)
                nodePicker("Agent", kind: .agentAttempt, keyPath: \.agentID)
                nodePicker("Runner", kind: .runner, keyPath: \.runnerID)
                nodePicker("Gate", kind: .gate, keyPath: \.gateID)
                Spacer()
                Toggle("Completed", isOn: statusToggle(.completed))
                Toggle("Artifacts", isOn: kindToggle(.artifact))
                Toggle("Runners", isOn: kindToggle(.runner))
                Toggle("Human input", isOn: kindToggle(.humanInput))
            }
            .toggleStyle(.checkbox)
        }
        .controlSize(.small)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(usesSolidSurface ? Color(nsColor: .windowBackgroundColor) : Color.clear)
        .overlay {
            if contrast == .increased {
                Rectangle().stroke(Color.primary, lineWidth: 1)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .workMapCommand)) { note in
            if note.object as? String == WorkMapCommand.search.rawValue { searchFocused = true }
        }
    }

    private var filterMenu: some View {
        Menu {
            ForEach(WorkMapNodeStatus.allCases, id: \.self) { status in
                Toggle(status.displayName, isOn: statusToggle(status))
            }
            Divider()
            Button("Clear Filters", action: store.clearFilters)
                .disabled(!store.hasActiveFilters)
        } label: {
            Label("Status", systemImage: "line.3.horizontal.decrease.circle")
        }
    }

    private var viewportControls: some View {
        HStack(spacing: 8) {
            ControlGroup {
                Button { store.zoom(by: 0.9) } label: { Label("Zoom Out", systemImage: "minus.magnifyingglass") }
                    .help("Zoom out")
                Button { store.zoom(by: 1.1) } label: { Label("Zoom In", systemImage: "plus.magnifyingglass") }
                    .help("Zoom in")
            }
            .labelStyle(.iconOnly)
            Button { store.requestResetLayout() } label: {
                Label("Reset Layout", systemImage: "arrow.counterclockwise")
            }
            .disabled(!store.canResetLayout)
            .help("Restore the deterministic layout")
            Button { store.recenterViewport() } label: {
                Label("Recenter", systemImage: "scope")
            }
            .help("Recenter this scene")
        }
    }

    private var usesSolidSurface: Bool {
        WorkMapVisualStyle.surfaceRole(
            reduceTransparency: reduceTransparency,
            increasedContrast: contrast == .increased
        ) == .solidBordered
    }

    private var projectOptions: [(UUID, String)] {
        store.availableNodes(of: .project).map { ($0.projectID, $0.title) }
    }

    @ViewBuilder
    private func filterPicker<Value: Hashable>(
        _ title: String,
        keyPath: WritableKeyPath<WorkMapFilter, Value?>,
        options: [(Value, String)]
    ) -> some View {
        Picker(title, selection: binding(keyPath)) {
            Text("All \(title.lowercased())s").tag(nil as Value?)
            ForEach(options, id: \.0) { value, label in Text(label).tag(Optional(value)) }
        }
        .labelsHidden()
        .frame(maxWidth: 150)
        .accessibilityLabel(title)
    }

    @ViewBuilder
    private func nodePicker(
        _ title: String,
        kind: WorkMapNodeKind,
        keyPath: WritableKeyPath<WorkMapFilter, WorkMapNodeID?>
    ) -> some View {
        filterPicker(
            title,
            keyPath: keyPath,
            options: store.availableNodes(of: kind).map { ($0.id, $0.title) }
        )
    }

    private func binding<Value>(_ keyPath: WritableKeyPath<WorkMapFilter, Value>) -> Binding<Value> {
        Binding(
            get: { store.filter[keyPath: keyPath] },
            set: { value in
                var filter = store.filter
                filter[keyPath: keyPath] = value
                store.updateFilter(filter)
            }
        )
    }

    private func statusToggle(_ status: WorkMapNodeStatus) -> Binding<Bool> {
        Binding(
            get: { store.filter.statuses.contains(status) },
            set: { enabled in
                var filter = store.filter
                if enabled { filter.statuses.insert(status) } else { filter.statuses.remove(status) }
                store.updateFilter(filter)
            }
        )
    }

    private func kindToggle(_ kind: WorkMapNodeKind) -> Binding<Bool> {
        Binding(
            get: { store.filter.kinds.contains(kind) },
            set: { enabled in
                var filter = store.filter
                if enabled { filter.kinds.insert(kind) } else { filter.kinds.remove(kind) }
                store.updateFilter(filter)
            }
        )
    }
}
