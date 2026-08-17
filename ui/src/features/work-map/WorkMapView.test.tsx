import { act, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneEventPage } from "@/domain/control-plane-v1"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import type { WorkMapController } from "./use-work-map-controller"
import { useWorkMapController } from "./use-work-map-controller"
import { WorkMapView } from "./WorkMapView"

const project = {
  id: "project-filecopia",
  kind: "project" as const,
  title: "FileCopia",
  label: "FileCopia",
  projectID: "project-filecopia",
  parentID: null,
  status: "unknown" as const,
  updatedAt: null,
  runID: null,
}
const ticket = {
  id: "ticket-fil-642",
  kind: "shadow_ticket" as const,
  title: "Shadow admission is held for human review",
  label: "FIL-642",
  projectID: project.id,
  parentID: project.id,
  status: "restricted" as const,
  updatedAt: null,
  runID: null,
}
const aggregate = {
  id: "history:filecopia:1",
  kind: "history_group" as const,
  title: "Earlier history",
  label: "Earlier history",
  projectID: project.id,
  parentID: project.id,
  status: "completed" as const,
  updatedAt: null,
  runID: null,
}
const confirmedSnapshot = createShadowControlPlaneFixture()

function controller(overrides: Partial<WorkMapController> = {}): WorkMapController {
  const projection = {
    nodes: [project, ticket, aggregate],
    edges: [
      { id: "contains", sourceID: project.id, targetID: ticket.id, relationship: "contains" as const },
      { id: "history", sourceID: ticket.id, targetID: aggregate.id, relationship: "produces" as const },
    ],
    nodeIDs: new Set([project.id, ticket.id, aggregate.id]),
    expansionMembers: new Map([[aggregate.id, new Set([ticket.id])]]),
    expansionEdges: new Map(),
  }
  return {
    scene: { kind: "constellation" },
    projection,
    renderedProjection: projection,
    layout: { positions: { [project.id]: { x: 0, y: 0 }, [ticket.id]: { x: 210, y: 48 }, [aggregate.id]: { x: 420, y: 48 } }, pinnedNodeIDs: new Set() },
    layoutStatus: "ready",
    selectedNodeID: ticket.id,
    selectedNode: ticket,
    localFocusNodeID: null,
    followedNodeID: null,
    followedNode: null,
    keyboardFocusedNodeID: ticket.id,
    hasActiveFilters: false,
    canResetLayout: false,
    expansion: { requestedGroupID: null },
    filter: { timeRange: "all", query: "", statuses: new Set(), kinds: new Set(), projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null },
    projectionNow: new Date("2026-08-17T12:00:00.000Z"),
    viewport: { scale: 1, offset: { x: 0, y: 0 } }, viewportPointerAnchor: { x: 0, y: 0 },
    preferences: { reducedMotion: false, increasedContrast: false, reducedTransparency: false },
    status: { code: "loaded", copy: "Current control-plane snapshot." },
    sessionState: { status: "loaded", snapshot: confirmedSnapshot, confirmedSequence: confirmedSnapshot.cursor.sequence, reconnectRequired: false, reason: null },
    select: vi.fn(), establishKeyboardFocus: vi.fn(), moveSelection: vi.fn(), focus: vi.fn(), focusProject: vi.fn(), showFullProject: vi.fn(), handleEscape: vi.fn(), setFilter: vi.fn(), updateFilter: vi.fn(), clearFilters: vi.fn(), setViewport: vi.fn(), panViewport: vi.fn(), zoomViewport: vi.fn(), recordViewportPointerAnchor: vi.fn(), recenterViewport: vi.fn(), pin: vi.fn(), unpin: vi.fn(), followSelected: vi.fn(), stopFollowing: vi.fn(), checkpointLayout: vi.fn(), applyConfirmedLayout: vi.fn(), resetLayout: vi.fn(), syncSession: vi.fn(), retry: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) }
}

function session(snapshot = createShadowControlPlaneFixture()) {
  return new ControlPlaneSession({
    loadSnapshot: vi.fn(async () => snapshot),
    events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
  })
}

