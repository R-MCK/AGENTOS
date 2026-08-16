import SwiftUI

struct ProjectsView: View {
    let projects: [ProjectRecord]

    var body: some View {
        List(projects) { project in
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(project.name).font(.headline)
                        Text(project.repository)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    StatusPill(text: project.autonomySummary, color: .blue)
                }
                HStack(spacing: 8) {
                    Text("Gates")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    ForEach(project.requiredGates, id: \.self) { gate in
                        Text(gate)
                            .font(.caption)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(.quaternary, in: Capsule())
                    }
                    Spacer()
                    Text("Base: \(project.defaultBranch)")
                        .font(.caption.monospaced())
                        .foregroundStyle(.tertiary)
                }
            }
            .padding(.vertical, 9)
        }
        .listStyle(.inset)
    }
}
