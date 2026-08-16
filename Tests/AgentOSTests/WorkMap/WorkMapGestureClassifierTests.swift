import Foundation
import Testing
@testable import AgentOS

@Suite("Work Map gestures and viewport")
struct WorkMapGestureClassifierTests {
    @Test("Eight points distinguishes click from drag")
    func dragThreshold() {
        #expect(WorkMapGestureClassifier.classify(dx: 5, dy: 5) == .clickCandidate)
        #expect(WorkMapGestureClassifier.classify(dx: 7.999, dy: 0) == .clickCandidate)
        #expect(WorkMapGestureClassifier.classify(dx: 8, dy: 0) == .drag)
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
}
