import SwiftUI

struct SidebarView: View {
    @Binding var selection: AppSection?
    let store: AgentOSStore

    private let workSections: [AppSection] = [.overview, .workMap, .inbox, .tasks]
    private let systemSections: [AppSection] = [.runners, .projects]

    var body: some View {
        List(selection: $selection) {
            Section("Work") {
                ForEach(workSections) { section in
                    SidebarRow(section: section, count: section == .inbox ? store.openInboxCount : nil)
                        .tag(section)
                }
            }

            Section("System") {
                ForEach(systemSections) { section in
                    SidebarRow(section: section)
                        .tag(section)
                }
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .bottom) {
            HStack(spacing: 7) {
                Circle()
                    .fill(.green)
                    .frame(width: 7, height: 7)
                Text("Preview data")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
        }
    }
}

private struct SidebarRow: View {
    let section: AppSection
    var count: Int?

    var body: some View {
        Label {
            HStack {
                Text(section.title)
                Spacer()
                if let count, count > 0 {
                    Text(count, format: .number)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(.quaternary, in: Capsule())
                }
            }
        } icon: {
            Image(systemName: section.systemImage)
        }
    }
}
