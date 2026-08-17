import { fireEvent, render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { WorkMapController } from "./use-work-map-controller"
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
    viewport: { scale: 1, offset: { x: 0, y: 0 } },
    preferences: { reducedMotion: false, increasedContrast: false, reducedTransparency: false },
    status: { code: "loaded", copy: "Current control-plane snapshot." },
    sessionState: { status: "loading", snapshot: null, confirmedSequence: null, reconnectRequired: false, reason: null },
    select: vi.fn(), establishKeyboardFocus: vi.fn(), moveSelection: vi.fn(), focus: vi.fn(), focusProject: vi.fn(), showFullProject: vi.fn(), handleEscape: vi.fn(), setFilter: vi.fn(), updateFilter: vi.fn(), clearFilters: vi.fn(), setViewport: vi.fn(), panViewport: vi.fn(), zoomViewport: vi.fn(), recenterViewport: vi.fn(), pin: vi.fn(), unpin: vi.fn(), followSelected: vi.fn(), stopFollowing: vi.fn(), checkpointLayout: vi.fn(), resetLayout: vi.fn(), syncSession: vi.fn(), retry: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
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
    expect(screen.getByText("Incoming: FileCopia")).toBeInTheDocument()
    expect(screen.getByText("Outgoing: Earlier history")).toBeInTheDocument()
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
})
