import type { GraphEdge } from "../domain/graph"
import type { WorkMapPoint } from "../domain/geometry"

type WorkMapCanvasProps = Readonly<{
  edges: readonly GraphEdge[]
  positions: Readonly<Record<string, WorkMapPoint>>
}>

const offset = (point: WorkMapPoint) => ({ x: point.x + 500, y: point.y + 320 })

/** Decorative edge layer; semantic graph controls remain regular HTML buttons above it. */
export function WorkMapCanvas({ edges, positions }: WorkMapCanvasProps) {
  return (
    <svg aria-hidden="true" aria-label="Work map canvas" className="work-map-canvas" viewBox="0 0 1000 680" preserveAspectRatio="none" focusable="false">
      <defs>
        <pattern id="work-map-grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" className="work-map-grid-line" fill="none" /></pattern>
        <marker id="work-map-arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z" className="work-map-arrowhead" /></marker>
      </defs>
      <rect width="1000" height="680" fill="url(#work-map-grid)" />
      {edges.map(edge => {
        const from = positions[edge.sourceID]
        const to = positions[edge.targetID]
        if (!from || !to) return null
        const start = offset(from)
        const end = offset(to)
        const middle = (start.x + end.x) / 2
        return <path key={edge.id} className="work-map-edge" d={`M ${start.x} ${start.y} C ${middle} ${start.y}, ${middle} ${end.y}, ${end.x} ${end.y}`} markerEnd="url(#work-map-arrowhead)" />
      })}
    </svg>
  )
}
