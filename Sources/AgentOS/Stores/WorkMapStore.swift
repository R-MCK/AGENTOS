import Foundation
import Observation

enum WorkMapAuthority: Equatable, Sendable {
    case readOnly
}

enum WorkMapLoadingState: Equatable, Sendable {
    case idle
    case loading
    case loaded
    case stale(lastConfirmedAt: Date)
    case reconciling
    case layoutUnstable
    case failed(message: String)
}

enum WorkMapStoreEventResult: Equatable, Sendable {
    case applied
    case duplicate
    case gap
}

@Observable
@MainActor
final class WorkMapStore {
    let authority: WorkMapAuthority = .readOnly
    let sourceLabel: String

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
    private(set) var localFocusNodeID: WorkMapNodeID?
    private(set) var followedNodeID: WorkMapNodeID?
    private(set) var keyboardFocusedNodeID: WorkMapNodeID?
    private(set) var projectionExpansion = WorkMapProjectionExpansion.none

    private let repository: any WorkMapRepository
    private let preferences: WorkMapPreferencesStore
    private let confirmationNow: @MainActor @Sendable () -> Date
    private let settlingBound: TimeInterval
    private var presentationPreferences: WorkMapPresentationPreferences
    private var reducer: WorkMapSnapshotReducer?
    @ObservationIgnored private var eventTask: Task<Void, Never>?
    @ObservationIgnored private var settlingTask: Task<Void, Never>?
    @ObservationIgnored private var dragSession: DragSession?
    @ObservationIgnored private var resetProjectID: UUID?
    @ObservationIgnored private var lastFinitePositions: [WorkMapNodeID: WorkMapPoint] = [:]
    @ObservationIgnored private var exploratoryPositionsByScene: [String: [WorkMapNodeID: WorkMapPoint]] = [:]

    init(
        repository: any WorkMapRepository,
        preferences: WorkMapPreferencesStore = .init(),
        sourceLabel: String = "Local preview",
        confirmationNow: @escaping @MainActor @Sendable () -> Date = { Date() },
        settlingBound: TimeInterval = WorkMapPhysicsEngine.springResponse * 3
    ) {
        self.repository = repository
        self.preferences = preferences
        self.sourceLabel = sourceLabel
        self.confirmationNow = confirmationNow
        self.settlingBound = max(0, settlingBound)

        let savedPreferences = preferences.load()
        presentationPreferences = savedPreferences
        filter = savedPreferences.filter
        viewport = savedPreferences.viewport(for: .constellation)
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
        hasPinsInCurrentProject || loadingState == .layoutUnstable
    }

    var isFollowing: Bool { followedNodeID != nil }

    var hasSavedViewportForCurrentScene: Bool {
        presentationPreferences.sceneViewports[WorkMapPresentationPreferences.viewportKey(for: mode)] != nil
    }

    var followedNode: WorkMapNode? {
        guard let followedNodeID else { return nil }
        return projection.nodes.first { $0.id == followedNodeID }
    }

    var hasConfiguredProjects: Bool {
        reducer?.snapshot.nodes.contains { $0.kind == .project } == true
    }

    var hasActiveFilters: Bool { filter != .default }

    var isLocallyFocused: Bool { localFocusNodeID != nil }

    var localFocusTitle: String? {
        guard let localFocusNodeID else { return nil }
        return projection.nodes.first(where: { $0.id == localFocusNodeID })?.title
    }

    var renderedProjection: WorkMapProjection {
        switch mode {
        case .constellation:
            let projectIDs = Set(layout.positions.keys)
            let nodes = projection.nodes.filter { $0.kind == .project && projectIDs.contains($0.id) }
            let visibleIDs = Set(nodes.map(\.id))
            let edges = physicsEdges.filter { visibleIDs.contains($0.sourceID) && visibleIDs.contains($0.targetID) }
            return WorkMapProjection(nodes: nodes, edges: edges)
        case .project:
            let visibleIDs = locallyVisibleNodeIDs ?? Set(layout.positions.keys)
            return WorkMapProjection(
                nodes: projection.nodes.filter { visibleIDs.contains($0.id) && layout.positions[$0.id] != nil },
                edges: projection.edges.filter { visibleIDs.contains($0.sourceID) && visibleIDs.contains($0.targetID) }
            )
        }
    }

    var locallyVisibleNodeIDs: Set<WorkMapNodeID>? {
        guard let localFocusNodeID else { return nil }
        var ids: Set<WorkMapNodeID> = [localFocusNodeID]
        for edge in projection.edges {
            if edge.sourceID == localFocusNodeID { ids.insert(edge.targetID) }
            if edge.targetID == localFocusNodeID { ids.insert(edge.sourceID) }
        }
        return ids
    }

