import SwiftUI

enum WorkMapGestureClassification: Equatable, Sendable {
    case clickCandidate
    case drag
}

enum WorkMapGestureClassifier {
    static let dragThreshold = 8.0

    static func classify(dx: Double, dy: Double) -> WorkMapGestureClassification {
        hypot(dx, dy) >= dragThreshold ? .drag : .clickCandidate
    }
}

enum WorkMapViewportTransform {
    static let scaleRange = 0.35...2.5

    static func pan(_ viewport: WorkMapViewport, by translation: WorkMapPoint) -> WorkMapViewport {
        WorkMapViewport(
            offset: WorkMapPoint(
                x: viewport.offset.x + translation.x,
                y: viewport.offset.y + translation.y
            ),
            scale: viewport.scale
        )
    }

    static func zoom(
        _ viewport: WorkMapViewport,
        by factor: Double,
        anchoredAt anchor: WorkMapPoint
    ) -> WorkMapViewport {
        guard factor.isFinite, factor > 0 else { return viewport }
        let sceneAnchor = scenePoint(at: anchor, viewport: viewport)
        let scale = min(max(viewport.scale * factor, scaleRange.lowerBound), scaleRange.upperBound)
        return WorkMapViewport(
            offset: WorkMapPoint(
                x: anchor.x - sceneAnchor.x * scale,
                y: anchor.y - sceneAnchor.y * scale
            ),
            scale: scale
        )
    }

    static func scenePoint(at screenPoint: WorkMapPoint, viewport: WorkMapViewport) -> WorkMapPoint {
        WorkMapPoint(
            x: (screenPoint.x - viewport.offset.x) / viewport.scale,
            y: (screenPoint.y - viewport.offset.y) / viewport.scale
        )
    }
}

struct WorkMapNodeGestureModifier: ViewModifier {
    let select: () -> Void
    let focus: (() -> Void)?
    let beginDrag: () -> Void
    let updateDrag: (DragGesture.Value) -> Void
    let endDrag: (DragGesture.Value) -> Void
    @State private var isDragging = false

    func body(content: Content) -> some View {
        let drag = DragGesture(minimumDistance: 0, coordinateSpace: .local)
            .onChanged { value in
                let classification = WorkMapGestureClassifier.classify(
                    dx: value.translation.width,
                    dy: value.translation.height
                )
                guard isDragging || classification == .drag else { return }
                if !isDragging {
                    isDragging = true
                    beginDrag()
                }
                updateDrag(value)
            }
            .onEnded { value in
                guard isDragging else { return }
                isDragging = false
                endDrag(value)
            }
        let exclusiveTaps = TapGesture(count: 2)
            .onEnded { focus?() }
            .exclusively(before: TapGesture(count: 1).onEnded(select))

        content
            .gesture(exclusiveTaps)
            .simultaneousGesture(drag)
    }
}

extension View {
    func workMapNodeGesture(
        select: @escaping () -> Void,
        focus: (() -> Void)?,
        beginDrag: @escaping () -> Void,
        updateDrag: @escaping (DragGesture.Value) -> Void,
        endDrag: @escaping (DragGesture.Value) -> Void
    ) -> some View {
        modifier(
            WorkMapNodeGestureModifier(
                select: select,
                focus: focus,
                beginDrag: beginDrag,
                updateDrag: updateDrag,
                endDrag: endDrag
            )
        )
    }
}
