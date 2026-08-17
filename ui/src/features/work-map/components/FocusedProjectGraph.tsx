import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapGraphStage } from "./WorkMapGraphStage"

export function FocusedProjectGraph({ controller }: { controller: WorkMapController }) {
  const project = controller.projection.nodes.find(node => node.id === (controller.scene.kind === "project" ? controller.scene.projectNodeID : ""))
  return <section aria-label={`${project?.title ?? "Project"} work graph`} className="work-map-scene"><h2>{project?.title ?? "Project"} work graph</h2><WorkMapGraphStage controller={controller} /></section>
}
