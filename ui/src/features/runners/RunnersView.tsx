import { Server } from "lucide-react"
import { SurfaceCard } from "@/components/preview-components"
import type { ControlPlaneSnapshot } from "@/domain/control-plane"
import { FeatureRoute } from "@/features/shared/FeatureRoute"
export function RunnersView({ snapshot }: { snapshot: ControlPlaneSnapshot }) { return <FeatureRoute title="Runners" description="Runner state is not observed by the FileCopia shadow repository fixture."><SurfaceCard className="record-card"><div className="record-heading"><div className="record-icon"><Server size={17} aria-hidden="true" /></div><div><h2>Runner state is not observed</h2><p>No runner health, capacity, activity, or availability claims are exposed.</p></div></div></SurfaceCard>{snapshot.runners.items.length ? null : null}</FeatureRoute> }