    func load() async {
        eventTask?.cancel()
        loadingState = .loading

        do {
            let snapshot = try await repository.loadSnapshot()
            reducer = WorkMapSnapshotReducer(snapshot: snapshot)
            lastConfirmedAt = snapshot.generatedAt
            rebuildPresentation(from: snapshot, confirmedUpdate: true)
            loadingState = .loaded
            startConsumingEvents(after: snapshot.sequence)
        } catch is CancellationError {
            return
        } catch {
            if let lastConfirmedAt {
                loadingState = .stale(lastConfirmedAt: lastConfirmedAt)
            } else {
                loadingState = .failed(message: Self.loadFailureMessage)
            }
        }
    }

    func select(_ nodeID: WorkMapNodeID) {
        guard projection.nodes.contains(where: { $0.id == nodeID }) else { return }
        selectedNodeID = nodeID
    }

    func establishKeyboardFocus(_ nodeID: WorkMapNodeID?) {
        guard let nodeID else {
            keyboardFocusedNodeID = nil
            return
        }
        guard layout.positions[nodeID] != nil,
              projection.nodes.contains(where: { $0.id == nodeID })
        else { return }
        keyboardFocusedNodeID = nodeID
        selectedNodeID = nodeID
    }

    func focusSelectedSubgraph() {
        guard let selectedNodeID, projection.nodes.contains(where: { $0.id == selectedNodeID }) else { return }
        if let node = projection.nodes.first(where: { $0.id == selectedNodeID }),
           node.kind == .historyGroup || node.kind == .overflowGroup {
            projectionExpansion.focusedGroupID = selectedNodeID
            if let snapshot = reducer?.snapshot { rebuildPresentation(from: snapshot, confirmedUpdate: false) }
            return
        }
        localFocusNodeID = selectedNodeID
    }

    func showFullProject() {
        localFocusNodeID = nil
        projectionExpansion = .none
        if let snapshot = reducer?.snapshot { rebuildPresentation(from: snapshot, confirmedUpdate: false) }
    }

    func followSelected() {
        guard let selectedNodeID, layout.positions[selectedNodeID] != nil else { return }
        followedNodeID = selectedNodeID
        recenterFollowedNode()
    }

    func toggleFollowSelected() {
        if followedNodeID == selectedNodeID {
            stopFollowing()
        } else {
            followSelected()
        }
    }

    func stopFollowing() {
        followedNodeID = nil
    }

    func handleEscape() {
        if followedNodeID != nil {
            followedNodeID = nil
        } else if localFocusNodeID != nil {
            localFocusNodeID = nil
        } else if mode != .constellation {
            clearFocus()
        }
    }

    @discardableResult
    func moveSelection(_ direction: WorkMapNavigationDirection) -> Bool {
        let navigationPositions: [WorkMapNodeID: WorkMapPoint]
        if let locallyVisibleNodeIDs {
            navigationPositions = layout.positions.filter { locallyVisibleNodeIDs.contains($0.key) }
        } else {
            navigationPositions = layout.positions
        }
        guard let originID = keyboardFocusedNodeID,
              let destination = WorkMapKeyboardNavigator.destination(
                from: originID,
                direction: direction,
                positions: navigationPositions,
                edges: physicsEdges
              )
        else { return false }
        establishKeyboardFocus(destination)
        return true
    }

    func clearFilters() {
        updateFilter(.default)
    }

    func availableNodes(of kind: WorkMapNodeKind) -> [WorkMapNode] {
        (reducer?.snapshot.nodes ?? [])
            .filter { $0.kind == kind }
            .sorted { ($0.title, $0.id.rawValue) < ($1.title, $1.id.rawValue) }
    }

    func focusProject(_ projectNodeID: WorkMapNodeID) {
        guard projection.nodes.contains(where: { $0.id == projectNodeID && $0.kind == .project }) else { return }
        persistCurrentSceneState()
        selectedNodeID = projectNodeID
        mode = .project(projectNodeID)
        viewport = presentationPreferences.viewport(for: mode)
        localFocusNodeID = nil
        rebuildLayout()
    }

    func clearFocus() {
        persistCurrentSceneState()
        mode = .constellation
        viewport = presentationPreferences.viewport(for: mode)
        localFocusNodeID = nil
        projectionExpansion = .none
        followedNodeID = nil
        selectedNodeID = nil
        keyboardFocusedNodeID = nil
        rebuildLayout()
    }

    func updateFilter(_ filter: WorkMapFilter) {
        self.filter = filter
        presentationPreferences.filter = filter
        preferences.save(presentationPreferences)

        if let snapshot = reducer?.snapshot {
            rebuildPresentation(from: snapshot, confirmedUpdate: false)
        }
    }

    func panViewport(by translation: WorkMapPoint) {
        stopFollowing()
        viewport = WorkMapViewportTransform.pan(viewport, by: translation)
        saveViewport()
    }

