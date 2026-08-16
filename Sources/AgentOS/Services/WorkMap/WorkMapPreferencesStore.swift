import Foundation

struct WorkMapPresentationPreferences: Hashable, Sendable {
    var filter: WorkMapFilter
    var viewport: WorkMapViewport
    var sceneViewports: [String: WorkMapViewport] = [:]
    var pins: [String: WorkMapPoint]

    static let `default` = WorkMapPresentationPreferences(
        filter: .default,
        viewport: .default,
        sceneViewports: [:],
        pins: [:]
    )

    static func viewportKey(for mode: WorkMapSceneMode) -> String {
        switch mode {
        case .constellation: "constellation"
        case .project(let id): "project::\(id.rawValue)"
        }
    }

    func viewport(for mode: WorkMapSceneMode) -> WorkMapViewport {
        sceneViewports[Self.viewportKey(for: mode)] ?? (mode == .constellation ? viewport : .default)
    }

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

extension WorkMapPresentationPreferences: Codable {
    private enum CodingKeys: String, CodingKey { case filter, viewport, sceneViewports, pins }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        filter = try container.decode(WorkMapFilter.self, forKey: .filter)
        viewport = try container.decode(WorkMapViewport.self, forKey: .viewport)
        sceneViewports = try container.decodeIfPresent([String: WorkMapViewport].self, forKey: .sceneViewports) ?? [:]
        pins = try container.decode([String: WorkMapPoint].self, forKey: .pins)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(filter, forKey: .filter)
        try container.encode(viewport, forKey: .viewport)
        try container.encode(sceneViewports, forKey: .sceneViewports)
        try container.encode(pins, forKey: .pins)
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
