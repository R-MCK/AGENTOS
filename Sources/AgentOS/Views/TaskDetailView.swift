import SwiftUI

struct TaskDetailView: View {
    let task: TaskRecord

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(task.title)
                            .font(.largeTitle.weight(.semibold))
                        Spacer()
                        StatusPill(text: task.runState.label, color: task.runState.displayColor)
                    }
                    Text(task.projectName)
                        .font(.title3)
                        .foregroundStyle(.secondary)
                    Text(task.summary)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                RunLifecycleView(state: task.runState)

                if let pullRequestNumber = task.pullRequestNumber {
                    PullRequestHandoffCard(number: pullRequestNumber)
                }

                DetailSection(title: "Success criteria") {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(task.definitionOfDone, id: \.self) { requirement in
                            Label(requirement, systemImage: "circle")
                                .foregroundStyle(.primary)
                        }
                    }
                }

                DetailSection(title: "Evidence") {
                    if task.evidence.isEmpty {
                        Text("Evidence will appear when validation begins.")
                            .foregroundStyle(.secondary)
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(task.evidence.enumerated()), id: \.element.id) { index, evidence in
                                EvidenceRow(evidence: evidence)
                                if index < task.evidence.count - 1 { Divider() }
                            }
                        }
                    }
                }

                DetailSection(title: "Authority boundary") {
                    Label("AgentOS may prepare and publish this pull request. Merge, deployment, provider changes, and production access require separate human authority.", systemImage: "lock.shield")
                        .foregroundStyle(.secondary)
                }
            }
            .padding(28)
            .frame(maxWidth: 850, alignment: .leading)
        }
    }
}

private struct DetailSection<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title).font(.title2.weight(.semibold))
            SurfaceCard {
                content
            }
        }
    }
}

private struct PullRequestHandoffCard: View {
    let number: Int

    var body: some View {
        SurfaceCard {
            HStack(spacing: 14) {
                Image(systemName: "arrow.triangle.pull")
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(.purple)
                    .frame(width: 42, height: 42)
                    .background(.purple.opacity(0.12), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text("Pull request #\(number)")
                        .font(.headline)
                    Text("Evidence is ready for human review. AgentOS will not merge or deploy it.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                StatusPill(text: "Human gate", color: .purple)
            }
        }
    }
}

private struct RunLifecycleView: View {
    let state: RunState

    private let stages: [(state: RunState, label: String)] = [
        (.draft, "Draft"),
        (.admitted, "Admit"),
        (.queued, "Queue"),
        (.running, "Run"),
        (.validating, "Validate"),
        (.publishingPR, "Publish"),
        (.readyForHuman, "Human")
    ]

    private var currentIndex: Int? {
        stages.firstIndex { $0.state == state }
    }

    var body: some View {
        SurfaceCard {
            if let currentIndex {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text("Run lifecycle")
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                        Text(state.label)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    ZStack(alignment: .top) {
                        Rectangle()
                            .fill(.separator)
                            .frame(height: 2)
                            .padding(.horizontal, 35)
                            .offset(y: 6)

                        HStack(spacing: 0) {
                            ForEach(stages.indices, id: \.self) { index in
                                VStack(spacing: 7) {
                                    Circle()
                                        .fill(index <= currentIndex ? state.displayColor : Color.secondary.opacity(0.25))
                                        .frame(width: index == currentIndex ? 14 : 10, height: index == currentIndex ? 14 : 10)
                                        .frame(height: 14)
                                    Text(stages[index].label)
                                        .font(.caption2)
                                        .foregroundStyle(index == currentIndex ? .primary : .secondary)
                                        .lineLimit(1)
                                        .minimumScaleFactor(0.8)
                                }
                                .frame(maxWidth: .infinity)
                            }
                        }
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Run lifecycle: \(state.label)")
            } else {
                HStack(spacing: 12) {
                    Image(systemName: state == .failed ? "xmark.octagon.fill" : "pause.circle.fill")
                        .foregroundStyle(state.displayColor)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(state.label).font(.headline)
                        Text("This run is outside the normal forward lifecycle and needs reconciliation before it can advance.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}

private struct EvidenceRow: View {
    let evidence: EvidenceRecord

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: evidence.result == .pass ? "checkmark.circle.fill" : evidence.result == .fail ? "xmark.circle.fill" : "questionmark.circle.fill")
                .foregroundStyle(evidence.result.displayColor)
                .font(.title3)
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(evidence.name).fontWeight(.semibold)
                    StatusPill(text: evidence.result.rawValue, color: evidence.result.displayColor)
                }
                Text(evidence.summary)
                    .foregroundStyle(.secondary)
                Text(evidence.source)
                    .font(.caption.monospaced())
                    .foregroundStyle(.tertiary)
            }
            Spacer()
        }
        .padding(.vertical, 10)
    }
}
