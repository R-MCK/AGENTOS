import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map presentation preferences")
struct WorkMapPreferencesStoreTests {
    @Test("Preferences round trip through injected defaults")
    func roundTrip() throws {
        let suiteName = "AgentOS.WorkMapPreferencesStoreTests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        let nodeID: WorkMapNodeID = "task:one"
        let preferences = WorkMapPresentationPreferences(
            filter: WorkMapFilter(
                timeRange: .days7,
                query: "release",
                statuses: [.blocked, .waiting],
                kinds: [.taskRun, .gate],
                projectID: projectID,
                runnerID: "runner:mac-mini"
            ),
            viewport: WorkMapViewport(offset: .init(x: 120, y: -80), scale: 1.25),
            sceneViewports: ["project::task:one": WorkMapViewport(offset: .init(x: 20, y: 30), scale: 1.6)],
            pins: [WorkMapPresentationPreferences.pinKey(projectID: projectID, nodeID: nodeID): .init(x: 420, y: 180)]
        )

        let store = WorkMapPreferencesStore(defaults: defaults)
        store.save(preferences)

        #expect(store.load() == preferences)
        #expect(store.load().pins(for: projectID) == [nodeID: .init(x: 420, y: 180)])
    }

    @Test("Unreadable preferences fall back without deleting stored data")
    func corruptPreferencesFallBackToDefaults() throws {
        let suiteName = "AgentOS.WorkMapPreferencesStoreTests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let invalidData = Data("not-json".utf8)
        defaults.set(invalidData, forKey: WorkMapPreferencesStore.storageKey)

        let store = WorkMapPreferencesStore(defaults: defaults)
        #expect(store.load() == .default)
        #expect(defaults.data(forKey: WorkMapPreferencesStore.storageKey) == invalidData)
    }
}
