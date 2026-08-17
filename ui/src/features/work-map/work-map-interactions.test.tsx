import { fireEvent, render, screen, within } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import type { WorkMapController } from "./use-work-map-controller"
import { WorkMapView } from "./WorkMapView"

const project = { id: "project-a", kind: "project" as const, title: "Project A", label: "Project A", projectID: "project-a", parentID: null, status: "unknown" as const, updatedAt: null, runID: null }
const ticket = { id: "ticket-a", kind: "shadow_ticket" as const, title: "Held work", label: "FIL-1", projectID: project.id, parentID: project.id, status: "restricted" as const, updatedAt: null, runID: null }
const projection = { nodes: [project, ticket], edges: [{ id: "contains", sourceID: project.id, targetID: ticket.id, relationship: "contains" as const }], nodeIDs: new Set([project.id, ticket.id]), expansionMembers: new Map(), expansionEdges: new Map() }

function controller(overrides: Partial<WorkMapController> = {}): WorkMapController {
  return {
    scene: { kind: "project", projectNodeID: project.id }, projection, renderedProjection: projection,
    layout: { positions: { [project.id]: { x: 0, y: 0 }, [ticket.id]: { x: 100, y: 0 } }, pinnedNodeIDs: new Set() }, layoutStatus: "ready",
    selectedNodeID: ticket.id, selectedNode: ticket, localFocusNodeID: null, followedNodeID: null, followedNode: null, keyboardFocusedNodeID: ticket.id,
    hasActiveFilters: false, canResetLayout: true, expansion: { requestedGroupID: null }, filter: { timeRange: "all", query: "", statuses: new Set(), kinds: new Set(), projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null }, projectionNow: new Date("2026-08-17T12:00:00.000Z"), viewport: { scale: 1, offset: { x: 0, y: 0 } }, viewportPointerAnchor: { x: 0, y: 0 }, preferences: { reducedMotion: true, increasedContrast: false, reducedTransparency: false }, status: { code: "loaded", copy: "Current control-plane snapshot." }, sessionState: { status: "loaded", snapshot: createShadowControlPlaneFixture(), confirmedSequence: 1, reconnectRequired: false, reason: null },
    select: vi.fn(), establishKeyboardFocus: vi.fn(), moveSelection: vi.fn(() => true), focus: vi.fn(() => true), focusProject: vi.fn(() => true), showFullProject: vi.fn(), handleEscape: vi.fn(), setFilter: vi.fn(), updateFilter: vi.fn(), clearFilters: vi.fn(), setViewport: vi.fn(), panViewport: vi.fn(), zoomViewport: vi.fn(), recordViewportPointerAnchor: vi.fn(), recenterViewport: vi.fn(), pin: vi.fn(), unpin: vi.fn(), followSelected: vi.fn(), stopFollowing: vi.fn(), checkpointLayout: vi.fn(), applyConfirmedLayout: vi.fn(), resetLayout: vi.fn(), syncSession: vi.fn(), retry: vi.fn(async () => undefined),
    ...overrides,
  }
}

