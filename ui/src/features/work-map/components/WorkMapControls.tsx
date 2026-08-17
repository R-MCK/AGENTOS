import { Minus, RefreshCw, Search, X, ZoomIn } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapResetLayoutDialog } from "./WorkMapResetLayoutDialog"

export function WorkMapControls({ controller }: { controller: WorkMapController }) {
  return (
    <section aria-label="Work map controls" className="work-map-controls">
      <label className="work-map-search"><Search aria-hidden="true" /><span className="sr-only">Search work map</span><Input aria-label="Search work map" onChange={event => controller.updateFilter({ query: event.target.value })} placeholder="Search work" value={controller.filter.query} /></label>
      <label className="work-map-range"><span>Time range</span><select aria-label="Time range" onChange={event => controller.updateFilter({ timeRange: event.target.value as typeof controller.filter.timeRange })} value={controller.filter.timeRange}><option value="live">Live</option><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option><option value="all">All time</option></select></label>
      {controller.hasActiveFilters ? <Button onClick={() => controller.clearFilters()} size="sm" type="button" variant="outline"><X data-icon="inline-start" />Clear filters</Button> : null}
      <div className="work-map-zoom" aria-label="Viewport controls">
        <Button aria-label="Zoom out" onClick={() => controller.zoomViewport(0.9, controller.viewportPointerAnchor)} size="icon-sm" type="button" variant="outline"><Minus data-icon="inline-start" /></Button>
        <Button aria-label="Zoom in" onClick={() => controller.zoomViewport(1.1, controller.viewportPointerAnchor)} size="icon-sm" type="button" variant="outline"><ZoomIn data-icon="inline-start" /></Button>
        <Button onClick={() => controller.recenterViewport()} size="sm" type="button" variant="outline"><RefreshCw data-icon="inline-start" />Recenter</Button>
        <WorkMapResetLayoutDialog controller={controller}>{(open, triggerRef) => <Button aria-haspopup="dialog" onClick={open} ref={triggerRef} size="sm" type="button" variant="outline">Reset layout</Button>}</WorkMapResetLayoutDialog>
      </div>
    </section>
  )
}
