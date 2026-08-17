import { CheckCircle2 } from "lucide-react"

import { EmptyState, SurfaceCard } from "@/components/preview-components"
import type { ProjectRecord } from "@/domain/control-plane"
import { FeatureRoute } from "@/features/shared/FeatureRoute"

export function ProjectsView({ projects }: { projects: readonly ProjectRecord[] }) {
  return (
    <FeatureRoute title="Projects" description="Bounded project summaries and their required delivery gates.">
      {projects.length ? (
        <div className="record-grid">{projects.map((project) => <ProjectCard key={project.id} project={project} />)}</div>
      ) : (
        <EmptyState title="No projects available" detail="The repository has no project records for this preview." />
      )}
    </FeatureRoute>
  )
}

export function ProjectCard({ project }: { project: ProjectRecord }) {
  return (
    <SurfaceCard className="record-card">
      <div className="record-heading">
        <div className="record-icon"><CheckCircle2 size={17} aria-hidden="true" /></div>
        <div><h2>{project.name}</h2></div>
      </div>
      <p className="record-detail">{project.autonomySummary}</p>
      <ul className="record-meta" aria-label="Project metadata">
        <li>Repository: {project.repository}</li>
        <li>Default branch: {project.defaultBranch}</li>
        <li>Required gates: {project.requiredGates.join(", ")}</li>
      </ul>
    </SurfaceCard>
  )
}
