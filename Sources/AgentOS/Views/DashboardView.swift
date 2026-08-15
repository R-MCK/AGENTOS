import SwiftUI

struct DashboardView: View {
    let store: AgentOSStore
    let navigate: (AppSection) -> Void

    private let columns = [GridItem(.adaptive(minimum: 220), spacing: 14)]

    private var openInboxItems: [InboxItem] {
        store.inboxItems.filter { !$0.isResolved }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                DashboardHeader()

                if let item = openInboxItems.first {
                    AttentionSummaryCard(item: item) {
                        navigate(.inbox)
                    }
                }

                SectionHeading("At a glance")

                LazyVGrid(columns: columns, spacing: 14) {
                    MetricCard(
                        title: "Active tasks",
                        value: "\(store.activeTaskCount)",
                        detail: "Runs currently moving through delivery",
                        systemImage: "bolt.fill",
                        tint: .blue
                    )
                    MetricCard(
                        title: "Ready for you",
                        value: "\(store.readyForHumanCount)",
                        detail: "Human-only transitions waiting for review",
                        systemImage: "person.crop.circle.badge.checkmark",
                        tint: .purple
                    )
                    MetricCard(
                        title: "Runners online",
                        value: "\(store.onlineRunnerCount)/\(store.runners.count)",
                        detail: "Compatible isolated execution capacity",
                        systemImage: "server.rack",
                        tint: .green
                    )
                }

                SectionHeading("Recent tasks", actionTitle: "View all") {
                    navigate(.tasks)
                }

                SurfaceCard {
                    VStack(spacing: 0) {
                        ForEach(Array(store.tasks.prefix(4).enumerated()), id: \.element.id) { index, task in
                            TaskSummaryRow(task: task)
                            if index < min(store.tasks.count, 4) - 1 {
                                Divider().padding(.leading, 40)
                            }
                        }
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 1_080, alignment: .leading)
        }
    }
}

private struct DashboardHeader: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Circle()
                    .fill(.blue)
                    .frame(width: 7, height: 7)
                Text("LOCAL PREVIEW")
                    .font(.caption2.weight(.semibold))
                    .tracking(0.6)
                    .foregroundStyle(.secondary)
            }

            Text("Control centre")
                .font(.largeTitle.weight(.semibold))

            Text("See what needs you, follow active delivery runs, and keep human-only gates explicit.")
                .font(.body)
                .foregroundStyle(.secondary)
        }
    }
}

private struct AttentionSummaryCard: View {
    let item: InboxItem
    let action: () -> Void

    var body: some View {
        SurfaceCard {
            HStack(alignment: .center, spacing: 16) {
                Image(systemName: item.kind.systemImage)
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(item.kind.displayColor)
                    .frame(width: 44, height: 44)
                    .background(item.kind.displayColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))

                VStack(alignment: .leading, spacing: 4) {
                    Text("NEEDS YOUR ATTENTION")
                        .font(.caption2.weight(.semibold))
                        .tracking(0.5)
                        .foregroundStyle(item.kind.displayColor)
                    Text(item.title)
                        .font(.headline)
                    Text(item.detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                    Text(item.taskTitle)
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }

                Spacer(minLength: 16)

                Button(action: action) {
                    Label("Review Inbox", systemImage: "arrow.right")
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
            }
        }
        .accessibilityElement(children: .contain)
    }
}

private struct TaskSummaryRow: View {
    let task: TaskRecord

    var body: some View {
        HStack(spacing: 12) {
            Circle()
                .fill(task.runState.displayColor)
                .frame(width: 8, height: 8)
                .frame(width: 20)

            VStack(alignment: .leading, spacing: 3) {
                Text(task.title)
                    .fontWeight(.medium)
                    .lineLimit(1)
                Text(task.projectName)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Spacer()

            StatusPill(text: task.runState.label, color: task.runState.displayColor)

            Text(task.updatedAt, style: .relative)
                .font(.caption)
                .foregroundStyle(.tertiary)
                .frame(width: 76, alignment: .trailing)
        }
        .padding(.vertical, 12)
    }
}
