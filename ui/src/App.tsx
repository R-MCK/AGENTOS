import { useCallback, useEffect, useState } from "react"
import { ArrowRight, CheckCircle2, Circle, CircleHelp, Gauge, Inbox, Server, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { AttentionCard, AuthorityBoundary, EmptyState, MetricCard, PreviewBanner, StatusPill, SurfaceCard, TaskSummary, WorkMapDeferredNotice } from "@/components/preview-components"
import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import type { ControlCentreSnapshot, InboxItem, ProjectRecord, RunnerRecord } from "@/domain/control-plane"
import { SECTIONS, SECTION_STORAGE_KEY, sectionFromHash, sectionFromValue, type SectionID } from "@/domain/sections"
import { previewSourceLabel } from "@/domain/preview-policy"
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
    case "overview": return <OverviewRoute snapshot={snapshot} navigate={navigate} />
    case "work-map": return <RouteFrame title="Work Map" description="Understand delivery relationships without changing workflow state."><WorkMapDeferredNotice /></RouteFrame>
    case "inbox": return <InboxRoute snapshot={snapshot} />
    case "tasks": return <TasksRoute snapshot={snapshot} />
    case "runners": return <RunnersRoute runners={snapshot.runners} />
    case "projects": return <ProjectsRoute projects={snapshot.projects} />
  }
}

function RouteFrame({ title, description, children }: { title: string; description: string; children: React.ReactNode }) { return <div className="route-frame"><div className="route-heading"><div><p className="preview-kicker">Workspace</p><h1>{title}</h1><p>{description}</p></div></div>{children}</div> }
function OverviewRoute({ snapshot, navigate }: { snapshot: ControlCentreSnapshot; navigate: (section: SectionID) => void }) {
  const firstOpen = snapshot.inboxItems.find((item) => !item.isResolved)
  return <RouteFrame title="Control centre" description="See what needs you, follow active delivery runs, and keep human-only gates explicit.">{firstOpen ? <AttentionCard item={firstOpen} onReview={() => navigate("inbox")} /> : null}<div className="section-heading"><h2>At a glance</h2></div><div className="metric-grid"><MetricCard title="Active tasks" value={String(snapshot.counters.activeTaskCount)} detail="Runs currently moving through delivery" icon={<Gauge size={17} />} /><MetricCard title="Ready for you" value={String(snapshot.counters.readyForHumanCount)} detail="Human-only transitions waiting for review" tone="attention" icon={<ShieldCheck size={17} />} /><MetricCard title="Runners online" value={`${snapshot.counters.onlineRunnerCount}/${snapshot.runners.length}`} detail="Compatible isolated execution capacity" tone="positive" icon={<Server size={17} />} /></div><div className="section-heading"><h2>Recent tasks</h2><Button variant="ghost" size="sm" type="button" onClick={() => navigate("tasks")}>View all <ArrowRight size={15} aria-hidden="true" /></Button></div><SurfaceCard className="task-list">{snapshot.tasks.slice(0, 4).map((task) => <TaskSummary key={task.id} task={task} />)}</SurfaceCard></RouteFrame>
}
function InboxRoute({ snapshot }: { snapshot: ControlCentreSnapshot }) { const openItems = snapshot.inboxItems.filter((item) => !item.isResolved); return <RouteFrame title="Inbox" description="Human attention is explicit; this preview exposes no approval or mutation actions."><div className="route-count"><Inbox size={17} aria-hidden="true" /><span>{openItems.length} open items</span></div>{openItems.length ? <SurfaceCard className="inbox-list">{openItems.map((item) => <InboxRow key={item.id} item={item} />)}</SurfaceCard> : <EmptyState title="Inbox is clear" detail="There are no unresolved preview items." />}</RouteFrame> }
function InboxRow({ item }: { item: InboxItem }) { return <article className="inbox-row"><div className="inbox-row-icon" aria-hidden="true">{item.kind === "approval" ? <ShieldCheck size={17} /> : item.kind === "question" ? <CircleHelp size={17} /> : <Circle size={17} />}</div><div><div className="inbox-row-heading"><h2>{item.title}</h2><StatusPill tone={item.kind === "blocker" ? "attention" : "info"}>{item.kind}</StatusPill></div><p>{item.detail}</p><small>{item.taskTitle}</small></div></article> }
function TasksRoute({ snapshot }: { snapshot: ControlCentreSnapshot }) { return <RouteFrame title="Tasks" description="Follow bounded delivery runs and their evidence. Task actions arrive in a later preview slice."><SurfaceCard className="task-list">{snapshot.tasks.map((task) => <TaskSummary key={task.id} task={task} />)}</SurfaceCard></RouteFrame> }
function RunnersRoute({ runners }: { runners: readonly RunnerRecord[] }) { return <RouteFrame title="Runners" description="Review compatible isolated execution capacity and current health."><div className="record-grid">{runners.map((runner) => <SurfaceCard key={runner.id} className="record-card"><div className="record-heading"><div className="record-icon"><Server size={17} aria-hidden="true" /></div><div><h2>{runner.name}</h2><p>{runner.location}</p></div><StatusPill tone={runner.health === "offline" ? "neutral" : runner.health === "busy" ? "info" : "positive"}>{runner.health}</StatusPill></div>{runner.activeTaskTitle ? <p className="record-detail">Running: {runner.activeTaskTitle}</p> : <p className="record-detail">No active task</p>}<small>Profiles: {runner.profiles.join(", ")}</small></SurfaceCard>)}</div></RouteFrame> }
function ProjectsRoute({ projects }: { projects: readonly ProjectRecord[] }) { return <RouteFrame title="Projects" description="Bounded project summaries and their required delivery gates."><div className="record-grid">{projects.map((project) => <SurfaceCard key={project.id} className="record-card"><div className="record-heading"><div className="record-icon"><CheckCircle2 size={17} aria-hidden="true" /></div><div><h2>{project.name}</h2><p>{project.repository}</p></div></div><p className="record-detail">{project.autonomySummary}</p><small>Required gates: {project.requiredGates.join(", ")}</small></SurfaceCard>)}</div></RouteFrame> }

export default App
