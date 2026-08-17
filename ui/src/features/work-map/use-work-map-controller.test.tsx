import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture, createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneEventPage, parseControlPlaneSnapshot } from "@/domain/control-plane-v1"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { useWorkMapController } from "./use-work-map-controller"

function session(snapshot = createShadowControlPlaneFixture()) {
  return new ControlPlaneSession({
    loadSnapshot: vi.fn(async () => snapshot),
    events: vi.fn(async after => parseControlPlaneEventPage({
      schema: "agentos.control-plane.events", version: 1, after, nextAfter: after,
      events: [], hasMore: false, gapDetected: false, reconnectRequired: false,
    })),
  })
}

async function loadedController(snapshot = createShadowControlPlaneFixture(), budget?: { maxNodes: number; maxEdges: number }) {
  const controlPlane = session(snapshot)
  await controlPlane.load()
  return renderHook(() => useWorkMapController({ session: controlPlane, budget, now: () => new Date("2026-08-17T12:00:00.000Z") }))
}

describe("useWorkMapController", () => {
  it("starts in a constellation and focuses projects then local graph selection", async () => {
    const { result } = await loadedController()
    const project = result.current.projection.nodes.find(node => node.kind === "project")!

    expect(result.current.scene).toEqual({ kind: "constellation" })
    act(() => result.current.focus(project.id))
    expect(result.current.scene).toEqual({ kind: "project", projectNodeID: project.id })
    expect(result.current.selectedNodeID).toBe(project.id)

    act(() => result.current.updateFilter({ timeRange: "all" }))
    const ticket = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    act(() => result.current.focus(ticket.id))
    expect(result.current.localFocusNodeID).toBe(ticket.id)
  })

  it("unwinds Escape in follow, local, aggregate, then project order", async () => {
    const { result } = await loadedController(createWorkMapBudgetFixture(), { maxNodes: 20, maxEdges: 30 })
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.focus(project.id))
    const aggregate = result.current.projection.nodes.find(node => node.kind === "overflow_group" || node.kind === "history_group")!
    act(() => result.current.focus(aggregate.id))
    act(() => result.current.focus(result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!.id))
    act(() => result.current.followSelected())

    act(() => result.current.handleEscape())
    expect(result.current.followedNodeID).toBeNull()
    act(() => result.current.handleEscape())
    expect(result.current.localFocusNodeID).toBeNull()
    act(() => result.current.handleEscape())
    expect(result.current.expansion.requestedGroupID).toBeNull()
    act(() => result.current.handleEscape())
    expect(result.current.scene).toEqual({ kind: "constellation" })
  })

  it("stops follow for manual navigation and resets a non-finite layout to canonical positions", async () => {
    const { result } = await loadedController()
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.select(project.id))
    act(() => result.current.followSelected())
    act(() => result.current.panViewport({ x: 10, y: 20 }))
    expect(result.current.followedNodeID).toBeNull()

    act(() => result.current.checkpointLayout({ ...result.current.layout.positions, [project.id]: { x: Number.NaN, y: 0 } }))
    expect(result.current.layoutStatus).toBe("paused")
    act(() => result.current.resetLayout())
    expect(result.current.layoutStatus).toBe("ready")
    expect(result.current.layout.positions[project.id]).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }))
  })

  it("repairs presentation references to removed nodes while retaining surviving layout checkpoints", async () => {
    const controlPlane = session()
    await controlPlane.load()
    const initial = controlPlane.state
    const { result, rerender } = renderHook(({ state }) => useWorkMapController({ session: controlPlane, sessionState: state, now: () => new Date("2026-08-17T12:00:00.000Z") }), { initialProps: { state: initial } })
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const ticket = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.select(ticket.id))
    act(() => result.current.checkpointLayout({ ...result.current.layout.positions, [project.id]: { x: 77, y: 88 } }))

    const withoutTicket = structuredClone(createShadowControlPlaneFixture())
    withoutTicket.workMap.nodes = withoutTicket.workMap.nodes.filter(node => node.id !== ticket.id)
    withoutTicket.workMap.edges = withoutTicket.workMap.edges.filter(edge => edge.sourceID !== ticket.id && edge.targetID !== ticket.id)
    const snapshot = parseControlPlaneSnapshot(withoutTicket)
    rerender({ state: { status: "loaded", snapshot, confirmedSequence: snapshot.cursor.sequence, reconnectRequired: false, reason: null } })

    expect(result.current.selectedNodeID).toBeNull()
    expect(result.current.layout.positions[project.id]).toEqual({ x: 77, y: 88 })
  })

  it("keeps the last confirmed projection when a refresh becomes stale", async () => {
    const snapshot = createShadowControlPlaneFixture()
    const controlPlane = new ControlPlaneSession({
      loadSnapshot: vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error("raw transport detail")),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await controlPlane.load()
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane }))
    await act(async () => result.current.retry())

    expect(result.current.status).toEqual({ code: "stale", copy: "Showing the last confirmed work map while refresh is unavailable." })
    expect(result.current.projection.nodes).not.toHaveLength(0)
  })

  it("tracks reduced-motion changes immediately and only exposes bounded session status", async () => {
    const media = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    vi.stubGlobal("matchMedia", media)
    const { result } = await loadedController()
    expect(result.current.preferences.reducedMotion).toBe(false)
    const change = media.mock.results[0]!.value.addEventListener.mock.calls[0]![1]
    act(() => change({ matches: true }))
    expect(result.current.preferences.reducedMotion).toBe(true)
    expect(result.current.status.code).toMatch(/^(loading|loaded|reconciling|stale|failed|layout_paused)$/)
    vi.unstubAllGlobals()
  })
})
