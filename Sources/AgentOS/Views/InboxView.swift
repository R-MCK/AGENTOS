import SwiftUI

struct InboxView: View {
    let store: AgentOSStore

    var body: some View {
        List {
            Section {
                ForEach(store.inboxItems.filter { !$0.isResolved }) { item in
                    HStack(alignment: .top, spacing: 14) {
                        Image(systemName: item.kind.systemImage)
                            .foregroundStyle(item.kind.displayColor)
                            .font(.title3)
                            .frame(width: 26)
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(item.title).font(.headline)
                                StatusPill(text: item.kind.label, color: item.kind.displayColor)
                            }
                            Text(item.detail)
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            HStack {
                                Text(item.taskTitle)
                                Text("•")
                                Text(item.createdAt, style: .relative)
                            }
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                        }
                        Spacer()
                    }
                    .padding(.vertical, 9)
                }
            } header: {
                Text("Action and awareness only")
            } footer: {
                Text("Routine run events stay in each task timeline so this queue remains focused.")
            }
        }
        .listStyle(.inset)
        .overlay {
            if store.openInboxCount == 0 {
                ContentUnavailableView("Inbox clear", systemImage: "tray", description: Text("No task needs your attention."))
            }
        }
    }
}
