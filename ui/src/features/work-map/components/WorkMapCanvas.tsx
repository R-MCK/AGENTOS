import type { GraphEdge } from "../domain/graph"
import type { WorkMapPoint } from "../domain/geometry"

type WorkMapCanvasProps = Readonly<{
  edges: readonly GraphEdge[]
  positions: Readonly<Record<string, WorkMapPoint>>
  viewport: Readonly<{ width: number; height: number }>
  scale: number
}>

/** Decorative edge layer; semantic graph controls remain regular HTML buttons above it. */
export function WorkMapCanvas({ edges, positions, viewport, scale }: WorkMapCanvasProps) {
  const width = Math.max(1, Math.round(viewport.width / scale))
  const height = Math.max(1, Math.round(viewport.height / scale))
  const viewBox = `${-width / 2} ${-height / 2} ${width} ${height}`
  return (
    <svg aria-hidden="true" aria-label="Work map canvas" className="work-map-canvas" focusable="false" height={height} viewBox={viewBox} width={width}>
      <defs>
        <pattern id="work-map-grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" className="work-map-grid-line" fill="none" /></pattern>
        <marker id="work-map-arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z" className="work-map-arrowhead" /></marker>
      </defs>
      <rect x={-width / 2} y={-height / 2} width={width} height={height} fill="url(#work-map-grid)" />
      {edges.map(edge => {
        const from = positions[edge.sourceID]
        const to = positions[edge.targetID]
        if (!from || !to) return null
        const middle = (from.x + to.x) / 2
        return <path key={edge.id} className={`work-map-edge work-map-edge--${edge.relationship}`} data-relationship={edge.relationship} data-testid={`work-map-edge-${edge.id}`} d={`M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`} markerEnd="url(#work-map-arrowhead)" />
      })}
    </svg>
  )
}
