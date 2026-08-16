import AppKit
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

enum WorkMapPointerIntentAction: Equatable, Sendable {
    case pressed(Bool)
    case beginDrag
    case updateDrag
    case endDrag
    case scheduleClick(Int, after: TimeInterval)
    case cancelClick(Int)
    case select
    case focus
}

struct WorkMapPointerIntentRouter: Sendable {
    private enum Phase: Equatable, Sendable {
        case idle
        case pressed
        case dragging
    }

    let doubleClickInterval: TimeInterval
    private var phase = Phase.idle
    private var pendingClick: (id: Int, endedAt: TimeInterval)?
    private var nextClickID = 1

    init(doubleClickInterval: TimeInterval = NSEvent.doubleClickInterval) {
        self.doubleClickInterval = doubleClickInterval.isFinite && doubleClickInterval > 0
            ? doubleClickInterval
            : 0.5
    }

    mutating func changed(dx: Double, dy: Double) -> [WorkMapPointerIntentAction] {
        var actions: [WorkMapPointerIntentAction] = []
        if phase == .idle {
            phase = .pressed
            actions.append(.pressed(true))
        }

        if phase == .pressed, WorkMapGestureClassifier.classify(dx: dx, dy: dy) == .drag {
            if let pendingClick {
                actions.append(.cancelClick(pendingClick.id))
                self.pendingClick = nil
            }
            phase = .dragging
            actions.append(.beginDrag)
        }
        if phase == .dragging {
            actions.append(.updateDrag)
        }
        return actions
    }

    mutating func ended(at timestamp: TimeInterval, canFocus: Bool) -> [WorkMapPointerIntentAction] {
        switch phase {
        case .idle:
            return []
        case .dragging:
            phase = .idle
            return [.pressed(false), .endDrag]
        case .pressed:
            phase = .idle
            guard canFocus else {
                var actions: [WorkMapPointerIntentAction] = [.pressed(false)]
                if let pendingClick {
                    actions.append(.cancelClick(pendingClick.id))
                    self.pendingClick = nil
                }
                actions.append(.select)
                return actions
            }

            var actions: [WorkMapPointerIntentAction] = [.pressed(false)]
            if let pendingClick {
                let elapsed = timestamp - pendingClick.endedAt
                self.pendingClick = nil
                if elapsed >= 0, elapsed <= doubleClickInterval {
                    return actions + [.cancelClick(pendingClick.id), .focus]
                }
                actions += [.cancelClick(pendingClick.id), .select]
            }

            let id = nextClickID
            nextClickID += 1
            pendingClick = (id, timestamp)
            actions.append(.scheduleClick(id, after: doubleClickInterval))
            return actions
        }
    }

    mutating func commitClick(_ id: Int) -> [WorkMapPointerIntentAction] {
        guard pendingClick?.id == id else { return [] }
        pendingClick = nil
        return [.select]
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
    @State private var intentRouter = WorkMapPointerIntentRouter()
    @State private var pendingClickTask: Task<Void, Never>?
    @State private var isPressed = false

    func body(content: Content) -> some View {
        content
            .scaleEffect(isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.08), value: isPressed)
            .gesture(DragGesture(minimumDistance: 0, coordinateSpace: .local)
            .onChanged { value in
                handle(intentRouter.changed(
                    dx: value.translation.width,
                    dy: value.translation.height
                ), value: value)
            }
            .onEnded { value in
                handle(
                    intentRouter.ended(
                        at: value.time.timeIntervalSinceReferenceDate,
                        canFocus: focus != nil
                    ),
                    value: value
                )
            })
            .onDisappear { pendingClickTask?.cancel() }
    }

    private func handle(_ actions: [WorkMapPointerIntentAction], value: DragGesture.Value?) {
        for action in actions {
            switch action {
            case .pressed(let pressed):
                isPressed = pressed
            case .beginDrag:
                beginDrag()
            case .updateDrag:
                if let value { updateDrag(value) }
            case .endDrag:
                if let value { endDrag(value) }
            case .scheduleClick(let id, let delay):
                pendingClickTask?.cancel()
                pendingClickTask = Task { @MainActor in
                    try? await Task.sleep(for: .seconds(delay))
                    guard !Task.isCancelled else { return }
                    handle(intentRouter.commitClick(id), value: nil)
                }
            case .cancelClick:
                pendingClickTask?.cancel()
                pendingClickTask = nil
            case .select:
                select()
            case .focus:
                focus?()
            }
        }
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
