import type { ReactNode } from "react"

export type FeatureNavigate = (section: "overview" | "work-map" | "inbox" | "tasks" | "runners" | "projects") => void

export function FeatureRoute({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="route-frame">
      <div className="route-heading">
        <div>
          <p className="preview-kicker">Workspace</p>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
      </div>
      {children}
    </div>
  )
}