describe("WorkMapView", () => {
  it("renders the project constellation with accessible semantic nodes and hidden canvas decoration", () => {
    render(<WorkMapView controller={controller()} />)

    expect(screen.getByRole("heading", { name: "Project constellation" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /project: filecopia.*status: unknown.*project: filecopia/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /shadow ticket: shadow admission is held for human review.*status: restricted.*project: filecopia/i })).toBeInTheDocument()
    expect(screen.getByText("UNKNOWN", { selector: "span" })).toBeInTheDocument()
    expect(screen.getByLabelText("Work map canvas")).toHaveAttribute("aria-hidden", "true")
  })

  it("renders a focused project graph, aggregate breadcrumb, and incoming/outgoing inspector fields", () => {
    render(<WorkMapView controller={controller({ scene: { kind: "project", projectNodeID: project.id }, expansion: { requestedGroupID: aggregate.id } })} />)

    expect(screen.getByRole("heading", { name: "FileCopia work graph" })).toBeInTheDocument()
    expect(screen.getByRole("navigation", { name: "Work map breadcrumb" })).toHaveTextContent("Project constellation")
    expect(screen.getByRole("navigation", { name: "Work map breadcrumb" })).toHaveTextContent("Earlier history")
    expect(screen.getByRole("heading", { name: "Inspector" })).toBeInTheDocument()
    expect(screen.getByText("Incoming: contains — FileCopia")).toBeInTheDocument()
    expect(screen.getByText("Outgoing: produces — Earlier history")).toBeInTheDocument()
    expect(screen.getByText(/Restricted node: only a bounded summary is available/i)).toBeInTheDocument()
  })

  it("updates search, clears filters, and exposes basic node selection hooks", async () => {
    const user = userEvent.setup()
    const value = controller({ hasActiveFilters: true })
    render(<WorkMapView controller={value} />)

    fireEvent.change(screen.getByLabelText("Search work map"), { target: { value: "review" } })
    expect(value.updateFilter).toHaveBeenLastCalledWith({ query: "review" })
    await user.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(value.clearFilters).toHaveBeenCalledOnce()
    await user.click(screen.getByRole("button", { name: /shadow ticket:/i }))
    expect(value.select).toHaveBeenCalledWith(ticket.id)
    expect(value.establishKeyboardFocus).toHaveBeenCalledWith(ticket.id)
  })

  it.each([
    ["loading", "Loading the work map."],
    ["reconciling", "Refreshing the last confirmed work map."],
    ["stale", "Showing the last confirmed work map while refresh is unavailable."],
    ["layout_paused", "Layout paused. Reset layout to continue."],
  ] as const)("renders the %s status truthfully", (code, copy) => {
    render(<WorkMapView controller={controller({ status: { code, copy } })} />)
    expect(screen.getByRole("status")).toHaveTextContent(copy)
    if (code === "reconciling") expect(screen.getByRole("heading", { name: "Project constellation" })).toBeInTheDocument()
  })

  it("renders retry and empty states without implying work that is not available", async () => {
    const user = userEvent.setup()
    const failed = controller({ status: { code: "failed", copy: "Work map is unavailable. Try again." }, projection: { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() }, renderedProjection: { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() }, selectedNodeID: null, selectedNode: null })
    const { rerender } = render(<WorkMapView controller={failed} />)
    expect(screen.getByRole("heading", { name: "Work map unavailable" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(failed.retry).toHaveBeenCalledOnce()

    rerender(<WorkMapView controller={controller({ projection: { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() }, renderedProjection: { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() }, selectedNodeID: null, selectedNode: null })} />)
    expect(screen.getByRole("heading", { name: "No work matches this view" })).toBeInTheDocument()
  })

  it("uses one normalized controller viewport transform for raw canvas paths and large-coordinate nodes", async () => {
    const largePosition = { x: 2_000, y: -1_800 }
    const controlPlane = session()
    await controlPlane.load()
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, storage: storage(), now: () => new Date("2026-08-17T12:00:00.000Z") }))
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const projectNode = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.focusProject(projectNode.id))
    const ticketNode = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    act(() => {
      result.current.checkpointLayout({ ...result.current.layout.positions, [ticketNode.id]: largePosition })
      result.current.setViewport({ offset: { x: 75, y: -42 }, scale: 5 })
    })
    const { rerender } = render(<WorkMapView controller={result.current} />)

    expect(screen.getByTestId("work-map-stage")).toHaveStyle({ transform: "translate(75px, -42px) scale(2.5)" })
    expect(screen.getByRole("button", { name: /shadow ticket:/i })).toHaveStyle({ left: "2000px", top: "-1800px" })
    expect(screen.getByTestId(`work-map-edge-${confirmedSnapshot.workMap.edges[0]!.id}`)).toHaveAttribute("d", expect.stringContaining("2000 -1800"))
    fireEvent.click(screen.getByRole("button", { name: "Recenter" }))
    rerender(<WorkMapView controller={result.current} />)
    expect(screen.getByTestId("work-map-stage")).toHaveStyle({ transform: "translate(0px, 0px) scale(0.35)" })
  })

  it("renders every typed edge relationship with a visible label and non-color canvas pattern", () => {
    const relationships = ["contains", "executes", "delegates_to", "evaluates", "produces", "blocks", "waits_on", "hands_off_to"] as const
    const edges = relationships.map(relationship => ({ id: relationship, sourceID: ticket.id, targetID: aggregate.id, relationship }))
    const projection = { nodes: [project, ticket, aggregate], edges, nodeIDs: new Set([project.id, ticket.id, aggregate.id]), expansionMembers: new Map(), expansionEdges: new Map() }
    render(<WorkMapView controller={controller({ scene: { kind: "project", projectNodeID: project.id }, projection, renderedProjection: projection })} />)

    for (const relationship of relationships) {
      expect(screen.getByTestId(`work-map-edge-${relationship}`)).toHaveAttribute("data-relationship", relationship)
      expect(screen.getByTestId(`work-map-edge-${relationship}`)).toHaveClass(`work-map-edge--${relationship}`)
    }
    for (const label of ["contains", "executes", "delegates to", "evaluates", "produces", "blocks", "waits on", "hands off to"]) expect(screen.getByText(`Outgoing: ${label} — Earlier history`)).toBeInTheDocument()
  })

  it("distinguishes an unconfirmed loading surface from a confirmed empty projection", () => {
    const empty = { nodes: [], edges: [], nodeIDs: new Set<string>(), expansionMembers: new Map(), expansionEdges: new Map() }
    const { rerender } = render(<WorkMapView controller={controller({ status: { code: "loading", copy: "Loading the work map." }, sessionState: { status: "loading", snapshot: null, confirmedSequence: null, reconnectRequired: false, reason: null }, projection: empty, renderedProjection: empty, selectedNodeID: null, selectedNode: null })} />)
    expect(screen.getByRole("heading", { name: "Loading work map" })).toBeInTheDocument()

    rerender(<WorkMapView controller={controller({ projection: empty, renderedProjection: empty, selectedNodeID: null, selectedNode: null })} />)
    expect(screen.getByRole("heading", { name: "No work matches this view" })).toBeInTheDocument()
  })

  it("exposes controller preferences and never inspects a node hidden by the real constellation projection", async () => {
    const controlPlane = session()
    await controlPlane.load()
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, storage: storage(), now: () => new Date("2026-08-17T12:00:00.000Z") }))
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const ticketNode = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    const { rerender } = render(<WorkMapView controller={result.current} />)

    expect(screen.getByRole("heading", { name: "Project constellation" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /project: filecopia/i })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /shadow ticket:/i })).not.toBeInTheDocument()
    act(() => result.current.select(ticketNode.id))
    rerender(<WorkMapView controller={result.current} />)
    expect(screen.getByText("Selected node is not visible in this scene.")).toBeInTheDocument()

    rerender(<WorkMapView controller={controller({ preferences: { reducedMotion: true, increasedContrast: true, reducedTransparency: true } })} />)
    expect(screen.getByLabelText("Work map")).toHaveAttribute("data-reduced-motion", "true")
    expect(screen.getByLabelText("Work map")).toHaveAttribute("data-increased-contrast", "true")
    expect(screen.getByLabelText("Work map")).toHaveAttribute("data-reduced-transparency", "true")
  })

  it("follows the selected visible node from the inspector as confirmed positions change", async () => {
    const controlPlane = session()
    await controlPlane.load()
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, storage: storage(), now: () => new Date("2026-08-17T12:00:00.000Z") }))
    const projectNode = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.select(projectNode.id))
    const { rerender } = render(<WorkMapView controller={result.current} />)

    fireEvent.click(screen.getByRole("button", { name: "Follow selected node" }))
    expect(result.current.followedNodeID).toBe(projectNode.id)
    act(() => result.current.applyConfirmedLayout({ ...result.current.layout.positions, [projectNode.id]: { x: 320, y: 64 } }))
    rerender(<WorkMapView controller={result.current} />)
    expect(result.current.viewport).toEqual({ offset: { x: -320, y: -64 }, scale: 1 })

    fireEvent.click(screen.getByRole("button", { name: "Stop following" }))
    const stoppedViewport = result.current.viewport
    act(() => result.current.applyConfirmedLayout({ ...result.current.layout.positions, [projectNode.id]: { x: 600, y: 120 } }))
    expect(result.current.viewport).toEqual(stoppedViewport)
  })
})
