import Foundation
import Observation

enum WorkMapAuthority: Equatable, Sendable {
    case readOnly
}

enum WorkMapLoadingState: Equatable, Sendable {
    case idle
    case loading
    case loaded
    case failed(message: String)
}

@Observable
@MainActor
final class WorkMapStore {
    let authority: WorkMapAuthority = .readOnly
    let sourceLabel = "Local preview"

    private(set) var loadingState: WorkMapLoadingState = .idle
    private(set) var projection = WorkMapProjection(nodes: [], edges: [])
    private(set) var layout = WorkMapLayout(positions: [:], pinnedNodeIDs: [])
    private(set) var mode: WorkMapSceneMode = .constellation
    private(set) var selectedNodeID: WorkMapNodeID?
    private(set) var filter: WorkMapFilter
    private(set) var viewport: WorkMapViewport
    private(set) var lastConfirmedAt: Date?

    private let repository: any WorkMapRepository
    private let preferences: WorkMapPreferencesStore
    private var presentationPreferences: WorkMapPresentationPreferences
    private var reducer: WorkMapSnapshotReducer?
    @ObservationIgnored private var eventTask: Task<Void, Never>?

    init(
        repository: any WorkMapRepository,
        preferences: WorkMapPreferencesStore = .init()
    ) {
        self.repository = repository
        self.preferences = preferences

        let savedPreferences = preferences.load()
        presentationPreferences = savedPreferences
        filter = savedPreferences.filter
        viewport = savedPreferences.viewport
    }

    deinit {
        eventTask?.cancel()
    }

    var selectedNode: WorkMapNode? {
        guard let selectedNodeID else { return nil }
        return projection.nodes.first { $0.id == selectedNodeID }
    }

    func load() async {
        eventTask?.cancel()
        loadingState = .loading

        do {
            let snapshot = try await repository.loadSnapshot()
            reducer = WorkMapSnapshotReducer(snapshot: snapshot)
            lastConfirmedAt = snapshot.generatedAt
            rebuildPresentation(from: snapshot)
            loadingState = .loaded
            startConsumingEvents(after: snapshot.sequence)
        } catch is CancellationError {
            return
        } catch {
            loadingState = .failed(message: Self.loadFailureMessage)
        }
    }

    func select(_ nodeID: WorkMapNodeID) {
        guard projection.nodes.contains(where: { $0.id == nodeID }) else { return }
        selectedNodeID = nodeID
    }

    func focusProject(_ projectNodeID: WorkMapNodeID) {
        guard projection.nodes.contains(where: { $0.id == projectNodeID && $0.kind == .project }) else { return }
        selectedNodeID = projectNodeID
        mode = .project(projectNodeID)
        rebuildLayout()
    }

    func clearFocus() {
        mode = .constellation
        rebuildLayout()
    }

    func updateFilter(_ filter: WorkMapFilter) {
        self.filter = filter
        presentationPreferences.filter = filter
        preferences.save(presentationPreferences)

        if let snapshot = reducer?.snapshot {
            rebuildPresentation(from: snapshot)
        }
    }

    func zoom(by factor: Double) {
        viewport.scale = min(max(viewport.scale * factor, 0.55), 1.8)
        presentationPreferences.viewport = viewport
        preferences.save(presentationPreferences)
    }

    func resetLayout() {
        let resetNodes: [WorkMapNode]
        switch mode {
        case .constellation:
            resetNodes = projection.nodes.filter { $0.kind == .project }
        case .project(let projectNodeID):
            guard let projectID = projection.nodes.first(where: { $0.id == projectNodeID })?.projectID else {
                layout = StructuredLayoutEngine.canonicalLayout(for: projection, mode: mode, pins: [:])
                return
            }
            resetNodes = projection.nodes.filter { $0.projectID == projectID }
        }

        for node in resetNodes {
            let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: node.id)
            presentationPreferences.pins.removeValue(forKey: key)
        }
        preferences.save(presentationPreferences)
        rebuildLayout()
    }

    private func startConsumingEvents(after sequence: Int64) {
        let repository = repository
        eventTask = Task { [weak self] in
            do {
                for try await event in repository.events(after: sequence) {
                    guard !Task.isCancelled else { return }
                    guard self?.apply(event) != .gap else { return }
                }
            } catch is CancellationError {
                return
            } catch {
                self?.loadingState = .failed(message: Self.streamFailureMessage)
            }
        }
    }

    @discardableResult
    private func apply(_ event: WorkMapEvent) -> EventResult {
        guard var reducer else { return .gap }

        switch reducer.apply(event) {
        case .applied:
            self.reducer = reducer
            lastConfirmedAt = reducer.snapshot.generatedAt
            rebuildPresentation(from: reducer.snapshot)
            return .applied
        case .duplicate:
            return .duplicate
        case .gap:
            return .gap
        }
    }

    private func rebuildPresentation(from snapshot: WorkMapSnapshot) {
        projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: filter,
            now: snapshot.generatedAt
        )

        if let selectedNodeID,
           !projection.nodes.contains(where: { $0.id == selectedNodeID }) {
            self.selectedNodeID = nil
        }

        if case .project(let projectNodeID) = mode,
           !projection.nodes.contains(where: { $0.id == projectNodeID && $0.kind == .project }) {
            mode = .constellation
        }

        rebuildLayout()
    }

    private func rebuildLayout() {
        layout = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: mode,
            pins: savedPinsForCurrentProjection()
        )
    }

    private func savedPinsForCurrentProjection() -> [WorkMapNodeID: WorkMapPoint] {
        Dictionary(uniqueKeysWithValues: projection.nodes.compactMap { node in
            let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: node.id)
            guard let point = presentationPreferences.pins[key] else { return nil }
            return (node.id, point)
        })
    }
}

private extension WorkMapStore {
    static let loadFailureMessage = "Local preview could not be loaded. Try again."
    static let streamFailureMessage = "Local preview updates stopped. Retry to refresh confirmed data."

    enum EventResult {
        case applied
        case duplicate
        case gap
    }
}
