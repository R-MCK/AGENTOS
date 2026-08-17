import { Gauge, ShieldAlert, Server } from "lucide-react"
import { EmptyState, MetricCard, SurfaceCard } from "@/components/preview-components"
import { Button } from "@/components/ui/button"
import { availabilityLabel, shadowStageLabel, type ControlPlaneSnapshot } from "@/domain/control-plane"
import { FeatureRoute, type FeatureNavigate } from "@/features/shared/FeatureRoute"

export function OverviewView({ snapshot, navigate }: { snapshot: ControlPlaneSnapshot; navigate: FeatureNavigate }) {
  const firstTicket = snapshot.tickets[0]
  return <FeatureRoute title="Control centre" description="Read-only shadow admission stages; this view does not report operational task execution.">
    {!snapshot.freshness.complete ? <SurfaceCard className="attention-card" role="alert"><div className="attention-copy"><p className="section-kicker">Freshness incomplete</p><h2>Source poll is incomplete</h2><p>Some control-plane values are unavailable until a complete source poll is confirmed.</p></div></SurfaceCard> : null}
    {firstTicket ? <SurfaceCard className="attention-card"><div className="attention-copy"><p className="section-kicker">Shadow admission</p><h2>{firstTicket.identifier}: {firstTicket.title}</h2><p>{shadowStageLabel(firstTicket.stage)}. This is a candidate-stage record only.</p></div><Button type="button" variant="link" onClick={() => navigate("tasks")}>View shadow tickets</Button></SurfaceCard> : <EmptyState title="No shadow tickets" detail="The fixture has no shadow admission records." />}
    <div className="section-heading"><h2>Shadow admission overview</h2></div><div className="metric-grid"><MetricCard title="Shadow candidate" value={availabilityLabel(snapshot.counters.shadowCandidates)} detail="Would-dispatch candidates in the repository fixture" icon={<Gauge size={17} />} /><MetricCard title="Shadow held" value={availabilityLabel(snapshot.counters.shadowHeld)} detail="Candidate stages held outside operational execution" icon={<ShieldAlert size={17} />} /><MetricCard title="Shadow needs attention" value={availabilityLabel(snapshot.counters.shadowNeedsAttention)} detail="Shadow blockers needing evidence or a decision" icon={<ShieldAlert size={17} />} /></div>
    <div className="section-heading"><h2>Unavailable operational counters</h2></div><div className="metric-grid"><MetricCard title="Active tasks" value={availabilityLabel(snapshot.counters.activeTasks)} detail="Operational task state is not available" icon={<Gauge size={17} />} /><MetricCard title="Human review stages" value={availabilityLabel(snapshot.counters.readyForHuman)} detail="Operational task state is not available" icon={<ShieldAlert size={17} />} /><MetricCard title="Runner capacity" value={availabilityLabel(snapshot.counters.onlineRunners)} detail="Runner state is not observed" icon={<Server size={17} />} /></div>
  </FeatureRoute>
}
