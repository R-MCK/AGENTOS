import Foundation

enum AppSection: String, CaseIterable, Identifiable {
    case overview
    case inbox
    case tasks
    case runners
    case projects

    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .inbox: "Inbox"
        case .tasks: "Tasks"
        case .runners: "Runners"
        case .projects: "Projects"
        }
    }

    var systemImage: String {
        switch self {
        case .overview: "square.grid.2x2"
        case .inbox: "tray"
        case .tasks: "checklist"
        case .runners: "server.rack"
        case .projects: "folder"
        }
    }
}
