import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map store")
@MainActor
struct WorkMapStoreTests {
    @Test("Work Map is the only section that suppresses task creation")
    func sectionTaskCreationCapability() {
        #expect(!AppSection.workMap.allowsTaskCreation)
        let creationSections = AppSection.allCases.filter { $0 != .workMap }
        #expect(creationSections.allSatisfy { $0.allowsTaskCreation })
    }

    @Test("Loading exposes progress and produces the local constellation")
    func loadingState() async {
        let gate = SnapshotGate()
        let store = WorkMapStore(
            repository: DeferredSnapshotRepository(gate: gate),
            preferences: ephemeralPreferences()
        )

        #expect(store.loadingState == .idle)
        #expect(store.sourceLabel == "Local preview")
        #expect(store.authority == .readOnly)

        let loadTask = Task { await store.load() }
        while !(await gate.hasStarted) {
            await Task.yield()
        }

        #expect(store.loadingState == .loading)
        await gate.open()
        await loadTask.value

        #expect(store.loadingState == .loaded)
        #expect(store.mode == .constellation)
        #expect(store.projection.nodes.contains { $0.kind == .project })
        #expect(!store.layout.positions.isEmpty)
    }

    @Test("Selection and focus are separate")
    func selectionAndFocus() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let projectID = try #require(store.projection.nodes.first { $0.kind == .project }?.id)

        store.select(projectID)

        #expect(store.selectedNodeID == projectID)
        #expect(store.mode == .constellation)

        store.focusProject(projectID)

        #expect(store.mode == .project(projectID))

        store.clearFocus()

