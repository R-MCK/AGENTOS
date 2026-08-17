import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { AuthorityBoundary, ControlPlaneBanner, StatusPill } from "@/components/preview-components"
import type { ControlPlaneSnapshot } from "@/domain/control-plane"
import { controlPlanePolicy } from "@/domain/preview-policy"
import { SECTIONS, SECTION_STORAGE_KEY, sectionFromHash, sectionFromValue, type SectionID } from "@/domain/sections"
import { InboxView } from "@/features/inbox/InboxView"
import { OverviewView } from "@/features/overview/OverviewView"
import { ProjectsView } from "@/features/projects/ProjectsView"
import { RunnersView } from "@/features/runners/RunnersView"
import { TasksView } from "@/features/tasks/TasksView"
import { WorkMapView } from "@/features/work-map/WorkMapView"
import { useWorkMapController } from "@/features/work-map/use-work-map-controller"
import type { ControlPlaneRepository } from "@/repositories/control-centre-repository"
import { createControlPlaneRepository } from "@/repositories/create-control-plane-repository"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import "./App.css"

export interface AppProps { readonly repository?: ControlPlaneRepository }
const defaultRepository = createControlPlaneRepository(import.meta.env.VITE_AGENTOS_FIXTURE_MODE ?? "factory_shadow")

export function App({ repository = defaultRepository }: AppProps) {
  const [section, setSection] = useState<SectionID>(() => sectionFromHash(window.location.hash) ?? sectionFromValue(window.localStorage.getItem(SECTION_STORAGE_KEY)))
  const session = useMemo(() => new ControlPlaneSession(repository), [repository])
  const activeSession = useRef(session)
  const sessionLease = useRef(0)
  const readActiveSession = useCallback(() => activeSession.current, [])
  const readSessionLease = useCallback(() => sessionLease.current, [])
  const sessionState = useSyncExternalStore(listener => session.subscribe(listener), () => session.state, () => session.state)
  useEffect(() => {
    activeSession.current = session
    const lease = ++sessionLease.current
    void session.load()
    return () => {
      queueMicrotask(() => {
        if (readActiveSession() !== session || readSessionLease() === lease) session.dispose()
      })
    }
  }, [readActiveSession, readSessionLease, session])
  useEffect(() => { const onHashChange = () => { const next = sectionFromHash(window.location.hash); if (next) setSection(next) }; window.addEventListener("hashchange", onHashChange); return () => window.removeEventListener("hashchange", onHashChange) }, [])
  const selectSection = (next: SectionID) => { setSection(next); window.localStorage.setItem(SECTION_STORAGE_KEY, next); window.history.replaceState(null, "", `#/${next}`) }
  const handleSectionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => { if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return; event.preventDefault(); const offset = event.key === "ArrowDown" ? 1 : -1; const nextIndex = (currentIndex + offset + SECTIONS.length) % SECTIONS.length; document.querySelector<HTMLButtonElement>(`[data-section-id="${SECTIONS[nextIndex].id}"]`)?.focus() }
  if (sessionState.status === "loading") return <LoadingState />
  if (sessionState.status === "failed") return <ErrorState onRetry={() => void session.retry()} />
  return <Shell section={section} snapshot={sessionState.snapshot} session={session} sessionState={sessionState} selectSection={selectSection} onSectionKeyDown={handleSectionKeyDown} />
}

function Shell({ section, snapshot, session, sessionState, selectSection, onSectionKeyDown }: { section: SectionID; snapshot: ControlPlaneSnapshot; session: ControlPlaneSession; sessionState: ControlPlaneSession["state"]; selectSection: (section: SectionID) => void; onSectionKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => void }) {
  const policy = controlPlanePolicy(snapshot)
  return <div className="app-frame"><aside className="app-sidebar" aria-label="Primary navigation"><div className="brand-lockup"><span className="brand-mark" aria-hidden="true">A</span><div><strong>AgentOS</strong><small>Control centre</small></div></div><nav className="section-nav">{(["Work", "System"] as const).map((group, groupIndex) => <div className="nav-group" key={group}>{groupIndex ? <Separator className="nav-separator" /> : null}<p className="nav-group-label">{group}</p>{SECTIONS.filter(candidate => candidate.group === group).map(candidate => { const Icon = candidate.icon; const count = candidate.id === "inbox" ? snapshot.inboxItems.length : undefined; return <Button key={candidate.id} className="section-nav-button" data-section-id={candidate.id} type="button" variant="ghost" aria-current={section === candidate.id ? "page" : undefined} onClick={() => selectSection(candidate.id)} onKeyDown={event => onSectionKeyDown(event, SECTIONS.indexOf(candidate))}><Icon size={17} aria-hidden="true" /><span>{candidate.title}</span>{count ? <span className="nav-count">{count}</span> : null}</Button> })}</div>)}</nav><div className="sidebar-footnote">Read-only repository fixture</div></aside><div className="app-content"><header className="topbar"><div><p className="preview-kicker">AgentOS control plane</p><p className="topbar-context">{policy.authorityLabel}</p></div><StatusPill tone="info">{policy.sourceLabel}</StatusPill></header><ControlPlaneBanner snapshot={snapshot} sessionState={sessionState} onRetry={() => void session.retry()} /><main className="route-content" aria-live="polite">{renderRoute(section, snapshot, session, sessionState, selectSection)}</main><AuthorityBoundary snapshot={snapshot} /></div></div>
}
function LoadingState() { return <main className="state-page"><Card className="state-card"><CardHeader><StatusPill tone="info">Loading control plane</StatusPill><CardTitle>Loading control plane</CardTitle><CardDescription>Reading the validated repository fixture.</CardDescription></CardHeader><CardContent><Skeleton className="h-2 w-full" /></CardContent></Card></main> }
function ErrorState({ onRetry }: { onRetry: () => void }) { return <main className="state-page"><Card className="state-card" role="alert"><CardHeader><StatusPill tone="danger">Control plane unavailable</StatusPill><CardTitle>Control-plane snapshot is unavailable</CardTitle><CardDescription>The repository fixture could not provide a validated snapshot.</CardDescription></CardHeader><CardContent><Button type="button" onClick={onRetry}>Retry</Button></CardContent></Card></main> }
function WorkMapRoute({ session, sessionState }: { session: ControlPlaneSession; sessionState: ControlPlaneSession["state"] }) { const controller = useWorkMapController({ session, sessionState }); return <WorkMapView controller={controller} /> }
function renderRoute(section: SectionID, snapshot: ControlPlaneSnapshot, session: ControlPlaneSession, sessionState: ControlPlaneSession["state"], navigate: (section: SectionID) => void) { switch (section) { case "overview": return <OverviewView snapshot={snapshot} navigate={navigate} />; case "work-map": return <WorkMapRoute session={session} sessionState={sessionState} />; case "inbox": return <InboxView snapshot={snapshot} />; case "tasks": return <TasksView snapshot={snapshot} />; case "runners": return <RunnersView snapshot={snapshot} />; case "projects": return <ProjectsView snapshot={snapshot} /> } }
export default App
