import SwiftUI

struct RunnersView: View {
    let runners: [RunnerRecord]
    private let columns = [GridItem(.adaptive(minimum: 270), spacing: 14)]

    var body: some View {
        ScrollView {
            LazyVGrid(columns: columns, spacing: 14) {
                ForEach(runners) { runner in
                    VStack(alignment: .leading, spacing: 14) {
                        HStack {
                            Image(systemName: "server.rack")
                                .font(.title2)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(runner.name).font(.headline)
                                Text(runner.location).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            StatusPill(text: runner.health.label, color: runner.health.displayColor)
                        }
                        Divider()
                        if let activeTaskTitle = runner.activeTaskTitle {
                            Label(activeTaskTitle, systemImage: "bolt.fill")
                                .lineLimit(1)
                        } else {
                            Label("Ready for a compatible task", systemImage: "checkmark.circle")
                                .foregroundStyle(.secondary)
                        }
                        Text(runner.profiles.joined(separator: "  •  "))
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                        Text("Last seen \(runner.lastSeenAt.formatted(.relative(presentation: .named)))")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
            }
            .padding(24)
        }
    }
}
