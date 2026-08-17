import { WorkMapCanvas } from "./WorkMapCanvas"
import { WorkMapNodeButton } from "./WorkMapNodeButton"
import type { WorkMapController } from "../use-work-map-controller"

export function ProjectConstellation({ controller }: { controller: WorkMapController }) {
  const nodes = controller.renderedProjection.nodes
  return <section aria-label="Project constellation" className="work-map-scene"><h2>Project constellation</h2><div className="work-map-viewport"><WorkMapCanvas edges={controller.renderedProjection.edges} positions={controller.layout.positions} />{nodes.map(node => { const position = controller.layout.positions[node.id]; const projectName = controller.projection.nodes.find(candidate => candidate.kind === "project" && candidate.projectID === node.projectID)?.title ?? node.projectID; return position ? <WorkMapNodeButton key={node.id} keyboardFocused={controller.keyboardFocusedNodeID === node.id} node={node} onFocus={controller.establishKeyboardFocus} onSelect={controller.select} position={position} projectName={projectName} selected={controller.selectedNodeID === node.id} /> : null })}</div></section>
}
