import SwiftUI

struct WorkMapControls: View {
    let store: WorkMapStore

    private let ranges: [(WorkMapTimeRange, String)] = [
        (.live, "Live"),
        (.hours24, "24h"),
        (.days7, "7d"),
        (.days30, "30d"),
        (.all, "All")
    ]

    private var timeRange: Binding<WorkMapTimeRange> {
        Binding(
            get: { store.filter.timeRange },
            set: { value in
                var filter = store.filter
                filter.timeRange = value
                store.updateFilter(filter)
            }
        )
    }

    private var query: Binding<String> {
        Binding(
            get: { store.filter.query },
            set: { value in
                var filter = store.filter
                filter.query = value
                store.updateFilter(filter)
            }
        )
    }

    var body: some View {
        HStack(spacing: 12) {
            Picker("Time range", selection: timeRange) {
                ForEach(ranges, id: \.0) { range, title in
                    Text(title).tag(range)
                }
            }
            .pickerStyle(.segmented)
            .frame(width: 290)

            TextField("Search Work Map", text: query)
                .textFieldStyle(.roundedBorder)
                .frame(minWidth: 180, idealWidth: 230, maxWidth: 280)

            Spacer(minLength: 8)

            ControlGroup {
                Button {
                    store.zoom(by: 0.9)
                } label: {
                    Label("Zoom Out", systemImage: "minus.magnifyingglass")
                }
                .help("Zoom out")

                Button {
                    store.zoom(by: 1.1)
                } label: {
                    Label("Zoom In", systemImage: "plus.magnifyingglass")
                }
                .help("Zoom in")
            }
            .labelStyle(.iconOnly)

            Button {
                store.requestResetLayout()
            } label: {
                Label("Reset Layout", systemImage: "arrow.counterclockwise")
            }
            .disabled(!store.canResetLayout)
            .help("Restore the deterministic layout")
        }
        .controlSize(.small)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }
}
