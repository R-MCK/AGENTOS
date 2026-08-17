import { Minus, RefreshCw, Search, SlidersHorizontal, X, ZoomIn } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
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
  const timeRangeLabels = { live: "Live", "24h": "24 hours", "7d": "7 days", "30d": "30 days", all: "All time" } as const

  return (
    <section aria-label="Work map controls" className="work-map-controls">
      <label className="work-map-search"><Search aria-hidden="true" /><span className="sr-only">Search work map</span><Input aria-label="Search work map" onChange={event => controller.updateFilter({ query: event.target.value })} placeholder="Search work" value={controller.filter.query} /></label>
      <div className="work-map-range"><span>Time range</span><Select onValueChange={value => controller.updateFilter({ timeRange: value as typeof controller.filter.timeRange })} value={controller.filter.timeRange}><SelectTrigger aria-label="Time range"><SelectValue>{timeRangeLabels[controller.filter.timeRange]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="live">Live</SelectItem><SelectItem value="24h">24 hours</SelectItem><SelectItem value="7d">7 days</SelectItem><SelectItem value="30d">30 days</SelectItem><SelectItem value="all">All time</SelectItem></SelectContent></Select></div>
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
            {statusOptions.map(option => <div data-filter-option="" data-unavailable={String(!option.available)} key={option.value}><Checkbox aria-label={option.label} checked={controller.filter.statuses.has(option.value)} onCheckedChange={checked => {
              const statuses = new Set(controller.filter.statuses)
              if (checked) statuses.add(option.value)
              else statuses.delete(option.value)
              controller.updateFilter({ statuses })
            }} /><span>{option.label}</span></div>)}
          </div>
        </fieldset>
        <fieldset className="work-map-filter-group">
          <legend>Type</legend>
          <div className="work-map-filter-options">
            {kindOptions.map(option => <div data-filter-option="" data-unavailable={String(!option.available)} key={option.value}><Checkbox aria-label={option.label} checked={controller.filter.kinds.has(option.value)} onCheckedChange={checked => {
              const kinds = new Set(controller.filter.kinds)
              if (checked) kinds.add(option.value)
              else kinds.delete(option.value)
              controller.updateFilter({ kinds })
            }} /><span>{option.label}</span></div>)}
          </div>
        </fieldset>
        <WorkMapFilterSelect label="Project" placeholder="All projects" value={controller.filter.projectID} options={projectOptions} onValueChange={value => controller.updateFilter({ projectID: value })} />
        {workMapEntityFilters.flatMap(config => {
          const options = entityOptions.get(config.key) ?? []
          if (!options.length) return []
          return <WorkMapFilterSelect key={config.key} label={config.label} placeholder={`All ${config.label.toLowerCase()}s`} value={controller.filter[config.key]} options={options} onValueChange={value => controller.updateFilter({ [config.key]: value })} />
        })}
      </div> : null}
    </section>
  )
}

function WorkMapFilterSelect({ label, placeholder, value, options, onValueChange }: {
  label: string
  placeholder: string
  value: string | null
  options: readonly { value: string; label: string }[]
  onValueChange: (value: string | null) => void
}) {
  const selectedLabel = options.find(option => option.value === value)?.label ?? placeholder
  return <div className="work-map-filter-select"><span>{label}</span><Select onValueChange={onValueChange} value={value}><SelectTrigger aria-label={label}><SelectValue>{selectedLabel}</SelectValue></SelectTrigger><SelectContent><SelectItem value={null}>{placeholder}</SelectItem>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
}
