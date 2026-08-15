import SwiftUI

struct TaskWorkspaceView: View {
    let store: AgentOSStore
    @State private var selectedTaskID: TaskRecord.ID?

    private var selectedTask: TaskRecord? {
        store.tasks.first { $0.id == selectedTaskID } ?? store.tasks.first
    }

    var body: some View {
        HSplitView {
            List(store.tasks, selection: $selectedTaskID) { task in
                TaskListRow(task: task)
                    .tag(task.id)
            }
            .listStyle(.inset)
            .frame(minWidth: 270, idealWidth: 320, maxWidth: 390)

            if let selectedTask {
                TaskDetailView(task: selectedTask)
                    .frame(minWidth: 520)
            } else {
                ContentUnavailableView("No tasks", systemImage: "checklist", description: Text("Create a task to begin a delivery run."))
                    .frame(minWidth: 520)
            }
        }
        .onAppear {
            if selectedTaskID == nil {
                selectedTaskID = store.tasks.first?.id
            }
        }
    }
}

private struct TaskListRow: View {
    let task: TaskRecord

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(task.title)
                .font(.headline)
                .lineLimit(1)
            Text(task.projectName)
                .font(.caption)
                .foregroundStyle(.secondary)
            HStack {
                StatusPill(text: task.runState.label, color: task.runState.displayColor)
                Spacer()
                Text(task.updatedAt, style: .relative)
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
        }
        .padding(.vertical, 6)
    }
}
