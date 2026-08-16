import { ArrowRight, Gauge, Server, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { AttentionCard, EmptyState, MetricCard, SurfaceCard, TaskSummary } from "@/components/preview-components"
import type { ControlCentreSnapshot } from "@/domain/control-plane"
import { FeatureRoute, type FeatureNavigate } from "@/features/shared/FeatureRoute"

export function OverviewView({ snapshot, navigate }: { snapshot: ControlCentreSnapshot; navigate: FeatureNavigate }) {
  const firstUnresolvedItem = snapshot.inboxItems.find((item) => !item.isResolved)
  const recentTasks = snapshot.tasks.slice(0, 4)

  return (
    <FeatureRoute title="Control centre" description="See what needs you, follow active delivery runs, and keep human-only gates explicit.">
      {firstUnresolvedItem ? (
        <AttentionCard item={firstUnresolvedItem} onReview={() => navigate("inbox")} />
      ) : (
        <EmptyState title="No attention items" detail="There are no unresolved preview items." />
      )}
      <div className="section-heading"><h2>At a glance</h2></div>
      <div className="metric-grid">
        <MetricCard title="Active tasks" value={String(snapshot.counters.activeTaskCount)} detail="Runs currently moving through delivery" icon={<Gauge size={17} />} />
        <MetricCard title="Ready for you" value={String(snapshot.counters.readyForHumanCount)} detail="Human-only transitions waiting for review" tone="attention" icon={<ShieldCheck size={17} />} />
        <MetricCard title="Runners online" value={`${snapshot.counters.onlineRunnerCount}/${snapshot.runners.length}`} detail="Compatible isolated execution capacity" tone="positive" icon={<Server size={17} />} />
      </div>
      <div className="section-heading">
        <h2>Recent tasks</h2>
        <Button variant="ghost" size="sm" type="button" onClick={() => navigate("tasks")}>View all <ArrowRight size={15} aria-hidden="true" /></Button>
      </div>
      {recentTasks.length ? (
        <SurfaceCard className="task-list">
          {recentTasks.map((task) => <TaskSummary key={task.id} task={task} onSelect={() => navigate("tasks")} />)}
        </SurfaceCard>
      ) : (
        <EmptyState title="No recent tasks" detail="The repository has not recorded any preview tasks yet." />
      )}
    </FeatureRoute>
  )
}
