import SwiftUI

struct WorkGraphCanvas: View {
    let nodes: [WorkMapNode]
    let edges: [WorkMapEdge]
    let positions: [WorkMapNodeID: CGPoint]
    let gridOffset: CGPoint
    let gridScale: CGFloat
    let nodeScale: CGFloat

    var body: some View {
        Canvas { context, size in
            drawGrid(in: &context, size: size)

            let nodesByID = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0) })
            for edge in edges.sorted(by: { $0.id.rawValue < $1.id.rawValue }) {
                guard let source = nodesByID[edge.sourceID],
                      let target = nodesByID[edge.targetID],
                      let sourceCentre = positions[source.id],
                      let targetCentre = positions[target.id],
                      let geometry = WorkGraphEdgeGeometry(
                        sourceCentre: sourceCentre,
                        targetCentre: targetCentre,
                        sourceSize: WorkMapNodeGeometry.size(for: source.kind).scaled(by: nodeScale),
                        targetSize: WorkMapNodeGeometry.size(for: target.kind).scaled(by: nodeScale)
                      )
                else { continue }

                let pattern = WorkMapVisualStyle.edgePattern(for: edge.relationship)
                let emphasis = WorkMapVisualStyle.edgeEmphasis(
                    sourceStatus: source.status,
                    targetStatus: target.status
                )
                let role = WorkMapVisualStyle.edgeRole(for: edge.relationship)
                let opacity = emphasis == .faded ? 0.28 : 0.76
                let lineWidth: CGFloat = pattern == .solid ? 2.2 : 1.7
                let dash: [CGFloat] = switch pattern {
                case .solid: []
                case .dashed: [8, 6]
                case .dotDash: [2, 4, 9, 4]
                }

                context.stroke(
                    geometry.path,
                    with: .color(role.color.opacity(opacity)),
                    style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, dash: dash)
                )
                context.fill(
                    geometry.arrowhead,
                    with: .color(role.color.opacity(emphasis == .faded ? 0.35 : 0.9))
                )
            }
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }

    private func drawGrid(in context: inout GraphicsContext, size: CGSize) {
        let spacing = max(24, 36 * gridScale)
        let originX = gridOffset.x.truncatingRemainder(dividingBy: spacing)
        let originY = gridOffset.y.truncatingRemainder(dividingBy: spacing)
        var minor = Path()

        for x in stride(from: originX, through: size.width, by: spacing) {
            minor.move(to: CGPoint(x: x, y: 0))
            minor.addLine(to: CGPoint(x: x, y: size.height))
        }
        for y in stride(from: originY, through: size.height, by: spacing) {
            minor.move(to: CGPoint(x: 0, y: y))
            minor.addLine(to: CGPoint(x: size.width, y: y))
        }

        context.stroke(minor, with: .color(.secondary.opacity(0.09)), lineWidth: 0.7)
    }
}

struct WorkGraphTransform {
    let positions: [WorkMapPoint]
    let size: CGSize
    let viewport: WorkMapViewport

    var scale: CGFloat {
        CGFloat(viewport.scale)
    }

    var gridOffset: CGPoint {
        CGPoint(
            x: size.width / 2 + viewport.offset.x,
            y: size.height / 2 + viewport.offset.y
        )
    }

    func point(_ point: WorkMapPoint) -> CGPoint {
        CGPoint(
            x: size.width / 2 + (point.x - centre.x) * scale + viewport.offset.x,
            y: size.height / 2 + (point.y - centre.y) * scale + viewport.offset.y
        )
    }

    private var centre: WorkMapPoint {
        WorkMapPoint(x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2)
    }

    private var bounds: (minX: Double, maxX: Double, minY: Double, maxY: Double) {
        guard let first = positions.first else { return (0, 0, 0, 0) }
        return positions.dropFirst().reduce((first.x, first.x, first.y, first.y)) { result, point in
            (
                min(result.0, point.x),
                max(result.1, point.x),
                min(result.2, point.y),
                max(result.3, point.y)
            )
        }
    }
}

