import Foundation

struct WorkMapPresentationPreferences: Hashable, Codable, Sendable {
    var filter: WorkMapFilter
    var viewport: WorkMapViewport
    var pins: [String: WorkMapPoint]

    static let `default` = WorkMapPresentationPreferences(
        filter: .default,
        viewport: .default,
        pins: [:]
    )

    static func pinKey(projectID: UUID, nodeID: WorkMapNodeID) -> String {
        "\(projectID.uuidString)::\(nodeID.rawValue)"
    }

    func pins(for projectID: UUID) -> [WorkMapNodeID: WorkMapPoint] {
        let prefix = "\(projectID.uuidString)::"
        return Dictionary(uniqueKeysWithValues: pins.compactMap { key, point in
            guard key.hasPrefix(prefix) else { return nil }
            return (WorkMapNodeID(String(key.dropFirst(prefix.count))), point)
        })
    }
}

final class WorkMapPreferencesStore {
    static let storageKey = "agentos.work-map.preferences.v1"

    private let defaults: UserDefaults
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func load() -> WorkMapPresentationPreferences {
        guard let data = defaults.data(forKey: Self.storageKey),
              let preferences = try? decoder.decode(WorkMapPresentationPreferences.self, from: data)
        else {
            return .default
        }

        return preferences
    }

    func save(_ preferences: WorkMapPresentationPreferences) {
        guard let data = try? encoder.encode(preferences) else { return }
        defaults.set(data, forKey: Self.storageKey)
    }
}
