import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { WorkMapController } from "./use-work-map-controller"
import { FocusedProjectGraph } from "./components/FocusedProjectGraph"
import { ProjectConstellation } from "./components/ProjectConstellation"
import { WorkMapControls } from "./components/WorkMapControls"
import { WorkMapInspector } from "./components/WorkMapInspector"
import { WorkMapStatus } from "./components/WorkMapStatus"
import { controlPlanePolicy } from "@/domain/preview-policy"

import "./work-map.css"

export function WorkMapView({ controller }: { controller: WorkMapController }) {
  const scene = controller.scene
  const aggregate = controller.expansion.requestedGroupID ? controller.projection.nodes.find(node => node.id === controller.expansion.requestedGroupID) : null
  const focusedProject = scene.kind === "project"
    ? controller.projection.nodes.find(node => node.id === scene.projectNodeID) ?? controller.sessionState.snapshot?.workMap.nodes.find(node => node.id === scene.projectNodeID && node.kind === "project")
    : null
  const empty = !controller.renderedProjection.nodes.length
  const unavailable = controller.status.code === "failed"
  const loadingWithoutSnapshot = controller.status.code === "loading" && controller.sessionState.snapshot === null
  return (
    <section aria-label="Work map" className="work-map-view" data-increased-contrast={String(controller.preferences.increasedContrast)} data-reduced-motion={String(controller.preferences.reducedMotion)} data-reduced-transparency={String(controller.preferences.reducedTransparency)}>
      <div className="work-map-heading"><div><p className="section-kicker">Read-only relationship view</p><h1>Work Map</h1><p>Explore bounded control-plane relationships without changing workflow state.</p></div>{controller.sessionState.snapshot ? <span className="status-pill status-pill-info">{controlPlanePolicy(controller.sessionState.snapshot).sourceLabel}</span> : null}</div>
      <WorkMapStatus controller={controller} />
      <WorkMapControls controller={controller} />
      {scene.kind === "project" ? <nav aria-label="Work map breadcrumb" className="work-map-breadcrumb"><Button onClick={() => controller.handleEscape()} size="sm" type="button" variant="link">Project constellation</Button><span aria-hidden="true">/</span><span>{focusedProject?.title ?? "Project"}</span>{aggregate ? <><span aria-hidden="true">/</span><span>{aggregate.title}</span></> : null}</nav> : null}
      {unavailable ? null : loadingWithoutSnapshot ? <Card className="work-map-empty"><CardHeader><CardTitle>Loading work map</CardTitle><CardDescription>Waiting for the first confirmed control-plane snapshot.</CardDescription></CardHeader></Card> : empty ? <Card className="work-map-empty"><CardHeader><CardTitle>No work matches this view</CardTitle><CardDescription>Try clearing filters or wait for a confirmed control-plane snapshot.</CardDescription></CardHeader><CardContent>{controller.hasActiveFilters ? <Button onClick={() => controller.clearFilters()} size="sm" type="button" variant="link">Clear filters</Button> : null}</CardContent></Card> : <div className="work-map-layout">{scene.kind === "constellation" ? <ProjectConstellation controller={controller} /> : <FocusedProjectGraph controller={controller} />}<WorkMapInspector controller={controller} /></div>}
    </section>
  )
}
