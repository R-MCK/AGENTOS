import AppKit
import SwiftUI

struct WorkMapScrollWheelModifier: ViewModifier {
    let handler: (CGSize, CGPoint) -> Void

    func body(content: Content) -> some View {
        content.background {
            WorkMapScrollWheelMonitor(handler: handler)
                .allowsHitTesting(false)
        }
    }
}

extension View {
    func workMapScrollWheel(_ handler: @escaping (CGSize, CGPoint) -> Void) -> some View {
        modifier(WorkMapScrollWheelModifier(handler: handler))
    }
}

private struct WorkMapScrollWheelMonitor: NSViewRepresentable {
    let handler: (CGSize, CGPoint) -> Void

    func makeNSView(context: Context) -> ScrollMonitorView {
        ScrollMonitorView(handler: handler)
    }

    func updateNSView(_ view: ScrollMonitorView, context: Context) {
        view.handler = handler
    }

    static func dismantleNSView(_ view: ScrollMonitorView, coordinator: ()) {
        view.stopMonitoring()
    }
}

@MainActor
private final class ScrollMonitorView: NSView {
    var handler: (CGSize, CGPoint) -> Void
    private var monitor: Any?

    init(handler: @escaping (CGSize, CGPoint) -> Void) {
        self.handler = handler
        super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        stopMonitoring()
        guard window != nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { [weak self] event in
            guard let self, event.window === self.window else { return event }
            let point = self.convert(event.locationInWindow, from: nil)
            guard self.bounds.contains(point) else { return event }
            self.handler(
                CGSize(width: event.scrollingDeltaX, height: event.scrollingDeltaY),
                point
            )
            return nil
        }
    }

    func stopMonitoring() {
        if let monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
        }
    }
}
