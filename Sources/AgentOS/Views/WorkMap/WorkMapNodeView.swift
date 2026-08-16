import SwiftUI

enum WorkMapNodeGeometry {
    static func size(for kind: WorkMapNodeKind) -> CGSize {
        let size = WorkMapNodeDimensions.size(for: kind)
        return CGSize(width: size.width, height: size.height)
    }
}

struct WorkMapNodeView: View {
    let node: WorkMapNode
    let projectTitle: String
    let keyboardFocus: FocusState<WorkMapNodeID?>.Binding
    let isSelected: Bool
    let isPinned: Bool
    let select: () -> Void
    let focus: (() -> Void)?
    let beginDrag: () -> Void
    let updateDrag: (DragGesture.Value) -> Void
    let endDrag: (DragGesture.Value) -> Void
    let togglePin: () -> Void
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    private var role: WorkMapNodeRole {
        WorkMapVisualStyle.nodeRole(for: node.status)
    }

    private var isKeyboardFocused: Bool { keyboardFocus.wrappedValue == node.id }

    var body: some View {
        nodeContent
        .background(
            usesSolidSurface ? AnyShapeStyle(Color(nsColor: .controlBackgroundColor)) : AnyShapeStyle(.regularMaterial),
            in: RoundedRectangle(cornerRadius: 13, style: .continuous)
        )
        .overlay {
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .stroke(
                    isSelected || isKeyboardFocused ? Color.accentColor : role.color.opacity(0.38),
                    lineWidth: isSelected || isKeyboardFocused ? 2.5 : (contrast == .increased ? 2 : 1.2)
                )
        }
        .shadow(color: .black.opacity(0.08), radius: 6, y: 3)
        .workMapNodeGesture(
            select: select,
            focus: focus,
            beginDrag: beginDrag,
            updateDrag: updateDrag,
            endDrag: endDrag
        )
        .contextMenu {
            Button("Inspect", systemImage: "sidebar.right", action: select)
            if let focus {
                Button("Focus", systemImage: "viewfinder", action: focus)
            }
            Button(isPinned ? "Unpin Position" : "Pin Position", systemImage: isPinned ? "pin.slash" : "pin") {
                togglePin()
            }
        }
        .help("Click to inspect" + (focus == nil ? "" : "; double-click to focus"))
        .accessibilityLabel(accessibilityLabel)
        .accessibilityHint(focus == nil ? "Opens the inspector" : "Opens the inspector. Double-click focuses this node")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(named: "Inspect") {
            select()
        }
        .workMapOptionalFocusAccessibilityAction(focus)
        .accessibilityAction(named: isPinned ? "Unpin Position" : "Pin Position") {
            togglePin()
        }
        .focusable()
        .focused(keyboardFocus, equals: node.id)
        .onKeyPress { press in
            guard let action = ProjectCardKeyboardIntent.action(
                for: press.key,
                modifiers: press.modifiers,
                canFocus: focus != nil
            ) else {
                return .ignored
            }
            switch action {
            case .select: select()
            case .focus: focus?()
            }
            return .handled
        }
        .opacity(WorkMapVisualStyle.nodeEmphasis(for: node.status).opacity)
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

    private var usesSolidSurface: Bool {
        WorkMapVisualStyle.surfaceRole(
            reduceTransparency: reduceTransparency,
            increasedContrast: contrast == .increased
        ) == .solidBordered
    }
}

private extension View {
    @ViewBuilder
    func workMapOptionalFocusAccessibilityAction(_ focus: (() -> Void)?) -> some View {
        if let focus {
            accessibilityAction(named: "Focus", focus)
        } else {
            self
        }
    }
}
