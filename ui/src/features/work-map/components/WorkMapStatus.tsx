import { AlertTriangle, LoaderCircle, PauseCircle, RefreshCw, WifiOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapResetLayoutDialog } from "./WorkMapResetLayoutDialog"

const statusIcon = { loading: LoaderCircle, loaded: LoaderCircle, reconciling: LoaderCircle, stale: WifiOff, failed: AlertTriangle, layout_paused: PauseCircle } as const

export function WorkMapStatus({ controller }: { controller: WorkMapController }) {
  const { code, copy } = controller.status
  const Icon = statusIcon[code]
  if (code === "loaded") return <p className="work-map-status" role="status"><Icon aria-hidden="true" />{copy}</p>
  if (code === "failed") return <section className="work-map-status" role="alert"><Icon aria-hidden="true" /><div><h2>Work map unavailable</h2><p>{copy}</p></div><Button onClick={() => void controller.retry()} size="sm" type="button"><RefreshCw data-icon="inline-start" />Retry</Button></section>
  if (code === "layout_paused") return <section className="work-map-status" role="status"><Icon aria-hidden="true" /><div><h2>Layout paused</h2><p>{copy}</p></div><WorkMapResetLayoutDialog controller={controller}>{(open, triggerRef) => <Button aria-haspopup="dialog" onClick={open} ref={triggerRef} size="sm" type="button" variant="outline">Reset layout</Button>}</WorkMapResetLayoutDialog></section>
  return <section className="work-map-status" role="status"><Icon aria-hidden="true" /><div><strong>{code === "stale" ? "Stale snapshot" : code === "reconciling" ? "Reconciling" : "Loading"}</strong><p>{copy}</p></div></section>
}
