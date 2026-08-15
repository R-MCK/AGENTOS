import SwiftUI

struct WorkMapStatusBanner: View {
    let store: WorkMapStore

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "eye")
                .foregroundStyle(.blue)

            Text(store.sourceLabel)
                .fontWeight(.semibold)

            Text("Read-only graph of confirmed preview state")
                .foregroundStyle(.secondary)

            Spacer()

            status
        }
        .font(.caption)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var status: some View {
        switch store.loadingState {
        case .idle:
            Label("Not loaded", systemImage: "circle")
                .foregroundStyle(.secondary)
        case .loading:
            Label("Loading", systemImage: "arrow.clockwise")
                .foregroundStyle(.secondary)
        case .loaded:
            Label("Confirmed", systemImage: "checkmark.circle.fill")
                .foregroundStyle(.green)
        case .failed:
            Label("Unavailable", systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(.orange)
        }
    }
}
