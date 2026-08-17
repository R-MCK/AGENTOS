import { Minus, RefreshCw, Search, X, ZoomIn } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { WorkMapController } from "../use-work-map-controller"

export function WorkMapControls({ controller }: { controller: WorkMapController }) {
  const [resetOpen, setResetOpen] = useState(false)
  const resetButtonRef = useRef<HTMLButtonElement>(null)
  const restoreResetFocus = () => requestAnimationFrame(() => resetButtonRef.current?.focus())
  const closeReset = () => { setResetOpen(false); restoreResetFocus() }
  const zoomAtPointer = (factor: number, event: React.MouseEvent<HTMLButtonElement>) => controller.zoomViewport(factor, { x: event.clientX, y: event.clientY })
  return (
    <section aria-label="Work map controls" className="work-map-controls">
      <label className="work-map-search"><Search aria-hidden="true" /><span className="sr-only">Search work map</span><Input aria-label="Search work map" onChange={event => controller.updateFilter({ query: event.target.value })} placeholder="Search work" value={controller.filter.query} /></label>
      <label className="work-map-range"><span>Time range</span><select aria-label="Time range" onChange={event => controller.updateFilter({ timeRange: event.target.value as typeof controller.filter.timeRange })} value={controller.filter.timeRange}><option value="live">Live</option><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option><option value="all">All time</option></select></label>
      {controller.hasActiveFilters ? <Button onClick={() => controller.clearFilters()} size="sm" type="button" variant="outline"><X data-icon="inline-start" />Clear filters</Button> : null}
      <div className="work-map-zoom" aria-label="Viewport controls">
        <Button aria-label="Zoom out" onClick={event => zoomAtPointer(0.9, event)} size="icon-sm" type="button" variant="outline"><Minus data-icon="inline-start" /></Button>
        <Button aria-label="Zoom in" onClick={event => zoomAtPointer(1.1, event)} size="icon-sm" type="button" variant="outline"><ZoomIn data-icon="inline-start" /></Button>
        <Button onClick={() => controller.recenterViewport()} size="sm" type="button" variant="outline"><RefreshCw data-icon="inline-start" />Recenter</Button>
        <Button aria-haspopup="dialog" onClick={() => setResetOpen(true)} ref={resetButtonRef} size="sm" type="button" variant="outline">Reset layout</Button>
      </div>
      <Dialog open={resetOpen} onOpenChange={nextOpen => nextOpen ? setResetOpen(true) : closeReset()}>
        <DialogPortal><DialogOverlay /><DialogContent aria-describedby="work-map-reset-description"><DialogTitle>Reset work map layout?</DialogTitle><DialogDescription id="work-map-reset-description">This clears saved node pins and restores this scene’s default layout.</DialogDescription>
          <div className="dialog-actions"><DialogClose render={<Button type="button" variant="ghost" />} onClick={closeReset}>Cancel</DialogClose><Button onClick={() => { controller.resetLayout(); closeReset() }} type="button">Reset layout</Button></div>
        </DialogContent></DialogPortal>
      </Dialog>
    </section>
  )
}
