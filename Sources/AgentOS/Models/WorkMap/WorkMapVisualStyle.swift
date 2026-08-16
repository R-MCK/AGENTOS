import SwiftUI

enum WorkMapNodeRole: Equatable, Sendable {
    case active
    case waiting
    case blocked
    case success
    case failure
    case faded
    case neutral
    case restricted
}

enum WorkMapNodeEmphasis: Equatable, Sendable {
    case standard
    case faded

    var opacity: Double { self == .faded ? 0.62 : 1 }
}

enum WorkMapEdgeRole: Equatable, Sendable {
    case active
    case policy
    case waiting
    case blocked
}

enum WorkMapEdgePattern: Equatable, Sendable {
    case solid
    case dashed
    case dotDash
}

enum WorkMapEdgeEmphasis: Equatable, Sendable {
    case standard
    case faded
}

enum WorkMapSurfaceRole: Equatable, Sendable {
    case material
    case solidBordered
}

struct WorkMapEdgeCue: Equatable, Sendable {
    let role: WorkMapEdgeRole
    let pattern: WorkMapEdgePattern
    let label: String
    let icon: String
}

enum WorkMapVisualStyle {
    static func surfaceRole(reduceTransparency: Bool, increasedContrast: Bool) -> WorkMapSurfaceRole {
        reduceTransparency || increasedContrast ? .solidBordered : .material
    }
    static func nodeRole(for status: WorkMapNodeStatus) -> WorkMapNodeRole {
        switch status {
        case .running: .active
        case .waiting: .waiting
        case .blocked: .blocked
        case .passed, .completed: .success
        case .failed, .cancelled: .failure
        case .queued, .unknown: .neutral
        case .restricted: .restricted
        }
    }

    static func nodeEmphasis(for status: WorkMapNodeStatus) -> WorkMapNodeEmphasis {
        status == .completed ? .faded : .standard
    }

    static func edgeRole(for relationship: WorkMapRelationship) -> WorkMapEdgeRole {
        switch relationship {
        case .contains, .executes, .delegatesTo: .active
        case .evaluates, .produces: .policy
        case .waitsOn, .handsOffTo: .waiting
        case .blocks: .blocked
        }
    }

    static func edgePattern(for relationship: WorkMapRelationship) -> WorkMapEdgePattern {
        switch relationship {
        case .blocks, .waitsOn, .handsOffTo: .dashed
        case .evaluates, .produces: .dotDash
        case .contains, .executes, .delegatesTo: .solid
        }
    }

    static func edgeEmphasis(
        sourceStatus: WorkMapNodeStatus,
        targetStatus: WorkMapNodeStatus
    ) -> WorkMapEdgeEmphasis {
        sourceStatus == .completed && targetStatus == .completed ? .faded : .standard
    }

    static func edgeCue(for relationship: WorkMapRelationship) -> WorkMapEdgeCue {
        WorkMapEdgeCue(
            role: edgeRole(for: relationship),
            pattern: edgePattern(for: relationship),
            label: relationshipLabel(for: relationship),
            icon: relationshipIcon(for: relationship)
        )
    }

    static func statusLabel(for status: WorkMapNodeStatus) -> String {
        switch status {
        case .queued: "Queued"
        case .running: "Running"
        case .waiting: "Waiting"
        case .blocked: "Blocked"
        case .passed: "Passed"
        case .failed: "Failed"
        case .cancelled: "Cancelled"
        case .completed: "Completed"
        case .unknown: "Unknown"
        case .restricted: "Restricted"
        }
    }

    static func statusIcon(for status: WorkMapNodeStatus) -> String {
        switch status {
        case .queued: "clock"
        case .running: "play.circle.fill"
        case .waiting: "pause.circle.fill"
        case .blocked: "exclamationmark.triangle.fill"
        case .passed: "checkmark.seal.fill"
        case .failed: "xmark.octagon.fill"
        case .cancelled: "slash.circle.fill"
        case .completed: "checkmark.circle.fill"
        case .unknown: "questionmark.circle"
        case .restricted: "lock.fill"
        }
    }

    static func relationshipLabel(for relationship: WorkMapRelationship) -> String {
        switch relationship {
        case .contains: "Contains"
        case .executes: "Executes"
        case .delegatesTo: "Delegates to"
        case .evaluates: "Evaluates"
        case .produces: "Produces"
        case .blocks: "Blocks"
        case .waitsOn: "Waits on"
        case .handsOffTo: "Hands off to"
        }
    }

    static func relationshipIcon(for relationship: WorkMapRelationship) -> String {
        switch relationship {
        case .contains: "rectangle.3.group"
        case .executes: "play.square.stack"
        case .delegatesTo: "arrow.turn.down.right"
        case .evaluates: "checkmark.shield"
        case .produces: "doc.badge.plus"
        case .blocks: "nosign"
        case .waitsOn: "hourglass"
        case .handsOffTo: "person.line.dotted.person"
        }
    }

    static func kindLabel(for kind: WorkMapNodeKind) -> String {
        switch kind {
        case .project: "Project"
        case .taskRun: "Task run"
        case .agentAttempt: "Agent attempt"
        case .gate: "Gate"
        case .artifact: "Artifact"
        case .runner: "Runner"
        case .humanInput: "Human input"
        case .historyGroup: "History group"
        case .overflowGroup: "Overflow group"
        }
    }

    static func kindIcon(for kind: WorkMapNodeKind) -> String {
        switch kind {
        case .project: "folder.fill"
        case .taskRun: "checklist"
        case .agentAttempt: "person.crop.circle.badge.gearshape"
        case .gate: "checkmark.shield.fill"
        case .artifact: "doc.fill"
        case .runner: "server.rack"
        case .humanInput: "person.crop.circle.badge.questionmark"
        case .historyGroup: "clock.arrow.circlepath"
        case .overflowGroup: "ellipsis.circle.fill"
        }
    }
}

extension WorkMapNodeRole {
    var color: Color {
        switch self {
        case .active: .blue
        case .waiting, .blocked: .orange
        case .success: .green
        case .failure: .red
        case .faded, .neutral: .secondary
        case .restricted: .purple
        }
    }

    var opacity: Double {
        self == .faded ? 0.62 : 1
    }
}

extension WorkMapEdgeRole {
    var color: Color {
        switch self {
        case .active: .blue
        case .policy: .purple
        case .waiting, .blocked: .orange
        }
    }
}
