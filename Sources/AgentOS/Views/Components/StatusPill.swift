import SwiftUI

struct StatusPill: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(color.opacity(0.13), in: Capsule())
    }
}

extension RunState {
    var displayColor: Color {
        switch self {
        case .running, .validating, .publishingPR: .blue
        case .readyForHuman: .purple
        case .awaitingInput: .orange
        case .failed, .cancelled: .red
        case .closed: .secondary
        case .remediating: .yellow
        case .draft, .admitted, .queued: .secondary
        }
    }
}

extension EvidenceResult {
    var displayColor: Color {
        switch self {
        case .pass: .green
        case .fail: .red
        case .unknown: .orange
        }
    }
}

extension RunnerHealth {
    var displayColor: Color {
        switch self {
        case .online: .green
        case .busy: .blue
        case .offline: .secondary
        }
    }
}

extension InboxItemKind {
    var systemImage: String {
        switch self {
        case .approval: "person.badge.key.fill"
        case .question: "questionmark.bubble.fill"
        case .blocker: "exclamationmark.triangle.fill"
        }
    }

    var displayColor: Color {
        switch self {
        case .approval: .purple
        case .question: .blue
        case .blocker: .orange
        }
    }
}