enum WorkGraphSceneGeometry {
    static func contentSize(
        positions: [WorkMapPoint],
        viewportSize: CGSize,
        scale: CGFloat
    ) -> CGSize {
        guard let first = positions.first else { return viewportSize }
        let bounds = positions.dropFirst().reduce((first.x, first.x, first.y, first.y)) { result, point in
            (
                min(result.0, point.x),
                max(result.1, point.x),
                min(result.2, point.y),
                max(result.3, point.y)
            )
        }
        let graphWidth = CGFloat(bounds.1 - bounds.0) * scale + 440
        let graphHeight = CGFloat(bounds.3 - bounds.2) * scale + 360
        return CGSize(
            width: max(viewportSize.width, graphWidth),
            height: max(viewportSize.height, graphHeight)
        )
    }
}

private extension CGSize {
    func scaled(by scale: CGFloat) -> CGSize {
        CGSize(width: width * scale, height: height * scale)
    }
}

private struct WorkGraphEdgeGeometry {
    let path: Path
    let arrowhead: Path

    init?(
        sourceCentre: CGPoint,
        targetCentre: CGPoint,
        sourceSize: CGSize,
        targetSize: CGSize
    ) {
        let delta = CGVector(dx: targetCentre.x - sourceCentre.x, dy: targetCentre.y - sourceCentre.y)
        let length = hypot(delta.dx, delta.dy)
        guard length.isFinite, length > 20 else { return nil }

        let direction = CGVector(dx: delta.dx / length, dy: delta.dy / length)
        let sourceInset = Self.rectangleIntersection(direction: direction, size: sourceSize)
        let targetInset = Self.rectangleIntersection(
            direction: CGVector(dx: -direction.dx, dy: -direction.dy),
            size: targetSize
        )
        guard sourceInset + targetInset + 12 < length else { return nil }

        let source = CGPoint(
            x: sourceCentre.x + direction.dx * sourceInset,
            y: sourceCentre.y + direction.dy * sourceInset
        )
        let target = CGPoint(
            x: targetCentre.x - direction.dx * targetInset,
            y: targetCentre.y - direction.dy * targetInset
        )
        let curveDistance = max(44, abs(target.x - source.x) * 0.42)
        let curveDirection: CGFloat = target.x >= source.x ? 1 : -1
        let firstControl = CGPoint(x: source.x + curveDistance * curveDirection, y: source.y)
        let secondControl = CGPoint(x: target.x - curveDistance * curveDirection, y: target.y)

        var path = Path()
        path.move(to: source)
        path.addCurve(to: target, control1: firstControl, control2: secondControl)
        self.path = path

        let tangent = CGVector(dx: target.x - secondControl.x, dy: target.y - secondControl.y)
        let tangentLength = max(1, hypot(tangent.dx, tangent.dy))
        let unit = CGVector(dx: tangent.dx / tangentLength, dy: tangent.dy / tangentLength)
        let perpendicular = CGVector(dx: -unit.dy, dy: unit.dx)
        let arrowLength: CGFloat = 10
        let arrowWidth: CGFloat = 5
        var arrowhead = Path()
        arrowhead.move(to: target)
        arrowhead.addLine(to: CGPoint(
            x: target.x - unit.dx * arrowLength + perpendicular.dx * arrowWidth,
            y: target.y - unit.dy * arrowLength + perpendicular.dy * arrowWidth
        ))
        arrowhead.addLine(to: CGPoint(
            x: target.x - unit.dx * arrowLength - perpendicular.dx * arrowWidth,
            y: target.y - unit.dy * arrowLength - perpendicular.dy * arrowWidth
        ))
        arrowhead.closeSubpath()
        self.arrowhead = arrowhead
    }

    private static func rectangleIntersection(direction: CGVector, size: CGSize) -> CGFloat {
        let x = abs(direction.dx) > .ulpOfOne ? size.width / 2 / abs(direction.dx) : .infinity
        let y = abs(direction.dy) > .ulpOfOne ? size.height / 2 / abs(direction.dy) : .infinity
        return min(x, y)
    }
}
