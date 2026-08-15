import SwiftUI

enum WorkMapNodeGeometry {
    static func size(for kind: WorkMapNodeKind) -> CGSize {
        switch kind {
        case .project, .taskRun:
            CGSize(width: 216, height: 96)
        case .historyGroup, .overflowGroup:
            CGSize(width: 184, height: 68)
        default:
            CGSize(width: 190, height: 74)
        }
    }
}

struct WorkMapNodeView: View {
    let node: WorkMapNode
    let projectTitle: String
    let isSelected: Bool
    let isPinned: Bool
    let select: () -> Void
    let focus: (() -> Void)?

    private var role: WorkMapNodeRole {
        WorkMapVisualStyle.nodeRole(for: node.status)
    }

    var body: some View {
        Button(action: select) {
            nodeContent
        }
        .buttonStyle(WorkMapNodeButtonStyle(isSelected: isSelected, role: role))
        .simultaneousGesture(
            TapGesture(count: 2)
                .onEnded { focus?() }
        )
        .contextMenu {
            Button("Inspect", systemImage: "sidebar.right", action: select)
            Button("Focus", systemImage: "viewfinder") {
                focus?()
            }
            .disabled(focus == nil)
            if isPinned {
                Label("Pinned position", systemImage: "pin.fill")
            }
        }
        .help("Click to inspect" + (focus == nil ? "" : "; double-click to focus"))
        .accessibilityLabel(accessibilityLabel)
        .accessibilityHint(focus == nil ? "Opens the inspector" : "Opens the inspector. Double-click focuses this node")
        .accessibilityAction(named: "Inspect") {
            select()
        }
        .opacity(role.opacity)
    }

    private var nodeContent: some View {
        HStack(alignment: .top, spacing: 10) {
            ZStack {
                Circle()
                    .fill(role.color.opacity(0.14))
                Image(systemName: WorkMapVisualStyle.kindIcon(for: node.kind))
                    .foregroundStyle(role.color)
                    .font(.system(size: 15, weight: .semibold))
            }
            .frame(width: 29, height: 29)

            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(node.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Spacer(minLength: 0)
                    if isPinned {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Pinned")
                    }
                }

                Text(node.subtitle)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)

                Label(
                    WorkMapVisualStyle.statusLabel(for: node.status),
                    systemImage: WorkMapVisualStyle.statusIcon(for: node.status)
                )
                .font(.caption2.weight(.semibold))
                .foregroundStyle(role.color)
                .lineLimit(1)
            }
        }
        .padding(10)
        .frame(
            width: WorkMapNodeGeometry.size(for: node.kind).width,
            height: WorkMapNodeGeometry.size(for: node.kind).height,
            alignment: .topLeading
        )
        .contentShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
    }

    private var accessibilityLabel: String {
        "\(WorkMapVisualStyle.kindLabel(for: node.kind)), " +
        "\(node.title), " +
        "\(WorkMapVisualStyle.statusLabel(for: node.status)), " +
        projectTitle
    }
}

private struct WorkMapNodeButtonStyle: ButtonStyle {
    let isSelected: Bool
    let role: WorkMapNodeRole

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .stroke(
                        isSelected ? Color.accentColor : role.color.opacity(configuration.isPressed ? 0.8 : 0.38),
                        lineWidth: isSelected ? 2.5 : 1.2
                    )
            }
            .overlay(alignment: .topTrailing) {
                if isSelected {
                    Circle()
                        .fill(Color.accentColor)
                        .frame(width: 7, height: 7)
                        .padding(8)
                        .accessibilityHidden(true)
                }
            }
            .shadow(
                color: .black.opacity(configuration.isPressed ? 0.03 : 0.08),
                radius: configuration.isPressed ? 2 : 6,
                y: configuration.isPressed ? 1 : 3
            )
            .brightness(configuration.isPressed ? -0.025 : 0)
    }
}