    func setViewport(_ viewport: WorkMapViewport) {
        stopFollowing()
        self.viewport = viewport
        saveViewport()
        expandSelectedAggregateIfNeeded()
    }

    func zoom(by factor: Double, anchoredAt anchor: WorkMapPoint = .init(x: 0, y: 0)) {
        stopFollowing()
        viewport = WorkMapViewportTransform.zoom(viewport, by: factor, anchoredAt: anchor)
        saveViewport()
        expandSelectedAggregateIfNeeded()
    }

    private func expandSelectedAggregateIfNeeded() {
        if viewport.scale >= Self.aggregateZoomThreshold,
           let selectedNodeID,
           projection.nodes.contains(where: { $0.id == selectedNodeID && ($0.kind == .historyGroup || $0.kind == .overflowGroup) }),
           projectionExpansion.zoomedGroupID != selectedNodeID {
            projectionExpansion.zoomedGroupID = selectedNodeID
            if let snapshot = reducer?.snapshot { rebuildPresentation(from: snapshot, confirmedUpdate: false) }
        }
    }

    func recenterViewport() {
        stopFollowing()
        viewport = .default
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
        guard Self.allFinite(result.positions) else {
            markLayoutUnstable()
            return
        }
        layout.positions = result.positions
        lastFinitePositions = result.positions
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
        guard Self.allFinite(result.positions), Self.isFinite(velocity) else {
            markLayoutUnstable()
            return
        }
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
        if loadingState == .layoutUnstable, !hasPinsInCurrentProject {
            rebuildLayout()
            loadingState = .loaded
            return
        }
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
        presentationPreferences.sceneViewports[WorkMapPresentationPreferences.viewportKey(for: mode)] = viewport
        preferences.save(presentationPreferences)
    }

    private func persistCurrentSceneState() {
        exploratoryPositionsByScene[WorkMapPresentationPreferences.viewportKey(for: mode)] = layout.positions
        saveViewport()
    }

    private func resetLayout(projectID: UUID) {
        settlingTask?.cancel()
        settlingTask = nil
        let prefix = "\(projectID.uuidString)::"
        presentationPreferences.pins = presentationPreferences.pins.filter { !$0.key.hasPrefix(prefix) }
        preferences.save(presentationPreferences)
        rebuildLayout()
        if loadingState == .layoutUnstable { loadingState = .loaded }
    }

    private func startConsumingEvents(after sequence: Int64) {
        let repository = repository
        eventTask = Task { [weak self] in
            var nextSequence = sequence
            while !Task.isCancelled {
                do {
                    var gapDetected = false
                    for try await event in repository.events(after: nextSequence) {
                        guard !Task.isCancelled else { return }
                        if self?.apply(event) == .gap {
                            gapDetected = true
                            break
                        }
                        nextSequence = self?.confirmedSequence ?? nextSequence
                    }
                    guard gapDetected else { return }
                    guard let fresh = try? await repository.loadSnapshot() else {
                        guard let self, let confirmed = self.lastConfirmedAt else { return }
                        self.loadingState = .stale(lastConfirmedAt: confirmed)
                        return
                    }
                    guard !Task.isCancelled, let self else { return }
                    guard fresh.sequence > nextSequence else {
                        self.loadingState = .reconciling
                        return
                    }
                    self.reducer = WorkMapSnapshotReducer(snapshot: fresh)
                    self.lastConfirmedAt = fresh.generatedAt
                    self.rebuildPresentation(from: fresh, confirmedUpdate: true)
                    self.loadingState = .loaded
                    nextSequence = fresh.sequence
                } catch is CancellationError {
                    return
                } catch {
                    guard let self, let lastConfirmedAt = self.lastConfirmedAt else { return }
                    self.loadingState = .stale(lastConfirmedAt: lastConfirmedAt)
                    return
                }
            }
        }
    }

    @discardableResult
    func apply(_ event: WorkMapEvent) -> WorkMapStoreEventResult {
        guard var reducer else { return .gap }

        switch reducer.apply(event) {
        case .applied:
            self.reducer = reducer
            let observedAt = confirmationNow()
            if let previous = lastConfirmedAt, observedAt <= previous {
                lastConfirmedAt = previous.addingTimeInterval(Self.minimumConfirmationAdvance)
            } else {
                lastConfirmedAt = observedAt
            }
            rebuildPresentation(from: reducer.snapshot, confirmedUpdate: true)
            return .applied
        case .duplicate:
            return .duplicate
        case .gap:
            loadingState = .reconciling
            return .gap
        }
    }

    private func rebuildPresentation(from snapshot: WorkMapSnapshot, confirmedUpdate: Bool) {
        projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: filter,
            expansion: projectionExpansion,
            now: snapshot.generatedAt
        )

