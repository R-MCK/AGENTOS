import type { ControlPlaneSnapshotV1 } from "./control-plane-v1"

export type ControlPlanePolicy = Readonly<{ sourceLabel: string; authorityLabel: string; bannerCopy: string }>

export function controlPlanePolicy(snapshot: Pick<ControlPlaneSnapshotV1, "source" | "availability" | "freshness">): ControlPlanePolicy {
  const sourceLabel = snapshot.source.kind === "factory_shadow" || snapshot.source.kind === "factory_shadow_fixture" ? "Repository fixture — FileCopia shadow" : "Repository fixture — Work Map budget"
  const freshness = snapshot.freshness.complete ? "Snapshot is complete for its declared fixture source." : "Source poll is incomplete; values may be unavailable or stale."
  return { sourceLabel, authorityLabel: "Read-only fixture; mutations are disabled", bannerCopy: `${freshness} Ticket stages are shadow candidates only.` }
}