        #expect(store.mode == .constellation)
        #expect(store.selectedNodeID == nil)
    }

    @Test("Returning to the constellation clears a focused child inspector")
    func clearFocusClosesChildInspector() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        var all = store.filter
        all.timeRange = .all
        store.updateFilter(all)
        let project = try #require(store.projection.nodes.first { $0.id == "project:filecopia-dms" })
        store.focusProject(project.id)
        let child = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.kind == .agentAttempt
        })
        store.select(child.id)

        store.clearFocus()

        #expect(store.mode == .constellation)
        #expect(store.selectedNodeID == nil)
        #expect(store.selectedNode == nil)
    }

    @Test("Keyboard focus establishes navigation origin and moves with arrow selection")
    func keyboardFocusCoordination() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let crossProjectEdges = CrossProjectEdgeExtractor.edges(in: store.projection)
        let crossProjectEdge = try #require(crossProjectEdges.first)
        let origin = try #require(store.projection.nodes.first { $0.id == crossProjectEdge.sourceID })

        store.establishKeyboardFocus(origin.id)
        #expect(store.keyboardFocusedNodeID == origin.id)
        #expect(store.selectedNodeID == origin.id)

        let directions: [WorkMapNavigationDirection] = [.up, .down, .left, .right]
        let move = try #require(directions.compactMap { direction in
            WorkMapKeyboardNavigator.destination(
                from: origin.id,
                direction: direction,
                positions: store.layout.positions,
                edges: crossProjectEdges.enumerated().map { index, edge in
                    WorkMapEdge(
                        id: .init(rawValue: "test:\(index)"),
                        sourceID: edge.sourceID,
                        targetID: edge.targetID,
                        relationship: edge.relationship,
                        updatedAt: .distantPast
                    )
                }
            ).map { (direction, $0) }
        }.first)

        store.moveSelection(move.0)

        #expect(store.selectedNodeID == move.1)
        #expect(store.keyboardFocusedNodeID == move.1)
    }

    @Test("Updating filters rebuilds the visible projection")
    func updatingFilter() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let fileCopiaProjectID = try #require(
            store.projection.nodes.first { $0.title == "FileCopia DMS" }?.projectID
        )
        var filter = store.filter
        filter.query = "FileCopia"

        store.updateFilter(filter)

        #expect(store.filter.query == "FileCopia")
        #expect(!store.projection.nodes.isEmpty)
        #expect(store.projection.nodes.allSatisfy { $0.projectID == fileCopiaProjectID })
        #expect(Set(store.layout.positions.keys) == Set(store.projection.nodes.map(\.id)))
    }

    @Test("Filtering away a focused project returns to the constellation")
    func filteringAwayFocusedProject() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let agentOSProjectID = try #require(
            store.projection.nodes.first { $0.title == "AgentOS" && $0.kind == .project }?.id
        )
        var filter = store.filter

        store.focusProject(agentOSProjectID)
        filter.query = "FileCopia"
        store.updateFilter(filter)

        #expect(store.mode == .constellation)
        #expect(store.selectedNodeID == nil)
    }

    @Test("Fixture exposes only the exact typed cross-project relationship")
    func fixtureCrossProjectEdges() {
        let snapshot = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
        let projection = WorkMapProjectionBuilder.build(
            snapshot: snapshot,
            filter: .default,
            now: snapshot.generatedAt
        )

        #expect(
            CrossProjectEdgeExtractor.edges(in: projection) == [
                ConstellationEdge(
                    sourceID: "project:agentos",
                    targetID: "project:filecopia-dms",
                    relationship: .handsOffTo
                )
            ]
        )
    }

    @Test("Load failures expose a bounded safe message")
    func safeLoadFailure() async {
        let secret = "s3cr3t-token=/private/operations/customer-42"
        let store = WorkMapStore(
            repository: FailingSnapshotRepository(error: SensitiveError(secret)),
            preferences: ephemeralPreferences()
        )

        await store.load()

        guard case .failed(let message) = store.loadingState else {
            Issue.record("Expected a failed loading state")
            return
        }
        #expect(message == "Local preview could not be loaded. Try again.")
        #expect(!message.contains(secret))
    }

    @Test("Stream failures preserve the last confirmed state without exposing error text")
    func safeStreamFailure() async {
        let secret = "postgres://admin:password@internal/customer-42"
        let store = WorkMapStore(
            repository: FailingEventRepository(error: SensitiveError(secret)),
            preferences: ephemeralPreferences()
        )

        await store.load()
        for _ in 0..<100 where store.loadingState == .loaded {
            await Task.yield()
        }

        guard case .stale(let lastConfirmedAt) = store.loadingState else {
            Issue.record("Expected a stale loading state")
            return
        }
        #expect(lastConfirmedAt == Date(timeIntervalSince1970: 1_700_000_000))
        #expect(String(describing: store.loadingState).contains(secret) == false)
    }

    @Test("Viewport interactions are presentation-only")
    func viewportIsPurePresentation() async {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let projection = store.projection
        let sequence = store.confirmedSequence

        store.panViewport(by: .init(x: 30, y: -12))
        store.zoom(by: 1.5, anchoredAt: .init(x: 100, y: 80))

        #expect(store.projection == projection)
        #expect(store.confirmedSequence == sequence)
        #expect(store.viewport.offset != WorkMapViewport.default.offset)
    }

    @Test("Constellation and project viewports recover independently")
    func sceneViewportsAreIndependent() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        let constellation = WorkMapViewport(offset: .init(x: 71, y: -22), scale: 1.2)
        let focused = WorkMapViewport(offset: .init(x: -140, y: 88), scale: 1.7)
        store.setViewport(constellation)
        store.focusProject(project.id)
        #expect(store.viewport == .default)
        store.setViewport(focused)
        store.clearFocus()
        #expect(store.viewport == constellation)
        store.focusProject(project.id)
        #expect(store.viewport == focused)
        #expect(!store.layout.positions.isEmpty)
    }

    @Test("Inspector projection contains only the edges rendered in local focus")
    func inspectorUsesRenderedRelationships() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let edge = try #require(store.projection.edges.first { store.layout.positions[$0.sourceID] != nil && store.layout.positions[$0.targetID] != nil })
        store.select(edge.sourceID)
        store.focusSelectedSubgraph()
        let rendered = store.renderedProjection
        let selected = try #require(store.selectedNode)
        let content = WorkMapInspectorContent(node: selected, projection: rendered, projectTitle: project.title)
        guard case .standard(let presentation) = content else {
            Issue.record("Expected standard inspector")
            return
        }
        #expect(presentation.incoming.count + presentation.outgoing.count == rendered.edges.count { $0.sourceID == selected.id || $0.targetID == selected.id })
        #expect(rendered.edges.allSatisfy { edge in rendered.nodes.contains { $0.id == edge.sourceID } && rendered.nodes.contains { $0.id == edge.targetID } })
    }

    @Test("Confirmed events retain finite exploratory positions for surviving nodes")
    func confirmedEventsPreserveExploration() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first { $0.id != project.id && store.layout.positions[$0.id] != nil })
        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 43, y: -17))
        let exploratory = try #require(store.layout.positions[node.id])
        var updated = node
        updated.status = .waiting
        updated.updatedAt = updated.updatedAt.addingTimeInterval(1)
        #expect(store.apply(.init(sequence: 43, mutation: .upsertNode(updated))) == .applied)
        #expect(store.layout.positions[node.id] == exploratory)
        #expect(store.confirmedSequence == 43)
    }

    @Test("Pins persist while exploratory positions remain scene-local")
    func pinPersistence() async throws {
        let preferences = ephemeralPreferences()
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: preferences)
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let movable = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })
        let stableLayoutCentre = store.layoutCentre

        store.beginDrag(movable.id)
        let startingPoint = try #require(store.layout.positions[movable.id])
        store.updateDrag(movable.id, translation: .init(x: 35, y: -9))
        let exploratoryPoint = try #require(store.layout.positions[movable.id])
        #expect(exploratoryPoint == WorkMapPoint(x: startingPoint.x + 35, y: startingPoint.y - 9))
        #expect(store.layoutCentre == stableLayoutCentre)
        #expect(preferences.load().pins.isEmpty)

        store.pin(movable.id)
        let key = WorkMapPresentationPreferences.pinKey(projectID: movable.projectID, nodeID: movable.id)
        #expect(preferences.load().pins[key] == exploratoryPoint)
        #expect(store.layout.pinnedNodeIDs.contains(movable.id))

        store.unpin(movable.id)
        #expect(preferences.load().pins[key] == nil)
    }

    @Test("Reset requires existing project pins and explicit confirmation")
    func confirmedReset() async throws {
        let preferences = ephemeralPreferences()
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: preferences)
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)

        store.requestResetLayout()
        #expect(!store.isResetConfirmationPresented)

        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && store.layout.positions[$0.id] != nil
        })
        store.pin(node.id)
        store.requestResetLayout()
        #expect(store.isResetConfirmationPresented)
        #expect(!preferences.load().pins.isEmpty)

        store.cancelResetLayout()
        #expect(!store.isResetConfirmationPresented)
        #expect(!preferences.load().pins.isEmpty)

        store.requestResetLayout()
        store.confirmResetLayout()
        #expect(!store.isResetConfirmationPresented)
        #expect(preferences.load().pins.isEmpty)
        #expect(store.layout.pinnedNodeIDs.isEmpty)
    }

    @Test("Reduced motion releases immediately and a new drag starts at the displayed point")
    func reducedMotionAndInterruption() async throws {
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(),
            preferences: ephemeralPreferences()
        )
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 20, y: 0))
        let releaseStart = try #require(store.layout.positions[node.id])
        store.endDrag(
            node.id,
            translation: .init(x: 20, y: 0),
            predictedEndTranslation: .init(x: 45, y: 0),
            reduceMotion: true
        )
        #expect(store.layout.positions[node.id] == WorkMapPoint(x: releaseStart.x + 3, y: releaseStart.y))

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 12, y: 0))
        store.endDrag(
            node.id,
            translation: .init(x: 12, y: 0),
            predictedEndTranslation: .init(x: 60, y: 0),
            reduceMotion: false
        )
        await Task.yield()
        let displayedDuringSettle = try #require(store.layout.positions[node.id])

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 0, y: 0))
        #expect(store.layout.positions[node.id] == displayedDuringSettle)
    }

    @Test("Pinning during settling freezes and persists the displayed position")
    func pinDuringSettle() async throws {
        let preferences = ephemeralPreferences()
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: preferences)
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first {
            $0.projectID == project.projectID && $0.id != project.id && store.layout.positions[$0.id] != nil
        })

        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 20, y: 0))
        store.endDrag(
            node.id,
            translation: .init(x: 20, y: 0),
            predictedEndTranslation: .init(x: 80, y: 0),
            reduceMotion: false
        )
        await Task.yield()
        let displayed = try #require(store.layout.positions[node.id])
        store.pin(node.id)
        try await Task.sleep(for: .milliseconds(40))

        let key = WorkMapPresentationPreferences.pinKey(projectID: node.projectID, nodeID: node.id)
        #expect(store.layout.positions[node.id] == displayed)
        #expect(preferences.load().pins[key] == displayed)
    }

    @Test("Selected constellation project pins can be confirmed and reset")
    func constellationPinAndReset() async throws {
        let preferences = ephemeralPreferences()
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: preferences)
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        let connectedID = try #require(
            CrossProjectEdgeExtractor.edges(in: store.projection)
                .first { $0.sourceID == project.id || $0.targetID == project.id }
                .map { $0.sourceID == project.id ? $0.targetID : $0.sourceID }
        )
        let start = try #require(store.layout.positions[project.id])
        let connectedStart = try #require(store.layout.positions[connectedID])

        let translation = WorkMapPoint(x: connectedStart.x - start.x, y: connectedStart.y - start.y)
        store.beginDrag(project.id)
        store.updateDrag(project.id, translation: translation)
        let connectedYield = try #require(store.layout.positions[connectedID])
        store.pin(project.id)
        store.select(project.id)

        let dragged = try #require(store.layout.positions[project.id])
        #expect(abs(dragged.x - connectedStart.x) < 0.000_001)
        #expect(abs(dragged.y - connectedStart.y) < 0.000_001)
        #expect(connectedYield != connectedStart)
        #expect(hypot(connectedYield.x - connectedStart.x, connectedYield.y - connectedStart.y) <= 24.000_001)
        #expect(store.canResetLayout)
        store.requestResetLayout()
        #expect(store.isResetConfirmationPresented)
        store.confirmResetLayout()
        #expect(!store.canResetLayout)
        #expect(preferences.load().pins(for: project.projectID).isEmpty)
    }

    @Test("Drag checkpoint survives filter rebuild and confirmed event")
    func explicitPreservePolicies() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let node = try #require(store.projection.nodes.first { $0.id != project.id && store.layout.positions[$0.id] != nil })
        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 37, y: 19))
        let dragged = try #require(store.layout.positions[node.id])

        var filter = store.filter
        filter.query = node.title
        store.updateFilter(filter)
        #expect(store.layout.positions[node.id] == dragged)

        var updated = node
        updated.updatedAt = node.updatedAt.addingTimeInterval(2)
        #expect(store.apply(.init(sequence: 43, mutation: .upsertNode(updated))) == .applied)
        #expect(store.layout.positions[node.id] == dragged)

        filter.query = ""
        filter.kinds.remove(node.kind)
        store.updateFilter(filter)
        #expect(store.layout.positions[node.id] == nil)
        filter.kinds.insert(node.kind)
        store.updateFilter(filter)
        #expect(store.layout.positions[node.id] == dragged)
    }

    @Test("Canonical reset ignores exploratory scene cache after removing pins")
    func canonicalResetPolicy() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let canonical = store.layout
        let node = try #require(store.projection.nodes.first { $0.id != project.id && canonical.positions[$0.id] != nil })
        store.beginDrag(node.id)
        store.updateDrag(node.id, translation: .init(x: 90, y: -30))
        store.pin(node.id)
        #expect(store.layout.positions[node.id] != canonical.positions[node.id])
        store.requestResetLayout()
        store.confirmResetLayout()
        #expect(store.layout.positions == canonical.positions)
        #expect(store.layout.pinnedNodeIDs.isEmpty)
    }

    @Test("Expanded aggregate has a breadcrumb and Escape restores its parent projection")
    func aggregateEscapeUnwinds() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        func node(_ id: WorkMapNodeID, _ kind: WorkMapNodeKind, _ parent: WorkMapNodeID?, _ status: WorkMapNodeStatus) -> WorkMapNode {
            WorkMapNode(id: id, kind: kind, projectID: projectID, parentID: parent, title: id.rawValue, subtitle: "", status: status, updatedAt: now, metadata: [:])
        }
        let nodes = [
            node("project:test", .project, nil, .running), node("task:old", .taskRun, "project:test", .completed),
            node("attempt:old", .agentAttempt, "task:old", .completed), node("task:active", .taskRun, "project:test", .running),
            node("gate:blocked", .gate, "task:active", .blocked), node("input:waiting", .humanInput, "task:active", .waiting),
            node("attempt:active", .agentAttempt, "task:active", .running)
        ]
        let edges = [
            WorkMapEdge(id: .init(rawValue: "e1"), sourceID: "project:test", targetID: "task:old", relationship: .contains, updatedAt: now),
            WorkMapEdge(id: .init(rawValue: "e2"), sourceID: "task:old", targetID: "attempt:old", relationship: .contains, updatedAt: now),
            WorkMapEdge(id: .init(rawValue: "e3"), sourceID: "project:test", targetID: "task:active", relationship: .contains, updatedAt: now),
            WorkMapEdge(id: .init(rawValue: "e4"), sourceID: "task:active", targetID: "gate:blocked", relationship: .contains, updatedAt: now),
            WorkMapEdge(id: .init(rawValue: "e5"), sourceID: "task:active", targetID: "input:waiting", relationship: .contains, updatedAt: now),
            WorkMapEdge(id: .init(rawValue: "e6"), sourceID: "task:active", targetID: "attempt:active", relationship: .contains, updatedAt: now)
        ]
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: .init(sequence: 1, generatedAt: now, nodes: nodes, edges: edges)),
            preferences: ephemeralPreferences(),
            renderBudget: .init(maxNodes: 4, maxEdges: 4)
        )
        await store.load()
        var filter = store.filter
        filter.timeRange = .all
        store.updateFilter(filter)
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.focusProject(project.id)
        let group = try #require(store.projection.nodes.first { $0.kind == .overflowGroup || $0.kind == .historyGroup })
        store.select(group.id)
        store.focusSelection()
        #expect(store.projection.expandedGroup?.id == group.id)
        store.handleEscape()
        #expect(store.projection.expandedGroup == nil)
        #expect(store.projection.nodes.contains { $0.id == group.id })
        #expect(store.mode == .project(project.id))
    }

    @Test("Command capabilities and focus routing are mode aware")
    func commandRouting() async throws {
        let store = WorkMapStore(repository: PreviewWorkMapRepository(), preferences: ephemeralPreferences())
        await store.load()
        #expect(!store.capabilities.canFocus)
        let project = try #require(store.projection.nodes.first { $0.kind == .project })
        store.select(project.id)
        #expect(store.capabilities.canFocus)
        #expect(store.focusSelection())
        #expect(store.mode == .project(project.id))
        let child = try #require(store.projection.nodes.first { $0.id != project.id && store.layout.positions[$0.id] != nil })
        store.select(child.id)
        #expect(store.capabilities.canFocus)
        #expect(store.focusSelection())
        #expect(store.localFocusNodeID == child.id)
        #expect(!store.capabilities.canFocus)
        #expect(!store.canFocus(child.id))
        #expect(!store.focusSelection())
        let neighbourID = try #require(store.projection.edges.compactMap { edge -> WorkMapNodeID? in
            if edge.sourceID == child.id, store.layout.positions[edge.targetID] != nil { return edge.targetID }
            if edge.targetID == child.id, store.layout.positions[edge.sourceID] != nil { return edge.sourceID }
            return nil
        }.first)
        #expect(store.canFocus(neighbourID))
        #expect(store.focus(neighbourID))
        #expect(store.localFocusNodeID == neighbourID)
        #expect(store.focus(child.id))
        #expect(store.localFocusNodeID == child.id)
        #expect(!store.canFocus(child.id))
        #expect(store.capabilities.canFollow)
        #expect(store.capabilities.canPin)
        #expect(!store.capabilities.canReset)

        store.pin(child.id)
        #expect(store.capabilities.canReset)
        store.clearFocus()
        #expect(!store.capabilities.canFollow)
        #expect(!store.capabilities.canFocus)
        #expect(!store.capabilities.canPin)
        #expect(!store.capabilities.canReset)

        let unpositioned = WorkMapNode(
            id: "not-visible", kind: .taskRun, projectID: child.projectID, parentID: nil,
            title: "Hidden", subtitle: "", status: .running, updatedAt: .distantPast, metadata: [:]
        )
        let capabilities = WorkMapCapabilities.derive(
            mode: .constellation,
            selectedNode: unpositioned,
            positionedNodeIDs: [],
            hasActiveFilters: false,
            canResetLayout: false,
            localFocusNodeID: nil
        )
        #expect(!capabilities.canFocus)
        #expect(!capabilities.canPin)
        #expect(!capabilities.canClearFilters)
    }

    @Test("Nested expansion Escape restores each exact parent after filtering")
    func nestedExpansionNavigationStack() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        var nodes = [
            WorkMapNode(
                id: "project:test", kind: .project, projectID: projectID, parentID: nil,
                title: "Project", subtitle: "", status: .running, updatedAt: now, metadata: [:]
            ),
            WorkMapNode(
                id: "task:active", kind: .taskRun, projectID: projectID, parentID: "project:test",
                title: "Active task", subtitle: "", status: .running, updatedAt: now, metadata: [:]
            )
        ]
        var edges = [
            WorkMapEdge(
                id: WorkMapEdgeID(rawValue: "contains:task"), sourceID: "project:test", targetID: "task:active",
                relationship: .contains, updatedAt: now
            )
        ]
        for index in 0..<8 {
            let id = WorkMapNodeID("attempt:\(index)")
            nodes.append(WorkMapNode(
                id: id, kind: .agentAttempt, projectID: projectID, parentID: "task:active",
                title: "Agent \(index)", subtitle: "", status: .running, updatedAt: now, metadata: [:]
            ))
            edges.append(WorkMapEdge(
                id: WorkMapEdgeID(rawValue: "contains:attempt:\(index)"), sourceID: "task:active", targetID: id,
                relationship: .contains, updatedAt: now
            ))
        }
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: .init(sequence: 1, generatedAt: now, nodes: nodes, edges: edges)),
            preferences: ephemeralPreferences(),
            renderBudget: .init(maxNodes: 4, maxEdges: 4)
        )
        await store.load()
        let project = try #require(store.projection.nodes.first { $0.id == "project:test" })
        store.focusProject(project.id)

        let firstGroup = try #require(store.projection.nodes.first { $0.kind == .overflowGroup })
        store.select(firstGroup.id)
        store.focusSelection()
        let firstExpansion = store.projectionExpansion
        let remainder = try #require(store.projection.nodes.first { $0.kind == .overflowGroup })
        store.select(remainder.id)
        store.focusSelection()
        let secondExpansion = store.projectionExpansion
        #expect(secondExpansion.requestedGroupID != firstExpansion.requestedGroupID)

        var searched = store.filter
        searched.query = "Agent 7"
        store.updateFilter(searched)
        #expect(store.projectionExpansion == secondExpansion)

        store.handleEscape()
        #expect(store.projectionExpansion == firstExpansion)
        #expect(store.projection.expandedGroup?.id == firstExpansion.requestedGroupID)

        store.handleEscape()
        #expect(store.projectionExpansion == .none)
        #expect(store.mode == .project(project.id))
    }

    @Test("A new sorted sibling avoids exploratory overlap without moving unaffected or pinned nodes")
    func confirmedInsertionSettlesOnlyAffectedCluster() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        let project = WorkMapNode(
            id: "project:test", kind: .project, projectID: projectID, parentID: nil,
            title: "Project", subtitle: "", status: .running, updatedAt: now, metadata: [:]
        )
        let task = WorkMapNode(
            id: "task:active", kind: .taskRun, projectID: projectID, parentID: project.id,
            title: "Active task", subtitle: "", status: .running, updatedAt: now, metadata: [:]
        )
        let sibling = WorkMapNode(
            id: "attempt:b", kind: .agentAttempt, projectID: projectID, parentID: task.id,
            title: "Existing agent", subtitle: "", status: .running, updatedAt: now, metadata: [:]
        )
        let gate = WorkMapNode(
            id: "gate:stable", kind: .gate, projectID: projectID, parentID: task.id,
            title: "Stable gate", subtitle: "", status: .waiting, updatedAt: now, metadata: [:]
        )
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [project, task, sibling, gate],
            edges: [
                WorkMapEdge(id: .init(rawValue: "contains:task"), sourceID: project.id, targetID: task.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "contains:sibling"), sourceID: task.id, targetID: sibling.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "contains:gate"), sourceID: task.id, targetID: gate.id, relationship: .contains, updatedAt: now)
            ]
        )
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: snapshot),
            preferences: ephemeralPreferences()
        )
        await store.load()
        store.focusProject(project.id)

        let siblingStart = try #require(store.layout.positions[sibling.id])
        store.beginDrag(sibling.id)
        store.updateDrag(sibling.id, translation: .init(x: 20, y: 0))
        store.updateDrag(sibling.id, translation: .init(x: 0, y: 0))
        let exploratorySibling = try #require(store.layout.positions[sibling.id])
        #expect(exploratorySibling == siblingStart)

        store.beginDrag(gate.id)
        store.updateDrag(gate.id, translation: .init(x: 31, y: 17))
        store.pin(gate.id)
        let pinnedGate = try #require(store.layout.positions[gate.id])
        let taskAnchor = try #require(store.layout.positions[task.id])

        let inserted = WorkMapNode(
            id: "attempt:a", kind: .agentAttempt, projectID: projectID, parentID: task.id,
            title: "Inserted agent", subtitle: "", status: .running, updatedAt: now.addingTimeInterval(1), metadata: [:]
        )
        #expect(store.apply(.init(sequence: 2, mutation: .upsertNode(inserted))) == .applied)

        let insertedPosition = try #require(store.layout.positions[inserted.id])
        #expect(insertedPosition != exploratorySibling)
        #expect(!WorkMapNodeDimensions.rectanglesIntersect(
            insertedPosition, kind: inserted.kind,
            exploratorySibling, kind: sibling.kind
        ))
        #expect(store.layout.positions[sibling.id] == exploratorySibling)
        #expect(store.layout.positions[gate.id] == pinnedGate)
        #expect(store.layout.pinnedNodeIDs.contains(gate.id))
        #expect(store.layout.positions[task.id] == taskAnchor)
    }

    @Test("Confirmed cluster settling is immediate for Reduce Motion and safely interrupted by drag")
    func confirmedClusterReduceMotionAndInterruption() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        func node(_ id: WorkMapNodeID, kind: WorkMapNodeKind, parent: WorkMapNodeID?) -> WorkMapNode {
            WorkMapNode(
                id: id, kind: kind, projectID: projectID, parentID: parent,
                title: id.rawValue, subtitle: "", status: .running, updatedAt: now, metadata: [:]
            )
        }
        let project = node("project:test", kind: .project, parent: nil)
        let task = node("task:active", kind: .taskRun, parent: project.id)
        let parent = node("attempt:parent", kind: .agentAttempt, parent: task.id)
        let child = node("attempt:child", kind: .agentAttempt, parent: parent.id)
        let snapshot = WorkMapSnapshot(
            sequence: 1, generatedAt: now, nodes: [project, task, parent, child],
            edges: [
                WorkMapEdge(id: .init(rawValue: "e1"), sourceID: project.id, targetID: task.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "e2"), sourceID: task.id, targetID: parent.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "e3"), sourceID: parent.id, targetID: child.id, relationship: .delegatesTo, updatedAt: now)
            ]
        )
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: snapshot),
            preferences: ephemeralPreferences()
        )
        await store.load()
        store.focusProject(project.id)
        let childStart = try #require(store.layout.positions[child.id])

        store.setReduceMotion(true)
        var changedParent = parent
        changedParent.status = .waiting
        #expect(store.apply(.init(sequence: 2, mutation: .upsertNode(changedParent))) == .applied)
        let immediate = try #require(store.layout.positions[child.id])
        #expect(immediate != childStart)
        #expect(hypot(immediate.x - childStart.x, immediate.y - childStart.y) <= WorkMapPhysicsEngine.neighbourMaximumStep)

        store.setReduceMotion(false)
        changedParent.status = .running
        #expect(store.apply(.init(sequence: 3, mutation: .upsertNode(changedParent))) == .applied)
        await Task.yield()
        store.beginDrag(child.id)
        store.updateDrag(child.id, translation: .init(x: 0, y: 0))
        let interrupted = try #require(store.layout.positions[child.id])
        try await Task.sleep(for: .milliseconds(40))
        #expect(store.layout.positions[child.id] == interrupted)
    }

    @Test("Expansion ownership clears on invalidated focus and direct project switches")
    func expansionOwnershipIsProjectScoped() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectAID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        let projectBID = UUID(uuidString: "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB")!
        func node(
            _ id: WorkMapNodeID,
            kind: WorkMapNodeKind,
            projectID: UUID,
            parent: WorkMapNodeID?,
            status: WorkMapNodeStatus
        ) -> WorkMapNode {
            WorkMapNode(
                id: id, kind: kind, projectID: projectID, parentID: parent,
                title: id.rawValue, subtitle: "", status: status, updatedAt: now, metadata: [:]
            )
        }
        let projectA = node("project:a", kind: .project, projectID: projectAID, parent: nil, status: .completed)
        let taskA = node("task:a", kind: .taskRun, projectID: projectAID, parent: projectA.id, status: .completed)
        let attemptA = node("attempt:a", kind: .agentAttempt, projectID: projectAID, parent: taskA.id, status: .completed)
        let projectB = node("project:b", kind: .project, projectID: projectBID, parent: nil, status: .running)
        let taskB = node("task:b", kind: .taskRun, projectID: projectBID, parent: projectB.id, status: .running)
        let snapshot = WorkMapSnapshot(
            sequence: 1,
            generatedAt: now,
            nodes: [projectA, taskA, attemptA, projectB, taskB],
            edges: [
                WorkMapEdge(id: .init(rawValue: "a1"), sourceID: projectA.id, targetID: taskA.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "a2"), sourceID: taskA.id, targetID: attemptA.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "b1"), sourceID: projectB.id, targetID: taskB.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "cross"), sourceID: attemptA.id, targetID: projectB.id, relationship: .handsOffTo, updatedAt: now)
            ]
        )

        func expandedStore() async throws -> WorkMapStore {
            let store = WorkMapStore(
                repository: PreviewWorkMapRepository(snapshot: snapshot),
                preferences: ephemeralPreferences(),
                renderBudget: .init(maxNodes: 4, maxEdges: 6)
            )
            await store.load()
            var all = store.filter
            all.timeRange = .all
            store.updateFilter(all)
            store.focusProject(projectA.id)
            let group = try #require(store.projection.nodes.first { $0.kind == .historyGroup && $0.projectID == projectAID })
            store.select(group.id)
            store.focusSelection()
            #expect(store.projection.expandedGroup?.id == group.id)
            return store
        }

        let switched = try await expandedStore()
        #expect(switched.projection.nodes.contains { $0.id == projectB.id })
        switched.focusProject(projectB.id)
        #expect(switched.mode == .project(projectB.id))
        #expect(switched.projectionExpansion == .none)
        #expect(switched.projection.expandedGroup == nil)

        let filtered = try await expandedStore()
        var onlyB = filtered.filter
        onlyB.projectID = projectBID
        filtered.updateFilter(onlyB)
        #expect(filtered.mode == .constellation)
        #expect(filtered.projectionExpansion == .none)
        filtered.focusProject(projectB.id)
        onlyB.projectID = nil
        filtered.updateFilter(onlyB)
        #expect(filtered.mode == .project(projectB.id))
        #expect(filtered.projection.expandedGroup == nil)
        #expect(filtered.projection.nodes.contains { $0.id == taskB.id })
    }

    @Test("Leaving an expanded project immediately restores the unexpanded constellation")
    func clearFocusRebuildsBaseProjection() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectAID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        let projectBID = UUID(uuidString: "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB")!
        let projectCID = UUID(uuidString: "CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC")!
        func node(
            _ id: WorkMapNodeID,
            kind: WorkMapNodeKind,
            projectID: UUID,
            parent: WorkMapNodeID?,
            status: WorkMapNodeStatus
        ) -> WorkMapNode {
            WorkMapNode(
                id: id, kind: kind, projectID: projectID, parentID: parent,
                title: id.rawValue, subtitle: "", status: status, updatedAt: now, metadata: [:]
            )
        }
        let projectA = node("project:a", kind: .project, projectID: projectAID, parent: nil, status: .completed)
        let taskA = node("task:a", kind: .taskRun, projectID: projectAID, parent: projectA.id, status: .completed)
        let attemptA = node("attempt:a", kind: .agentAttempt, projectID: projectAID, parent: taskA.id, status: .completed)
        let projectB = node("project:b", kind: .project, projectID: projectBID, parent: nil, status: .running)
        let projectC = node("project:c", kind: .project, projectID: projectCID, parent: nil, status: .waiting)
        let snapshot = WorkMapSnapshot(
            sequence: 1, generatedAt: now,
            nodes: [projectA, taskA, attemptA, projectB, projectC],
            edges: [
                WorkMapEdge(id: .init(rawValue: "a1"), sourceID: projectA.id, targetID: taskA.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "a2"), sourceID: taskA.id, targetID: attemptA.id, relationship: .delegatesTo, updatedAt: now)
            ]
        )
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: snapshot),
            preferences: ephemeralPreferences(),
            renderBudget: .init(maxNodes: 4, maxEdges: 4)
        )
        await store.load()
        var all = store.filter
        all.timeRange = .all
        store.updateFilter(all)
        let baseProjects: Set<WorkMapNodeID> = [projectA.id, projectB.id, projectC.id]
        #expect(Set(store.renderedProjection.nodes.map(\.id)) == baseProjects)

        store.focusProject(projectA.id)
        let group = try #require(store.projection.nodes.first { $0.kind == .historyGroup })
        store.select(group.id)
        #expect(store.focusSelection())
        #expect(store.projection.expandedGroup?.id == group.id)
        #expect(Set(store.projection.nodes.filter { $0.kind == .project }.map(\.id)) == [projectA.id])

        store.showFullProject()
        #expect(store.mode == .project(projectA.id))
        #expect(store.projectionExpansion == .none)
        #expect(store.projection.expandedGroup == nil)
        #expect(Set(store.projection.nodes.filter { $0.kind == .project }.map(\.id)) == baseProjects)

        let directExitGroup = try #require(store.projection.nodes.first { $0.kind == .historyGroup })
        store.select(directExitGroup.id)
        #expect(store.focusSelection())
        store.clearFocus()
        #expect(store.mode == .constellation)
        #expect(store.projectionExpansion == .none)
        #expect(store.projection.expandedGroup == nil)
        #expect(Set(store.renderedProjection.nodes.map(\.id)) == baseProjects)

        store.focusProject(projectA.id)
        let escapeGroup = try #require(store.projection.nodes.first { $0.kind == .historyGroup })
        store.select(escapeGroup.id)
        #expect(store.focusSelection())
        store.handleEscape()
        #expect(store.mode == .project(projectA.id))
        #expect(store.projection.expandedGroup == nil)
        #expect(Set(store.projection.nodes.filter { $0.kind == .project }.map(\.id)) == baseProjects)
        store.handleEscape()
        #expect(store.mode == .constellation)
        #expect(Set(store.renderedProjection.nodes.map(\.id)) == baseProjects)
    }

    @Test("Follow recentres every immediate and animated confirmed layout publication")
    func followTracksConfirmedClusterSettling() async throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let projectID = UUID(uuidString: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA")!
        func node(_ id: WorkMapNodeID, kind: WorkMapNodeKind, parent: WorkMapNodeID?) -> WorkMapNode {
            WorkMapNode(
                id: id, kind: kind, projectID: projectID, parentID: parent,
                title: id.rawValue, subtitle: "", status: .running, updatedAt: now, metadata: [:]
            )
        }
        let project = node("project:test", kind: .project, parent: nil)
        let task = node("task:active", kind: .taskRun, parent: project.id)
        let parent = node("attempt:parent", kind: .agentAttempt, parent: task.id)
        let child = node("attempt:child", kind: .agentAttempt, parent: parent.id)
        let snapshot = WorkMapSnapshot(
            sequence: 1, generatedAt: now, nodes: [project, task, parent, child],
            edges: [
                WorkMapEdge(id: .init(rawValue: "e1"), sourceID: project.id, targetID: task.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "e2"), sourceID: task.id, targetID: parent.id, relationship: .contains, updatedAt: now),
                WorkMapEdge(id: .init(rawValue: "e3"), sourceID: parent.id, targetID: child.id, relationship: .delegatesTo, updatedAt: now)
            ]
        )
        let store = WorkMapStore(
            repository: PreviewWorkMapRepository(snapshot: snapshot),
            preferences: ephemeralPreferences()
        )
        await store.load()
        store.focusProject(project.id)
        store.select(child.id)
        store.followSelected()

        func expectCentred(sourceLocation: SourceLocation = #_sourceLocation) {
            guard let point = store.layout.positions[child.id] else {
                Issue.record("Followed node lost its published position", sourceLocation: sourceLocation)
                return
            }
            let expected = WorkMapPoint(
                x: -(point.x - store.layoutCentre.x) * store.viewport.scale,
                y: -(point.y - store.layoutCentre.y) * store.viewport.scale
            )
            #expect(abs(store.viewport.offset.x - expected.x) < 0.000_001, sourceLocation: sourceLocation)
            #expect(abs(store.viewport.offset.y - expected.y) < 0.000_001, sourceLocation: sourceLocation)
        }

        expectCentred()
        store.setReduceMotion(true)
        var changedParent = parent
        changedParent.status = .waiting
        #expect(store.apply(.init(sequence: 2, mutation: .upsertNode(changedParent))) == .applied)
        expectCentred()

        store.setReduceMotion(false)
        changedParent.status = .running
        #expect(store.apply(.init(sequence: 3, mutation: .upsertNode(changedParent))) == .applied)
        for _ in 0..<5 {
            try await Task.sleep(for: .milliseconds(20))
            expectCentred()
        }
        try await Task.sleep(for: .milliseconds(1_100))
        expectCentred()
        #expect(store.isFollowing)
    }
}

