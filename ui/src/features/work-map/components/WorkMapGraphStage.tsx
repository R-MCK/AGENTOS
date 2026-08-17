import { normaliseViewport } from "../domain/geometry"
import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapCanvas } from "./WorkMapCanvas"
import { WorkMapNodeButton } from "./WorkMapNodeButton"

/** The sole rendered coordinate space: canvas paths and semantic node buttons share this stage. */
export function WorkMapGraphStage({ controller }: { controller: WorkMapController }) {
  const viewport = normaliseViewport(controller.viewport)
  const projection = controller.renderedProjection
  return (
    <div className="work-map-viewport">
      <div className="work-map-stage" data-testid="work-map-stage" style={{ transform: `translate(${viewport.offset.x}px, ${viewport.offset.y}px) scale(${viewport.scale})` }}>
        <WorkMapCanvas edges={projection.edges} positions={controller.layout.positions} />
        {projection.nodes.map(node => {
          const position = controller.layout.positions[node.id]
          const projectName = projection.nodes.find(candidate => candidate.kind === "project" && candidate.projectID === node.projectID)?.title ?? node.projectID
          return position ? <WorkMapNodeButton key={node.id} keyboardFocused={controller.keyboardFocusedNodeID === node.id} node={node} onFocus={controller.establishKeyboardFocus} onSelect={controller.select} position={position} projectName={projectName} selected={controller.selectedNodeID === node.id} /> : null
        })}
      </div>
    </div>
  )
}
