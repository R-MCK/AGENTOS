import SwiftUI

struct WorkMapStatusBanner: View {
    let store: WorkMapStore
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "eye")
                .foregroundStyle(.blue)

            Text(store.sourceLabel)
                .fontWeight(.semibold)

            Text("Read-only graph of confirmed preview state")
                .foregroundStyle(.secondary)

            Spacer()

            if let followedNode = store.followedNode {
                HStack(spacing: 6) {
                    Label("Following \(followedNode.title)", systemImage: "scope")
                        .foregroundStyle(.tint)
                    Button("Stop") { store.stopFollowing() }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Stop following \(followedNode.title)")
                }
                .accessibilityElement(children: .contain)
            }

            status
        }
        .font(.caption)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(reduceTransparency ? AnyShapeStyle(Color(nsColor: .windowBackgroundColor)) : AnyShapeStyle(.bar))
        .overlay(alignment: .bottom) {
            if contrast == .increased { Divider() }
        }
        .accessibilityElement(children: .contain)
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
        case .stale(let lastConfirmedAt):
            HStack(spacing: 8) {
                Label("Stale · \(lastConfirmedAt.formatted(date: .omitted, time: .shortened))", systemImage: "clock.badge.exclamationmark")
                    .foregroundStyle(.orange)
                retryButton
            }
        case .reconciling:
            HStack(spacing: 8) {
                Label("Sequence gap", systemImage: "arrow.triangle.2.circlepath")
                    .foregroundStyle(.orange)
                retryButton
            }
        case .layoutUnstable:
            Label("Layout paused", systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(.orange)
        case .failed:
            Label("Unavailable", systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(.orange)
        }
    }

    private var retryButton: some View {
        Button("Retry") {
            Task { await store.load() }
        }
        .buttonStyle(.borderless)
        .accessibilityHint("Loads a new confirmed snapshot")
    }
}
