import { Server } from "lucide-react"

import { EmptyState, StatusPill, SurfaceCard } from "@/components/preview-components"
import type { RunnerHealth, RunnerRecord } from "@/domain/control-plane"
import { runnerHealthLabel } from "@/domain/control-plane"
import { FeatureRoute } from "@/features/shared/FeatureRoute"

function statusTone(health: RunnerHealth): "neutral" | "positive" | "info" {
  return health === "offline" ? "neutral" : health === "busy" ? "info" : "positive"
}

function lastSeenLabel(lastSeenAt: string): string {
  const time = lastSeenAt.includes("T") ? lastSeenAt.slice(11, 16) : "unknown time"
  return `Last seen ${time} UTC`
}

export function RunnersView({ runners }: { runners: readonly RunnerRecord[] }) {
  return (
    <FeatureRoute title="Runners" description="Review compatible isolated execution capacity and current health.">
      {runners.length ? (
        <div className="record-grid">{runners.map((runner) => <RunnerCard key={runner.id} runner={runner} />)}</div>
      ) : (
        <EmptyState title="No runners available" detail="The repository has no runner records for this preview." />
      )}
    </FeatureRoute>
  )
}

export function RunnerCard({ runner }: { runner: RunnerRecord }) {
  const healthLabel = runnerHealthLabel(runner.health)

  return (
    <SurfaceCard className="record-card">
      <div className="record-heading">
        <div className="record-icon"><Server size={17} aria-hidden="true" /></div>
        <div><h2>{runner.name}</h2><p>{runner.location}</p></div>
        <StatusPill tone={statusTone(runner.health)}>{healthLabel}</StatusPill>
      </div>
      {runner.activeTaskTitle ? <p className="record-detail">Running: {runner.activeTaskTitle}</p> : <p className="record-detail">No active task</p>}
      <ul className="record-meta" aria-label="Runner metadata">
        <li>Profiles: {runner.profiles.join(", ")}</li>
        <li>{lastSeenLabel(runner.lastSeenAt)}</li>
      </ul>
    </SurfaceCard>
  )
}