private func ephemeralPreferences() -> WorkMapPreferencesStore {
    WorkMapPreferencesStore(
        defaults: UserDefaults(suiteName: "AgentOS.WorkMapStoreTests.\(UUID().uuidString)")!
    )
}

private actor SnapshotGate {
    private(set) var hasStarted = false
    private var continuation: CheckedContinuation<Void, Never>?

    func wait() async {
        hasStarted = true
        await withCheckedContinuation { continuation in
            self.continuation = continuation
        }
    }

    func open() {
        continuation?.resume()
        continuation = nil
    }
}

private struct DeferredSnapshotRepository: WorkMapRepository {
    let gate: SnapshotGate

    func loadSnapshot() async throws -> WorkMapSnapshot {
        await gate.wait()
        return PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish() }
    }
}

private struct SensitiveError: Error, LocalizedError {
    let errorDescription: String?

    init(_ description: String) {
        errorDescription = description
    }
}

private struct FailingSnapshotRepository: WorkMapRepository {
    let error: SensitiveError

    func loadSnapshot() async throws -> WorkMapSnapshot {
        throw error
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish() }
    }
}

private struct FailingEventRepository: WorkMapRepository {
    let error: SensitiveError

    func loadSnapshot() async throws -> WorkMapSnapshot {
        PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000))
    }

    func events(after sequence: Int64) -> AsyncThrowingStream<WorkMapEvent, Error> {
        AsyncThrowingStream { $0.finish(throwing: error) }
    }
}
