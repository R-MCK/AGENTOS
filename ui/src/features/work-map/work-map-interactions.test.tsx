import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import type { WorkMapController } from "./use-work-map-controller"
import { WorkMapView } from "./WorkMapView"

const project = { id: "project-a", kind: "project" as const, title: "Project A", label: "Project A", projectID: "project-a", parentID: null, status: "unknown" as const, updatedAt: null, runID: null }
const ticket = { id: "ticket-a", kind: "shadow_ticket" as const, title: "Held work", label: "FIL-1", projectID: project.id, parentID: project.id, status: "restricted" as const, updatedAt: null, runID: null }
const projection = { nodes: [project, ticket], edges: [{ id: "contains", sourceID: project.id, targetID: ticket.id, relationship: "contains" as const }], nodeIDs: new Set([project.id, ticket.id]), expansionMembers: new Map(), expansionEdges: new Map() }

function controller(): WorkMapController {
  return {
    scene: { kind: "project", projectNodeID: project.id }, projection, renderedProjection: projection,
    layout: { positions: { [project.id]: { x: 0, y: 0 }, [ticket.id]: { x: 100, y: 0 } }, pinnedNodeIDs: new Set() }, layoutStatus: "ready",
    selectedNodeID: ticket.id, selectedNode: ticket, localFocusNodeID: null, followedNodeID: null, followedNode: null, keyboardFocusedNodeID: ticket.id,
    hasActiveFilters: false, canResetLayout: true, expansion: { requestedGroupID: null }, filter: { timeRange: "all", query: "", statuses: new Set(), kinds: new Set(), projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null }, viewport: { scale: 1, offset: { x: 0, y: 0 } }, preferences: { reducedMotion: true, increasedContrast: false, reducedTransparency: false }, status: { code: "loaded", copy: "Current control-plane snapshot." }, sessionState: { status: "loaded", snapshot: createShadowControlPlaneFixture(), confirmedSequence: 1, reconnectRequired: false, reason: null },
    select: vi.fn(), establishKeyboardFocus: vi.fn(), moveSelection: vi.fn(() => true), focus: vi.fn(() => true), focusProject: vi.fn(() => true), showFullProject: vi.fn(), handleEscape: vi.fn(), setFilter: vi.fn(), updateFilter: vi.fn(), clearFilters: vi.fn(), setViewport: vi.fn(), panViewport: vi.fn(), zoomViewport: vi.fn(), recenterViewport: vi.fn(), pin: vi.fn(), unpin: vi.fn(), followSelected: vi.fn(), stopFollowing: vi.fn(), checkpointLayout: vi.fn(), resetLayout: vi.fn(), syncSession: vi.fn(), retry: vi.fn(async () => undefined),
  }
}

describe("Work Map interactions", () => {
  it("uses semantic node controls for select, focus, inspect, and pin actions", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })

    fireEvent.click(node)
    expect(value.select).toHaveBeenCalledWith(ticket.id)
    fireEvent.doubleClick(node)
    expect(value.focus).toHaveBeenCalledWith(ticket.id)
    fireEvent.keyDown(node, { key: " " })
    expect(value.focus).toHaveBeenCalledWith(ticket.id)
    fireEvent.keyDown(node, { key: "Enter" })
    expect(value.select).toHaveBeenCalledWith(ticket.id)

    fireEvent.contextMenu(node)
    fireEvent.click(screen.getByRole("menuitem", { name: "Inspect" }))
    expect(value.select).toHaveBeenLastCalledWith(ticket.id)
    fireEvent.contextMenu(node)
    fireEvent.click(screen.getByRole("menuitem", { name: "Focus" }))
    expect(value.focus).toHaveBeenLastCalledWith(ticket.id)
    fireEvent.contextMenu(node)
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }))
    expect(value.pin).toHaveBeenCalledWith(ticket.id)
  })

  it("treats an eight-pixel pointer movement as a graph drag and leaves a click as selection", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })

    fireEvent.pointerDown(node, { button: 0, pointerId: 7, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(node, { pointerId: 7, clientX: 17, clientY: 10 })
    expect(value.checkpointLayout).not.toHaveBeenCalled()
    fireEvent.pointerMove(node, { pointerId: 7, clientX: 18, clientY: 10 })
    expect(value.checkpointLayout).toHaveBeenCalled()
    fireEvent.pointerUp(node, { pointerId: 7, clientX: 18, clientY: 10 })
    fireEvent.click(node)
    expect(value.select).not.toHaveBeenCalled()
  })

  it("pans, zooms, unwinds Escape, and confirms before resetting the saved layout", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const viewport = screen.getByTestId("work-map-stage").parentElement!
    fireEvent.pointerDown(viewport, { button: 0, pointerId: 3, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(viewport, { pointerId: 3, clientX: 25, clientY: 10 })
    expect(value.setViewport).toHaveBeenCalled()
    fireEvent.wheel(viewport, { clientX: 20, clientY: 20, deltaY: -100 })
    expect(value.zoomViewport).toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole("button", { name: /shadow ticket/i }), { key: "Escape" })
    expect(value.handleEscape).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }))
    expect(screen.getByRole("dialog")).toHaveTextContent("Reset work map layout?")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset layout" }))
    expect(value.resetLayout).toHaveBeenCalledOnce()
  })
})