        if let selectedNodeID,
           !projection.nodes.contains(where: { $0.id == selectedNodeID }) {
            self.selectedNodeID = nil
        }
        if let localFocusNodeID,
           !projection.nodes.contains(where: { $0.id == localFocusNodeID }) {
            self.localFocusNodeID = nil
        }
        if let followedNodeID,
           !projection.nodes.contains(where: { $0.id == followedNodeID }) {
            self.followedNodeID = nil
        }
        if let keyboardFocusedNodeID,
           !projection.nodes.contains(where: { $0.id == keyboardFocusedNodeID }) {
            self.keyboardFocusedNodeID = nil
        }

        if case .project(let projectNodeID) = mode,
           !projection.nodes.contains(where: { $0.id == projectNodeID && $0.kind == .project }) {
            mode = .constellation
        }

        rebuildLayout(recenterFollow: confirmedUpdate, preserveExploratory: confirmedUpdate)
    }

    private func rebuildLayout(recenterFollow: Bool = false, preserveExploratory: Bool = false) {
        settlingTask?.cancel()
        settlingTask = nil
        dragSession = nil
        let canonical = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: mode,
            pins: savedPinsForCurrentProjection()
        )
        var positions = canonical.positions
        let sceneKey = WorkMapPresentationPreferences.viewportKey(for: mode)
        let prior = preserveExploratory ? layout.positions : exploratoryPositionsByScene[sceneKey]
        if let prior {
            for (nodeID, point) in prior where positions[nodeID] != nil && Self.isFinite(point) && !canonical.pinnedNodeIDs.contains(nodeID) {
                positions[nodeID] = point
            }
        }
        layout = WorkMapLayout(positions: positions, pinnedNodeIDs: canonical.pinnedNodeIDs)
        exploratoryPositionsByScene[sceneKey] = positions
        layoutCentre = Self.centre(of: layout.positions.values)
        guard Self.allFinite(layout.positions), Self.isFinite(layoutCentre) else {
            markLayoutUnstable()
            return
        }
        lastFinitePositions = layout.positions
        if recenterFollow { recenterFollowedNode() }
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
            lastFinitePositions = layout.positions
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
                    let point = WorkMapPhysicsEngine.springPosition(
                        from: start,
                        to: target,
                        initialVelocity: nodeID == draggedID ? velocity : .init(x: 0, y: 0),
                        elapsed: elapsed
                    )
                    guard Self.isFinite(point) else {
                        self.markLayoutUnstable()
                        return
                    }
                    self.layout.positions[nodeID] = point
                }
                if elapsed >= self.settlingBound {
                    guard self.settledWithinBound(
                        affectedNodeIDs: affectedNodeIDs,
                        targets: targets
                    ) else {
                        self.markLayoutUnstable()
                        return
                    }
                    for nodeID in affectedNodeIDs where targets[nodeID] != nil {
                        self.layout.positions[nodeID] = targets[nodeID]
                    }
                    self.lastFinitePositions = self.layout.positions
                    return
                }
                self.lastFinitePositions = self.layout.positions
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

    private func recenterFollowedNode() {
        guard let followedNodeID, let point = layout.positions[followedNodeID] else { return }
        viewport.offset = WorkMapPoint(
            x: -(point.x - layoutCentre.x) * viewport.scale,
            y: -(point.y - layoutCentre.y) * viewport.scale
        )
        saveViewport()
    }

    private func markLayoutUnstable() {
        settlingTask?.cancel()
        settlingTask = nil
        dragSession = nil
        if !lastFinitePositions.isEmpty { layout.positions = lastFinitePositions }
        loadingState = .layoutUnstable
    }

    private func settledWithinBound(
        affectedNodeIDs: Set<WorkMapNodeID>,
        targets: [WorkMapNodeID: WorkMapPoint]
    ) -> Bool {
        affectedNodeIDs.allSatisfy { nodeID in
            guard let current = layout.positions[nodeID], let target = targets[nodeID] else { return true }
            return hypot(current.x - target.x, current.y - target.y) <= Self.settlingTolerance
        }
    }

    private static func allFinite(_ positions: [WorkMapNodeID: WorkMapPoint]) -> Bool {
        positions.values.allSatisfy(isFinite)
    }

    private static func isFinite(_ point: WorkMapPoint) -> Bool {
        point.x.isFinite && point.y.isFinite
    }
}

private extension WorkMapStore {
    static let releaseProjectionFactor = 0.12
    static let settlingTolerance = 1.0
    static let minimumConfirmationAdvance: TimeInterval = 0.000_001
    static let aggregateZoomThreshold = 1.6
    static let loadFailureMessage = "Local preview could not be loaded. Try again."

}

private struct DragSession {
    let nodeID: WorkMapNodeID
    let startingLayout: WorkMapLayout
}
