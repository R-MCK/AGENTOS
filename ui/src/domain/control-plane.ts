import type { ControlPlaneSnapshotV1 } from "./control-plane-v1"

export type ControlPlaneSnapshot = ControlPlaneSnapshotV1
export type ShadowTicket = ControlPlaneSnapshotV1["tickets"][number]
export type ShadowBlocker = ControlPlaneSnapshotV1["inboxItems"][number]

export function shadowStageLabel(stage: ShadowTicket["stage"]): string {
  switch (stage) {
    case "shadow_would_dispatch": return "Shadow candidate"
    case "shadow_held": return "Shadow held"
    case "shadow_needs_attention": return "Shadow needs attention"
  }
}

export function availabilityLabel(value: number | null): string {
  return value === null ? "Unavailable" : String(value)
}