function pointer(target: Element, type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture", properties: Record<string, unknown>) {
  const method = { pointerdown: "pointerDown", pointermove: "pointerMove", pointerup: "pointerUp", pointercancel: "pointerCancel", lostpointercapture: "lostPointerCapture" }[type]
  ;(fireEvent as unknown as Record<string, (element: Element, properties: Record<string, unknown>) => boolean>)[method]!(target, properties)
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

    fireEvent.pointerDown(node, { button: 0, isPrimary: true, pointerId: 7, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(node, { isPrimary: true, pointerId: 7, clientX: 17, clientY: 10 })
    expect(value.checkpointLayout).not.toHaveBeenCalled()
    fireEvent.pointerMove(node, { isPrimary: true, pointerId: 7, clientX: 18, clientY: 10 })
    expect(value.checkpointLayout).toHaveBeenCalled()
    fireEvent.pointerUp(node, { isPrimary: true, pointerId: 7, clientX: 18, clientY: 10 })
    fireEvent.click(node)
    expect(value.select).not.toHaveBeenCalled()
  })

  it("pans, zooms, unwinds Escape, and confirms before resetting the saved layout", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const viewport = screen.getByTestId("work-map-stage").parentElement!
    fireEvent.pointerDown(viewport, { button: 0, isPrimary: true, pointerId: 3, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(viewport, { isPrimary: true, pointerId: 3, clientX: 25, clientY: 10 })
    expect(value.setViewport).toHaveBeenCalled()
    fireEvent.wheel(viewport, { clientX: 20, clientY: 20, deltaY: -100 })
    expect(value.zoomViewport).toHaveBeenCalledWith(expect.any(Number), { x: 20, y: 20 })
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }))
    expect(value.zoomViewport).toHaveBeenLastCalledWith(1.1, { x: 0, y: 0 })
    fireEvent.keyDown(screen.getByRole("button", { name: /shadow ticket/i }), { key: "Escape" })
    expect(value.handleEscape).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }))
    expect(screen.getByRole("dialog")).toHaveTextContent("Reset work map layout?")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset layout" }))
    expect(value.resetLayout).toHaveBeenCalledOnce()
  })

  it("keeps release coordinates in the viewport-centred space and drags at 1:1 scene scale", () => {
    const value = controller({ preferences: { reducedMotion: false, increasedContrast: false, reducedTransparency: false }, viewport: { offset: { x: 0, y: 0 }, scale: 2 } })
    render(<WorkMapView controller={value} />)
    const viewport = screen.getByTestId("work-map-stage").parentElement!
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ x: 80, y: 40, left: 80, top: 40, right: 480, bottom: 440, width: 400, height: 400, toJSON: () => ({}) })
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })

    pointer(node, "pointerdown", { button: 0, isPrimary: true, pointerId: 11, clientX: 280, clientY: 240 })
    pointer(node, "pointermove", { isPrimary: true, pointerId: 11, clientX: 300, clientY: 240 })
    expect(value.checkpointLayout).toHaveBeenLastCalledWith(expect.objectContaining({ [ticket.id]: { x: 110, y: 0 } }))
    pointer(node, "pointerup", { isPrimary: true, pointerId: 11, clientX: 300, clientY: 240 })
    expect(value.checkpointLayout).toHaveBeenLastCalledWith(expect.objectContaining({ [ticket.id]: { x: 100, y: 0 } }))
  })

  it("caps release velocity in scene points using the scale captured at gesture start", () => {
    const value = controller({ preferences: { reducedMotion: false, increasedContrast: false, reducedTransparency: false }, viewport: { offset: { x: 0, y: 0 }, scale: 2 } })
    render(<WorkMapView controller={value} />)
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })
    pointer(node, "pointerdown", { button: 0, isPrimary: true, pointerId: 16, clientX: 0, clientY: 0 })
    pointer(node, "pointermove", { isPrimary: true, pointerId: 16, clientX: 1000, clientY: 0 })
    ;(value as unknown as { viewport: { offset: { x: number; y: number }; scale: number } }).viewport = { offset: { x: 0, y: 0 }, scale: 1 }
    pointer(node, "pointerup", { isPrimary: true, pointerId: 16, clientX: 1400, clientY: 0 })
    expect(vi.mocked(value.checkpointLayout).mock.calls.at(-1)?.[0][ticket.id]!.x).toBeLessThan(310)
  })

  it("uses the last graph pointer anchor for toolbar zoom and immediately settles under Reduced Motion", () => {
    let value: WorkMapController
    const recordViewportPointerAnchor = vi.fn((anchor: { x: number; y: number }) => { (value as unknown as { viewportPointerAnchor: { x: number; y: number } }).viewportPointerAnchor = anchor })
    value = controller({ recordViewportPointerAnchor })
    render(<WorkMapView controller={value} />)
    const viewport = screen.getByTestId("work-map-stage").parentElement!
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({ x: 100, y: 50, left: 100, top: 50, right: 500, bottom: 450, width: 400, height: 400, toJSON: () => ({}) })
    pointer(viewport, "pointermove", { isPrimary: true, pointerId: 17, clientX: 280, clientY: 300 })
    expect(recordViewportPointerAnchor).toHaveBeenLastCalledWith({ x: -20, y: 50 })
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }))
    expect(value.zoomViewport).toHaveBeenLastCalledWith(1.1, { x: -20, y: 50 })

    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })
    pointer(node, "pointerdown", { button: 0, isPrimary: true, pointerId: 18, clientX: 280, clientY: 300 })
    pointer(node, "pointermove", { isPrimary: true, pointerId: 18, clientX: 300, clientY: 300 })
    const countBeforeRelease = vi.mocked(value.checkpointLayout).mock.calls.length
    pointer(node, "pointerup", { isPrimary: true, pointerId: 18, clientX: 320, clientY: 300 })
    expect(value.checkpointLayout).toHaveBeenCalledTimes(countBeforeRelease)
  })

  it("clears cancelled or lost captures without suppressing a later click or applying release inertia", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })

    pointer(node, "pointerdown", { button: 0, isPrimary: true, pointerId: 12, clientX: 10, clientY: 10 })
    pointer(node, "pointermove", { isPrimary: true, pointerId: 12, clientX: 20, clientY: 10 })
    const beforeCancel = vi.mocked(value.checkpointLayout).mock.calls.length
    pointer(node, "pointercancel", { isPrimary: true, pointerId: 12, clientX: 20, clientY: 10 })
    fireEvent.click(node)
    expect(value.checkpointLayout).toHaveBeenCalledTimes(beforeCancel)
    expect(value.select).toHaveBeenCalledWith(ticket.id)

    pointer(node, "pointerdown", { button: 0, isPrimary: true, pointerId: 13, clientX: 10, clientY: 10 })
    pointer(node, "lostpointercapture", { isPrimary: true, pointerId: 13 })
    fireEvent.click(node)
    expect(value.select).toHaveBeenCalledTimes(2)
  })

  it("keeps the primary touch gesture exclusive and stops following for keyboard navigation", () => {
    const value = controller()
    render(<WorkMapView controller={value} />)
    const node = screen.getByRole("button", { name: /shadow ticket: held work/i })
    const viewport = screen.getByTestId("work-map-stage").parentElement!

    pointer(node, "pointerdown", { button: 0, pointerType: "touch", isPrimary: true, pointerId: 14, clientX: 10, clientY: 10 })
    pointer(viewport, "pointerdown", { button: 0, pointerType: "touch", isPrimary: false, pointerId: 15, clientX: 10, clientY: 10 })
    pointer(viewport, "pointermove", { pointerType: "touch", isPrimary: false, pointerId: 15, clientX: 40, clientY: 10 })
    expect(value.checkpointLayout).not.toHaveBeenCalled()
    pointer(node, "pointermove", { pointerType: "touch", isPrimary: true, pointerId: 14, clientX: 20, clientY: 10 })
    expect(value.checkpointLayout).toHaveBeenCalled()

    fireEvent.keyDown(node, { key: "ArrowLeft" })
    expect(value.stopFollowing).toHaveBeenCalledOnce()
    expect(value.moveSelection).toHaveBeenCalledWith("left")
  })

  it("provides a visible keyboard pin toggle and confirms reset from the paused-layout status", () => {
    const pinned = controller({ layout: { positions: { [project.id]: { x: 0, y: 0 }, [ticket.id]: { x: 100, y: 0 } }, pinnedNodeIDs: new Set([ticket.id]) } })
    const { rerender } = render(<WorkMapView controller={pinned} />)
    fireEvent.click(screen.getByRole("button", { name: "Unpin node" }))
    expect(pinned.unpin).toHaveBeenCalledWith(ticket.id)

    const paused = controller({ status: { code: "layout_paused", copy: "Layout paused. Reset layout to continue." } })
    rerender(<WorkMapView controller={paused} />)
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Reset layout" }))
    expect(screen.getByRole("dialog", { name: "Reset work map layout?" })).toHaveTextContent("This clears saved node pins")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset layout" }))
    expect(paused.resetLayout).toHaveBeenCalledOnce()
  })

  it("offers visible follow and stop controls for the selected node", () => {
    const value = controller()
    const { rerender } = render(<WorkMapView controller={value} />)
    fireEvent.click(screen.getByRole("button", { name: "Follow selected node" }))
    expect(value.followSelected).toHaveBeenCalledOnce()
    const following = controller({ followedNodeID: ticket.id, followedNode: ticket })
    rerender(<WorkMapView controller={following} />)
    fireEvent.click(screen.getByRole("button", { name: "Stop following" }))
    expect(following.stopFollowing).toHaveBeenCalledOnce()
  })

  it("keeps natural Tab traversal, restores context-menu focus, and restores the invoking node after exact Escape", async () => {
    const value = controller()
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { callback(0); return 1 })
    const user = userEvent.setup()
    render(<WorkMapView controller={value} />)
    const nodes = screen.getAllByRole("button", { name: /(?:project|shadow ticket):/i })
    expect(nodes.map(node => node.getAttribute("data-work-map-node-id"))).toEqual([project.id, ticket.id])
    nodes[0]!.focus()
    await user.tab()
    expect(document.activeElement).toBe(nodes[1])
    fireEvent.contextMenu(nodes[1]!)
    await user.click(screen.getByRole("menuitem", { name: "Inspect" }))
    expect(nodes[1]).toHaveFocus()
    nodes[1]!.focus()
    fireEvent.keyDown(nodes[1]!, { key: "Escape" })
    expect(value.handleEscape).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(nodes[1])
    requestFrame.mockRestore()
  })
})
