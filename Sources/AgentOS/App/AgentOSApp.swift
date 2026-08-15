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
    }
}
