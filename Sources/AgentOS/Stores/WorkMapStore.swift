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
    private(set) var layoutCentre = WorkMapPoint(x: 0, y: 0)
    private(set) var lastConfirmedAt: Date?
    private(set) var isResetConfirmationPresented = false

    private let repository: any WorkMapRepository
    private let preferences: WorkMapPreferencesStore
    private var presentationPreferences: WorkMapPresentationPreferences
    private var reducer: WorkMapSnapshotReducer?
    @ObservationIgnored private var eventTask: Task<Void, Never>?
    @ObservationIgnored private var settlingTask: Task<Void, Never>?
    @ObservationIgnored private var dragSession: DragSession?
    @ObservationIgnored private var resetProjectID: UUID?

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
        settlingTask?.cancel()
    }

    var selectedNode: WorkMapNode? {
        guard let selectedNodeID else { return nil }
        return projection.nodes.first { $0.id == selectedNodeID }
    }

    var confirmedSequence: Int64? {
        reducer?.snapshot.sequence
    }

    var canResetLayout: Bool {
        hasPinsInCurrentProject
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

    func panViewport(by translation: WorkMapPoint) {
        viewport = WorkMapViewportTransform.pan(viewport, by: translation)
        saveViewport()
    }

    func setViewport(_ viewport: WorkMapViewport) {
        self.viewport = viewport
        saveViewport()
    }

    func zoom(by factor: Double, anchoredAt anchor: WorkMapPoint = .init(x: 0, y: 0)) {
        viewport = WorkMapViewportTransform.zoom(viewport, by: factor, anchoredAt: anchor)
        saveViewport()
    }

    func beginDrag(_ nodeID: WorkMapNodeID) {
        guard layout.positions[nodeID] != nil else { return }
        if dragSession?.nodeID == nodeID { return }
        settlingTask?.cancel()
        settlingTask = nil
        dragSession = DragSession(nodeID: nodeID, startingLayout: layout)
    }

    func updateDrag(_ nodeID: WorkMapNodeID, translation: WorkMapPoint) {
        guard let dragSession, dragSession.nodeID == nodeID,
              let start = dragSession.startingLayout.positions[nodeID]
        else { return }
        let target = WorkMapPoint(x: start.x + translation.x, y: start.y + translation.y)
        let result = WorkMapPhysicsEngine.resolveDrag(
            draggedID: nodeID,
            target: target,
            layout: dragSession.startingLayout,
            pinnedNodeIDs: dragSession.startingLayout.pinnedNodeIDs,
            edges: physicsEdges,
            visibleNodeIDs: Set(layout.positions.keys),
            taskAnchorIDs: taskAnchorIDs
        )
        layout.positions = result.positions
    }

    func endDrag(
        _ nodeID: WorkMapNodeID,
        translation: WorkMapPoint,
        predictedEndTranslation: WorkMapPoint,
        reduceMotion: Bool
    ) {
        guard let dragSession, dragSession.nodeID == nodeID,
              let current = layout.positions[nodeID]
        else { return }
        self.dragSession = nil

        if layout.pinnedNodeIDs.contains(nodeID) {
            persistPin(nodeID, at: current)
            return
        }

        let velocity = WorkMapPhysicsEngine.releaseVelocity(
            translation: translation,
            predictedEndTranslation: predictedEndTranslation
        )
        let projected = WorkMapPoint(
            x: current.x + velocity.x * Self.releaseProjectionFactor,
            y: current.y + velocity.y * Self.releaseProjectionFactor
        )
        let result = WorkMapPhysicsEngine.resolveDrag(
            draggedID: nodeID,
            target: projected,
            layout: layout,
            pinnedNodeIDs: layout.pinnedNodeIDs,
            edges: physicsEdges,
            visibleNodeIDs: Set(layout.positions.keys),
            taskAnchorIDs: taskAnchorIDs
        )
        settle(
            from: layout.positions,
            to: result.positions,
            affectedNodeIDs: result.affectedNodeIDs.subtracting(layout.pinnedNodeIDs),
            draggedID: nodeID,
            velocity: velocity,
            reduceMotion: reduceMotion
        )
    }

    func pin(_ nodeID: WorkMapNodeID) {
        guard let point = layout.positions[nodeID] else { return }
        settlingTask?.cancel()
        settlingTask = nil
        persistPin(nodeID, at: point)
        layout.pinnedNodeIDs.insert(nodeID)
    }

    func unpin(_ nodeID: WorkMapNodeID) {
        guard let node = projection.nodes.first(where: { $0.id == nodeID }) else { return }
        let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: nodeID)
        presentationPreferences.pins.removeValue(forKey: key)
        preferences.save(presentationPreferences)
        layout.pinnedNodeIDs.remove(nodeID)
    }

    func requestResetLayout() {
        guard let projectID = currentLayoutProjectID,
              !presentationPreferences.pins(for: projectID).isEmpty
        else { return }
        resetProjectID = projectID
        isResetConfirmationPresented = true
    }

    func cancelResetLayout() {
        resetProjectID = nil
        isResetConfirmationPresented = false
    }

    func confirmResetLayout() {
        guard isResetConfirmationPresented,
              let projectID = resetProjectID,
              !presentationPreferences.pins(for: projectID).isEmpty
        else { return }
        resetProjectID = nil
        isResetConfirmationPresented = false
        resetLayout(projectID: projectID)
    }

    private var hasPinsInCurrentProject: Bool {
        guard let projectID = currentLayoutProjectID else { return false }
        return !presentationPreferences.pins(for: projectID).isEmpty
    }

    private var currentLayoutProjectID: UUID? {
        switch mode {
        case .constellation:
            guard let selectedNode, selectedNode.kind == .project else { return nil }
            return selectedNode.projectID
        case .project(let nodeID):
            return projection.nodes.first(where: { $0.id == nodeID })?.projectID
        }
    }

    private func saveViewport() {
        presentationPreferences.viewport = viewport
        preferences.save(presentationPreferences)
    }

    private func resetLayout(projectID: UUID) {
        settlingTask?.cancel()
        settlingTask = nil
        let prefix = "\(projectID.uuidString)::"
        presentationPreferences.pins = presentationPreferences.pins.filter { !$0.key.hasPrefix(prefix) }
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
        settlingTask?.cancel()
        settlingTask = nil
        dragSession = nil
        layout = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: mode,
            pins: savedPinsForCurrentProjection()
        )
        layoutCentre = Self.centre(of: layout.positions.values)
    }

    private func savedPinsForCurrentProjection() -> [WorkMapNodeID: WorkMapPoint] {
        Dictionary(uniqueKeysWithValues: projection.nodes.compactMap { node in
            let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: node.id)
            guard let point = presentationPreferences.pins[key] else { return nil }
            return (node.id, point)
        })
    }

    private var taskAnchorIDs: Set<WorkMapNodeID> {
        Set(projection.nodes.lazy.filter { $0.kind == .taskRun }.map(\.id))
    }

    private var physicsEdges: [WorkMapEdge] {
        guard mode == .constellation else { return projection.edges }
        return CrossProjectEdgeExtractor.edges(in: projection).enumerated().map { index, edge in
            WorkMapEdge(
                id: WorkMapEdgeID(rawValue: "constellation-interaction:\(index):\(edge.sourceID.rawValue):\(edge.targetID.rawValue)"),
                sourceID: edge.sourceID,
                targetID: edge.targetID,
                relationship: edge.relationship,
                updatedAt: .distantPast
            )
        }
    }

    private func persistPin(_ nodeID: WorkMapNodeID, at point: WorkMapPoint) {
        guard let node = projection.nodes.first(where: { $0.id == nodeID }) else { return }
        let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: nodeID)
        presentationPreferences.pins[key] = point
        preferences.save(presentationPreferences)
    }

    private func settle(
        from starts: [WorkMapNodeID: WorkMapPoint],
        to targets: [WorkMapNodeID: WorkMapPoint],
        affectedNodeIDs: Set<WorkMapNodeID>,
        draggedID: WorkMapNodeID,
        velocity: WorkMapPoint,
        reduceMotion: Bool
    ) {
        settlingTask?.cancel()
        guard !reduceMotion else {
            for nodeID in affectedNodeIDs where targets[nodeID] != nil {
                layout.positions[nodeID] = targets[nodeID]
            }
            return
        }

        settlingTask = Task { [weak self] in
            let clock = ContinuousClock()
            let startedAt = clock.now
            while !Task.isCancelled {
                let duration = startedAt.duration(to: clock.now)
                let elapsed = Double(duration.components.seconds)
                    + Double(duration.components.attoseconds) / 1_000_000_000_000_000_000
                guard let self else { return }
                for nodeID in affectedNodeIDs {
                    guard let start = starts[nodeID], let target = targets[nodeID] else { continue }
                    self.layout.positions[nodeID] = WorkMapPhysicsEngine.springPosition(
                        from: start,
                        to: target,
                        initialVelocity: nodeID == draggedID ? velocity : .init(x: 0, y: 0),
                        elapsed: elapsed
                    )
                }
                if elapsed >= WorkMapPhysicsEngine.springResponse * 3 {
                    for nodeID in affectedNodeIDs where targets[nodeID] != nil {
                        self.layout.positions[nodeID] = targets[nodeID]
                    }
                    return
                }
                try? await Task.sleep(for: .milliseconds(16))
            }
        }
    }

    private static func centre(of points: Dictionary<WorkMapNodeID, WorkMapPoint>.Values) -> WorkMapPoint {
        guard let first = points.first else { return WorkMapPoint(x: 0, y: 0) }
        let bounds = points.dropFirst().reduce((first.x, first.x, first.y, first.y)) { result, point in
            (
                min(result.0, point.x),
                max(result.1, point.x),
                min(result.2, point.y),
                max(result.3, point.y)
            )
        }
        return WorkMapPoint(x: (bounds.0 + bounds.1) / 2, y: (bounds.2 + bounds.3) / 2)
    }
}

private extension WorkMapStore {
    static let releaseProjectionFactor = 0.12
    static let loadFailureMessage = "Local preview could not be loaded. Try again."
    static let streamFailureMessage = "Local preview updates stopped. Retry to refresh confirmed data."

    enum EventResult {
        case applied
        case duplicate
        case gap
    }
}

private struct DragSession {
    let nodeID: WorkMapNodeID
    let startingLayout: WorkMapLayout
}
