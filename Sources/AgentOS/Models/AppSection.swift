import Foundation

enum AppSection: String, CaseIterable, Identifiable {
    case overview
    case workMap
    case inbox
    case tasks
    case runners
    case projects

    var id: String { rawValue }

    var allowsTaskCreation: Bool {
        self != .workMap
    }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .workMap: "Work Map"
        case .inbox: "Inbox"
        case .tasks: "Tasks"
        case .runners: "Runners"
        case .projects: "Projects"
        }
    }

    var systemImage: String {
        switch self {
        case .overview: "square.grid.2x2"
        case .workMap: "point.3.connected.trianglepath.dotted"
        case .inbox: "tray"
        case .tasks: "checklist"
        case .runners: "server.rack"
        case .projects: "folder"
        }
    }
}
