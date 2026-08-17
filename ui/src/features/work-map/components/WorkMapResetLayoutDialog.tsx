import { useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog"
import type { WorkMapController } from "../use-work-map-controller"

type WorkMapResetLayoutDialogProps = Readonly<{
  controller: WorkMapController
  children: (open: () => void, triggerRef: React.RefObject<HTMLButtonElement | null>) => ReactNode
}>

/** Keeps every layout reset behind the same accessible confirmation and focus return. */
export function WorkMapResetLayoutDialog({ controller, children }: WorkMapResetLayoutDialogProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const restoreTriggerFocus = () => requestAnimationFrame(() => triggerRef.current?.focus())
  const close = () => { setOpen(false); restoreTriggerFocus() }
  return <>
    {children(() => setOpen(true), triggerRef)}
    <Dialog open={open} onOpenChange={nextOpen => nextOpen ? setOpen(true) : close()}>
      <DialogPortal><DialogOverlay /><DialogContent aria-describedby="work-map-reset-description"><DialogTitle>Reset work map layout?</DialogTitle><DialogDescription id="work-map-reset-description">This clears saved node pins and restores this scene’s default layout.</DialogDescription>
        <div className="dialog-actions"><DialogClose render={<Button type="button" variant="ghost" />} onClick={close}>Cancel</DialogClose><Button onClick={() => { controller.resetLayout(); close() }} type="button">Reset layout</Button></div>
      </DialogContent></DialogPortal>
    </Dialog>
  </>
}
