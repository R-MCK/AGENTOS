import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { AuthorityBoundary, PreviewBanner, StatusPill, SurfaceCard, TaskSummary, WorkMapDeferredNotice } from "@/components/preview-components"
import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import type { ControlCentreSnapshot } from "@/domain/control-plane"
import { SECTIONS, SECTION_STORAGE_KEY, sectionFromHash, sectionFromValue, type SectionID } from "@/domain/sections"
import { previewSourceLabel } from "@/domain/preview-policy"
import { InboxView } from "@/features/inbox/InboxView"
import { OverviewView } from "@/features/overview/OverviewView"
import { ProjectsView } from "@/features/projects/ProjectsView"
import { RunnersView } from "@/features/runners/RunnersView"
import { FeatureRoute } from "@/features/shared/FeatureRoute"
import type { ControlCentreRepository } from "@/repositories/control-centre-repository"
import { PreviewControlCentreRepository } from "@/repositories/preview-control-centre-repository"

import "./App.css"

export interface AppProps { readonly repository?: ControlCentreRepository }

const defaultRepository = new PreviewControlCentreRepository(createPreviewControlCentreFixture())

export function App({ repository = defaultRepository }: AppProps) {
  const [section, setSection] = useState<SectionID>(() => sectionFromHash(window.location.hash) ?? sectionFromValue(window.localStorage.getItem(SECTION_STORAGE_KEY)))
  const [snapshot, setSnapshot] = useState<ControlCentreSnapshot | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    let active = true
    setLoading(true)
    setError(null)
    void repository.loadSnapshot().then((nextSnapshot) => {
      if (active) { setSnapshot(nextSnapshot); setLoading(false) }
    }).catch((cause: unknown) => {
      if (active) { setError(cause instanceof Error ? cause : new Error("Unable to load preview")); setLoading(false) }
    })
    return () => { active = false }
  }, [repository])

  useEffect(() => load(), [load])
  useEffect(() => {
    const onHashChange = () => { const next = sectionFromHash(window.location.hash); if (next) setSection(next) }
    window.addEventListener("hashchange", onHashChange)
    return () => window.removeEventListener("hashchange", onHashChange)
  }, [])

  const selectSection = (next: SectionID) => {
    setSection(next)
    window.localStorage.setItem(SECTION_STORAGE_KEY, next)
    window.history.replaceState(null, "", `#/${next}`)
  }
  const handleSectionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const offset = event.key === "ArrowDown" ? 1 : -1
    const nextIndex = (currentIndex + offset + SECTIONS.length) % SECTIONS.length
    document.querySelector<HTMLButtonElement>(`[data-section-id="${SECTIONS[nextIndex].id}"]`)?.focus()
  }

  if (loading) return <LoadingState />
  if (error || !snapshot) return <ErrorState error={error} onRetry={load} />
  return (
    <div className="app-frame">
      <aside className="app-sidebar" aria-label="Primary navigation">
        <div className="brand-lockup"><span className="brand-mark" aria-hidden="true">A</span><div><strong>AgentOS</strong><small>Control centre</small></div></div>
        <nav className="section-nav">
          {(["Work", "System"] as const).map((group) => <div className="nav-group" key={group}><p className="nav-group-label">{group}</p>{SECTIONS.filter((candidate) => candidate.group === group).map((candidate) => { const Icon = candidate.icon; const count = candidate.id === "inbox" ? snapshot.counters.openInboxCount : undefined; return <button key={candidate.id} className="section-nav-button" data-section-id={candidate.id} type="button" aria-current={section === candidate.id ? "page" : undefined} onClick={() => selectSection(candidate.id)} onKeyDown={(event) => handleSectionKeyDown(event, SECTIONS.indexOf(candidate))}><Icon size={17} aria-hidden="true" /><span>{candidate.title}</span>{count ? <span className="nav-count" data-inbox-count={candidate.id === "inbox" ? "true" : undefined}>{count}</span> : null}</button> })}</div>)}
        </nav>
        <div className="sidebar-footnote"><span className="online-dot" aria-hidden="true" />Preview data</div>
      </aside>
      <div className="app-content">
        <header className="topbar"><div><p className="preview-kicker">AgentOS Tauri Preview</p><p className="topbar-context">Read-only control centre</p></div><StatusPill tone="positive">{previewSourceLabel(snapshot.source)}</StatusPill></header>
        <PreviewBanner source={snapshot.source} />
        <main className="route-content" aria-live="polite">{renderRoute(section, snapshot, selectSection)}</main>
        <AuthorityBoundary authority={snapshot.authority} />
      </div>
    </div>
  )
}

function LoadingState() { return <main className="state-page"><div className="state-card"><StatusPill tone="info">Loading preview</StatusPill><h1>Loading Control centre</h1><p>Reading the deterministic local repository.</p></div></main> }
function ErrorState({ error, onRetry }: { error: Error | null; onRetry: () => void }) { return <main className="state-page"><div className="state-card" role="alert"><StatusPill tone="danger">Preview unavailable</StatusPill><h1>Could not load preview</h1><p>{error?.message ?? "Unable to load preview"}</p><Button type="button" onClick={onRetry}>Retry preview</Button></div></main> }

function renderRoute(section: SectionID, snapshot: ControlCentreSnapshot, navigate: (section: SectionID) => void) {
  switch (section) {
    case "overview": return <OverviewView snapshot={snapshot} navigate={navigate} />
    case "work-map": return <FeatureRoute title="Work Map" description="Understand delivery relationships without changing workflow state."><WorkMapDeferredNotice /></FeatureRoute>
    case "inbox": return <InboxView snapshot={snapshot} />
    case "tasks": return <TasksRoute snapshot={snapshot} />
    case "runners": return <RunnersView runners={snapshot.runners} />
    case "projects": return <ProjectsView projects={snapshot.projects} />
  }
}

function TasksRoute({ snapshot }: { snapshot: ControlCentreSnapshot }) { return <FeatureRoute title="Tasks" description="Follow bounded delivery runs and their evidence. Task actions arrive in a later preview slice."><SurfaceCard className="task-list">{snapshot.tasks.map((task) => <TaskSummary key={task.id} task={task} />)}</SurfaceCard></FeatureRoute> }

export default App
