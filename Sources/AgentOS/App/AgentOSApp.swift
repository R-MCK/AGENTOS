import AppKit
import SwiftUI

@main
@MainActor
struct AgentOSApp: App {
    @State private var store = AgentOSStore.preview

    var body: some Scene {
        WindowGroup("AgentOS", id: "control-centre") {
            ContentView(store: store)
                .frame(minWidth: 1_080, minHeight: 680)
        }
        .defaultSize(width: 1_280, height: 800)
        .windowResizability(.contentMinSize)
        .commands {
            WorkMapCommands()
        }
    }
}

private struct WorkMapCommands: Commands {
    @FocusedValue(\.workMapCommands) private var context

    var body: some Commands {
        CommandMenu("Work Map") {
            Button("Search") { context?.search() }
                .keyboardShortcut("f", modifiers: [.command])
                .disabled(context?.capabilities.canSearch != true)
            Button("Clear Filters") { context?.clearFilters() }
                .keyboardShortcut("k", modifiers: [.command, .shift])
                .disabled(context?.capabilities.canClearFilters != true)
            Divider()
            Button("Zoom In") { context?.zoomIn() }
                .keyboardShortcut("+", modifiers: [.command])
                .disabled(context?.capabilities.canZoom != true)
            Button("Zoom Out") { context?.zoomOut() }
                .keyboardShortcut("-", modifiers: [.command])
                .disabled(context?.capabilities.canZoom != true)
            Button("Recenter") { context?.recenter() }
                .keyboardShortcut("0", modifiers: [.command])
                .disabled(context?.capabilities.canZoom != true)
            Divider()
            Button("Follow Selection") { context?.follow() }
                .disabled(context?.capabilities.canFollow != true)
            Button("Focus Selection") { context?.focus() }
                .keyboardShortcut(.space, modifiers: [.command])
                .disabled(context?.capabilities.canFocus != true)
            Button("Pin or Unpin Selection") { context?.pin() }
                .keyboardShortcut("p", modifiers: [.command, .option])
                .disabled(context?.capabilities.canPin != true)
            Button("Reset Layout") { context?.reset() }
                .disabled(context?.capabilities.canReset != true)
        }
    }
}
