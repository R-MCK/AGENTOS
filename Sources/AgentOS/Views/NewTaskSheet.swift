import SwiftUI

struct NewTaskSheet: View {
    let store: AgentOSStore

    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var projectName = ""
    @State private var definitionOfDone = ""

    private var canCreate: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !projectName.isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 5) {
                Text("New task")
                    .font(.title.weight(.semibold))
                Text("Create the canonical task record. Admission freezes its executable contract later.")
                    .foregroundStyle(.secondary)
            }

            Form {
                TextField("Outcome", text: $title, prompt: Text("What should be true when this is done?"))
                Picker("Project", selection: $projectName) {
                    Text("Choose a project").tag("")
                    ForEach(store.projects) { project in
                        Text(project.name).tag(project.name)
                    }
                }
                TextField("Definition of done", text: $definitionOfDone, prompt: Text("One requirement per line"), axis: .vertical)
                    .lineLimit(4...8)
            }
            .formStyle(.grouped)

            HStack {
                Spacer()
                Button("Cancel", role: .cancel) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Create Draft") {
                    store.createDraft(title: title, projectName: projectName, definitionOfDone: definitionOfDone)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(!canCreate)
            }
        }
        .padding(24)
        .frame(width: 560)
    }
}
