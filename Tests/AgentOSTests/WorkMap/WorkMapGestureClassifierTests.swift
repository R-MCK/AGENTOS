import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map gestures and viewport")
struct WorkMapGestureClassifierTests {
    @Test("Eight points distinguishes click from drag")
    func dragThreshold() {
        #expect(WorkMapGestureClassifier.classify(dx: 5, dy: 5) == .clickCandidate)
        #expect(WorkMapGestureClassifier.classify(dx: 7.99, dy: 0) == .clickCandidate)
        #expect(WorkMapGestureClassifier.classify(dx: 8, dy: 0) == .drag)
    }

    @Test("Intent router emits exactly one single-click outcome")
    func singleClickIsExclusive() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        #expect(router.changed(dx: 0, dy: 0) == [.pressed(true)])
        #expect(router.changed(dx: 7.99, dy: 0).isEmpty)
        let pending = router.ended(at: 1, canFocus: true)
        #expect(pending == [.pressed(false), .scheduleClick(1, after: 0.25)])
        #expect(router.commitClick(1) == [.select])
        #expect(router.commitClick(1).isEmpty)
    }

    @Test("Intent router emits focus just inside the injected interval")
    func doubleClickJustInsideInterval() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = router.changed(dx: 0, dy: 0)
        #expect(router.ended(at: 1, canFocus: true) == [.pressed(false), .scheduleClick(1, after: 0.25)])
        #expect(router.changed(dx: 0, dy: 0) == [.pressed(true)])
        #expect(router.ended(at: 1.249, canFocus: true) == [.pressed(false), .cancelClick(1), .focus])
        #expect(router.commitClick(1).isEmpty)
    }

    @Test("Exact injected interval is classified as two single clicks")
    func exactBoundaryIsTwoSingles() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = router.changed(dx: 0, dy: 0)
        _ = router.ended(at: 1, canFocus: true)
        _ = router.changed(dx: 0, dy: 0)
        #expect(
            router.ended(at: 1.25, canFocus: true) == [
                .pressed(false), .cancelClick(1), .select, .scheduleClick(2, after: 0.25)
            ]
        )
        #expect(router.commitClick(2) == [.select])
    }

    @Test("Exact-boundary timer-first and pointer-up-first orders converge to two selects")
    func exactBoundaryOrderingConverges() {
        var pointerUpFirst = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = pointerUpFirst.changed(dx: 0, dy: 0)
        _ = pointerUpFirst.ended(at: 1, canFocus: true)
        _ = pointerUpFirst.changed(dx: 0, dy: 0)
        let pointerUpActions = pointerUpFirst.ended(at: 1.25, canFocus: true)
            + pointerUpFirst.commitClick(2)

        var timerFirst = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = timerFirst.changed(dx: 0, dy: 0)
        _ = timerFirst.ended(at: 1, canFocus: true)
        let timerActions = timerFirst.commitClick(1)
        _ = timerFirst.changed(dx: 0, dy: 0)
        let timerFirstActions = timerActions
            + timerFirst.ended(at: 1.25, canFocus: true)
            + timerFirst.commitClick(2)

        #expect(pointerUpActions.filter(\.isTerminalIntent) == [.select, .select])
        #expect(timerFirstActions.filter(\.isTerminalIntent) == [.select, .select])
    }

    @Test("Outside injected interval commits first click before scheduling second")
    func twoSinglesJustOutsideInterval() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = router.changed(dx: 0, dy: 0)
        #expect(router.ended(at: 1, canFocus: true) == [.pressed(false), .scheduleClick(1, after: 0.25)])
        _ = router.changed(dx: 0, dy: 0)
        #expect(
            router.ended(at: 1.26, canFocus: true) == [
                .pressed(false), .cancelClick(1), .select, .scheduleClick(2, after: 0.25)
            ]
        )
        #expect(router.commitClick(1).isEmpty)
        #expect(router.commitClick(2) == [.select])
    }

    @Test("Intent router emits drag only at the exact threshold")
    func dragIsExclusive() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        #expect(router.changed(dx: 0, dy: 0) == [.pressed(true)])
        #expect(router.changed(dx: 7.99, dy: 0).isEmpty)
        #expect(router.changed(dx: 8, dy: 0) == [.beginDrag, .updateDrag])
        #expect(router.changed(dx: 12, dy: 0) == [.updateDrag])
        #expect(router.ended(at: 1, canFocus: true) == [.pressed(false), .endDrag])
    }

    @Test("Nodes without focus do not defer click or claim a focus action")
    func noFocusFallsBackToSelection() {
        var router = WorkMapPointerIntentRouter(doubleClickInterval: 0.25)
        _ = router.changed(dx: 0, dy: 0)
        #expect(router.ended(at: 1, canFocus: false) == [.pressed(false), .select])
    }

    @Test("Pan changes only viewport offset")
    func purePan() {
        let initial = WorkMapViewport(offset: .init(x: 10, y: 20), scale: 1.4)
        let result = WorkMapViewportTransform.pan(initial, by: .init(x: 7, y: -3))
        #expect(result == WorkMapViewport(offset: .init(x: 17, y: 17), scale: 1.4))
    }

    @Test("Zoom clamps and preserves the scene point beneath its anchor")
    func anchoredZoom() {
        let viewport = WorkMapViewport(offset: .init(x: 31, y: -18), scale: 1.2)
        let anchor = WorkMapPoint(x: 240, y: 170)
        let before = WorkMapViewportTransform.scenePoint(at: anchor, viewport: viewport)
        let zoomed = WorkMapViewportTransform.zoom(viewport, by: 1.7, anchoredAt: anchor)
        let after = WorkMapViewportTransform.scenePoint(at: anchor, viewport: zoomed)
        #expect(abs(before.x - after.x) < 0.000_001)
        #expect(abs(before.y - after.y) < 0.000_001)
        #expect(zoomed.scale == 2.04)
        #expect(WorkMapViewportTransform.zoom(viewport, by: 10, anchoredAt: anchor).scale == 2.5)
        #expect(WorkMapViewportTransform.zoom(viewport, by: 0.01, anchoredAt: anchor).scale == 0.35)
    }

    @Test("Initial framing fits focused nodes around header, legend, and inspector width")
    func initialFocusedFramingFitsAvailableCanvas() {
        let nodes = PreviewWorkMapFixture.snapshot(now: Date(timeIntervalSince1970: 1_700_000_000)).nodes
            .filter { $0.projectID == UUID(uuidString: "A20D5E6B-7C85-4C8E-87DF-5793D6A3F901")! }
        let projection = WorkMapProjection(nodes: nodes, edges: [])
        let layout = StructuredLayoutEngine.canonicalLayout(
            for: projection,
            mode: .project("project:filecopia-dms"),
            pins: [:]
        )
        let xValues = layout.positions.values.map(\.x)
        let yValues = layout.positions.values.map(\.y)
        let sceneCentre = WorkMapPoint(
            x: ((xValues.min() ?? 0) + (xValues.max() ?? 0)) / 2,
            y: ((yValues.min() ?? 0) + (yValues.max() ?? 0)) / 2
        )
        let available = WorkMapSize(width: 662, height: 624)
        let insets = WorkMapInsets(top: 112, leading: 24, bottom: 76, trailing: 24)
        let viewport = WorkGraphInitialFraming.viewport(
            nodes: nodes,
            positions: layout.positions,
            sceneCentre: sceneCentre,
            availableSize: available,
            insets: insets
        )

        #expect(viewport.scale >= 0.35)
        #expect(viewport.scale <= 1)
        #expect(WorkGraphInitialFraming.allNodeFramesFit(
            nodes: nodes,
            positions: layout.positions,
            sceneCentre: sceneCentre,
            viewport: viewport,
            availableSize: available,
            insets: insets
        ))
    }
}

private extension WorkMapPointerIntentAction {
    var isTerminalIntent: Bool {
        self == .select || self == .focus
    }
}
