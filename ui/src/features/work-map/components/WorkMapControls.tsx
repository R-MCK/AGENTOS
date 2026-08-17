import { Minus, RefreshCw, Search, SlidersHorizontal, X, ZoomIn } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { WorkMapController } from "../use-work-map-controller"
import {
  availableWorkMapEntityOptions,
  availableWorkMapKindOptions,
  availableWorkMapProjectOptions,
  availableWorkMapStatusOptions,
  workMapEntityFilters,
} from "../work-map-filter-options"
import { WorkMapResetLayoutDialog } from "./WorkMapResetLayoutDialog"

export function WorkMapControls({ controller }: { controller: WorkMapController }) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const snapshot = controller.sessionState.snapshot?.workMap
  const projectOptions = useMemo(() => snapshot ? availableWorkMapProjectOptions(snapshot, controller.filter, controller.projectionNow) : [], [controller.filter, controller.projectionNow, snapshot])
  const statusOptions = useMemo(() => snapshot ? availableWorkMapStatusOptions(snapshot, controller.filter, controller.projectionNow) : [], [controller.filter, controller.projectionNow, snapshot])
  const kindOptions = useMemo(() => snapshot ? availableWorkMapKindOptions(snapshot, controller.filter, controller.projectionNow) : [], [controller.filter, controller.projectionNow, snapshot])
  const filterForEntityOptions = useMemo(() => {
    const scene = controller.scene
    if (!snapshot || scene.kind !== "project") return controller.filter
    const project = snapshot.nodes.find(node => node.id === scene.projectNodeID && node.kind === "project")
    return project && controller.filter.projectID === null ? { ...controller.filter, projectID: project.projectID } : controller.filter
  }, [controller.filter, controller.scene, snapshot])
  const entityOptions = useMemo(() => new Map(workMapEntityFilters.map(config => [
    config.key,
    snapshot ? availableWorkMapEntityOptions(snapshot, filterForEntityOptions, config.key, controller.projectionNow) : [],
  ])), [controller.projectionNow, filterForEntityOptions, snapshot])
  const activeFilterCount = controller.filter.statuses.size + controller.filter.kinds.size + [
    controller.filter.projectID,
    controller.filter.taskID,
    controller.filter.agentID,
    controller.filter.runnerID,
    controller.filter.gateID,
  ].filter(Boolean).length

  return (
    <section aria-label="Work map controls" className="work-map-controls">
      <label className="work-map-search"><Search aria-hidden="true" /><span className="sr-only">Search work map</span><Input aria-label="Search work map" onChange={event => controller.updateFilter({ query: event.target.value })} placeholder="Search work" value={controller.filter.query} /></label>
      <label className="work-map-range"><span>Time range</span><select aria-label="Time range" onChange={event => controller.updateFilter({ timeRange: event.target.value as typeof controller.filter.timeRange })} value={controller.filter.timeRange}><option value="live">Live</option><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option><option value="all">All time</option></select></label>
      <Button aria-controls="work-map-filter-panel" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)} size="sm" type="button" variant={activeFilterCount ? "secondary" : "outline"}><SlidersHorizontal data-icon="inline-start" />Filters{activeFilterCount ? ` (${activeFilterCount})` : ""}</Button>
      {controller.hasActiveFilters ? <Button onClick={() => controller.clearFilters()} size="sm" type="button" variant="outline"><X data-icon="inline-start" />Clear filters</Button> : null}
      <div className="work-map-zoom" aria-label="Viewport controls">
        <Button aria-label="Zoom out" onClick={() => controller.zoomViewport(0.9, controller.viewportPointerAnchor)} size="icon-sm" type="button" variant="outline"><Minus data-icon="inline-start" /></Button>
        <Button aria-label="Zoom in" onClick={() => controller.zoomViewport(1.1, controller.viewportPointerAnchor)} size="icon-sm" type="button" variant="outline"><ZoomIn data-icon="inline-start" /></Button>
        <Button onClick={() => controller.recenterViewport()} size="sm" type="button" variant="outline"><RefreshCw data-icon="inline-start" />Recenter</Button>
        <WorkMapResetLayoutDialog controller={controller}>{(open, triggerRef) => <Button aria-haspopup="dialog" onClick={open} ref={triggerRef} size="sm" type="button" variant="outline">Reset layout</Button>}</WorkMapResetLayoutDialog>
      </div>
      {filtersOpen ? <div className="work-map-filter-panel" id="work-map-filter-panel">
        <fieldset className="work-map-filter-group">
          <legend>Status</legend>
          <div className="work-map-filter-options">
            {statusOptions.map(option => <label data-unavailable={String(!option.available)} key={option.value}><input checked={controller.filter.statuses.has(option.value)} onChange={event => {
              const statuses = new Set(controller.filter.statuses)
              if (event.target.checked) statuses.add(option.value)
              else statuses.delete(option.value)
              controller.updateFilter({ statuses })
            }} type="checkbox" />{option.label}</label>)}
          </div>
        </fieldset>
        <fieldset className="work-map-filter-group">
          <legend>Type</legend>
          <div className="work-map-filter-options">
            {kindOptions.map(option => <label data-unavailable={String(!option.available)} key={option.value}><input checked={controller.filter.kinds.has(option.value)} onChange={event => {
              const kinds = new Set(controller.filter.kinds)
              if (event.target.checked) kinds.add(option.value)
              else kinds.delete(option.value)
              controller.updateFilter({ kinds })
            }} type="checkbox" />{option.label}</label>)}
          </div>
        </fieldset>
        <label className="work-map-filter-select"><span>Project</span><select aria-label="Project" onChange={event => controller.updateFilter({ projectID: event.target.value || null })} value={controller.filter.projectID ?? ""}><option value="">All projects</option>{projectOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        {workMapEntityFilters.flatMap(config => {
          const options = entityOptions.get(config.key) ?? []
          if (!options.length) return []
          return <label className="work-map-filter-select" key={config.key}><span>{config.label}</span><select aria-label={config.label} onChange={event => controller.updateFilter({ [config.key]: event.target.value || null })} value={controller.filter[config.key] ?? ""}><option value="">All {config.label.toLowerCase()}s</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        })}
      </div> : null}
    </section>
  )
}
