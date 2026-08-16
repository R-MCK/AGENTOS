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
            CommandMenu("Work Map") {
                Button("Search") { WorkMapCommandBus.post(.search) }
                    .keyboardShortcut("f", modifiers: [.command])
                Button("Clear Filters") { WorkMapCommandBus.post(.clearFilters) }
                    .keyboardShortcut("k", modifiers: [.command, .shift])
                Divider()
                Button("Zoom In") { WorkMapCommandBus.post(.zoomIn) }
                    .keyboardShortcut("+", modifiers: [.command])
                Button("Zoom Out") { WorkMapCommandBus.post(.zoomOut) }
                    .keyboardShortcut("-", modifiers: [.command])
                Button("Recenter") { WorkMapCommandBus.post(.recenter) }
                    .keyboardShortcut("0", modifiers: [.command])
                Divider()
                Button("Follow Selection") { WorkMapCommandBus.post(.follow) }
                Button("Focus Selection") { WorkMapCommandBus.post(.focus) }
                    .keyboardShortcut(.space, modifiers: [.command])
                Button("Pin or Unpin Selection") { WorkMapCommandBus.post(.pin) }
                    .keyboardShortcut("p", modifiers: [.command, .option])
                Button("Reset Layout") { WorkMapCommandBus.post(.reset) }
            }
        }
    }
}
