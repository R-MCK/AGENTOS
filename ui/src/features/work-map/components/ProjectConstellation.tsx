import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapGraphStage } from "./WorkMapGraphStage"

export function ProjectConstellation({ controller }: { controller: WorkMapController }) {
  return <section aria-label="Project constellation" className="work-map-scene"><h2>Project constellation</h2><WorkMapGraphStage controller={controller} /></section>
}
