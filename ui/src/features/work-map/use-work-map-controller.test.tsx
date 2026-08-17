import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture, createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneEventPage, parseControlPlaneSnapshot } from "@/domain/control-plane-v1"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { WORK_MAP_PREFERENCES_KEY } from "./domain/preferences"
import { useWorkMapController } from "./use-work-map-controller"

function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), values }
}

function snapshotAt(sequence: number) {
  const value = structuredClone(createShadowControlPlaneFixture())
  value.cursor.sequence = sequence
  return parseControlPlaneSnapshot(value)
}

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
  return renderHook(() => useWorkMapController({ session: controlPlane, storage: storage(), budget, now: () => new Date("2026-08-17T12:00:00.000Z") }))
}

describe("useWorkMapController", () => {
  it("scopes project focus before budgeting so foreign work cannot starve the selected project", async () => {
    const raw = structuredClone(createWorkMapBudgetFixture()) as unknown as {
      projects: Array<Record<string, unknown>>
      workMap: { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> }
    }
    const targetProject = raw.workMap.nodes.find(node => node.kind === "project")!
    const targetRun = raw.workMap.nodes.find(node => node.kind === "task_run")!
    const foreignProjectID = "f".repeat(64)
    raw.projects.push({ id: foreignProjectID, name: "Foreign project", repository: "foreign/repo", defaultBranch: null })
    raw.workMap.nodes.push({ ...targetProject, id: foreignProjectID, projectID: foreignProjectID, parentID: null, label: "Foreign project", title: "Foreign project", details: { ...(targetProject.details as Record<string, unknown>), projectID: foreignProjectID, name: "Foreign project", repository: "foreign/repo" } })
    for (let index = 0; index < 251; index++) {
      const id = `${"e".repeat(60)}${index.toString(16).padStart(4, "0")}`
      raw.workMap.nodes.push({ ...targetRun, id, projectID: foreignProjectID, parentID: foreignProjectID, label: `Foreign blocked work ${index + 1}`, title: `Foreign blocked work ${index + 1}`, details: { ...(targetRun.details as Record<string, unknown>), runID: id, stage: "needs_attention", outcome: "UNKNOWN" } })
    }
    const snapshot = parseControlPlaneSnapshot(raw)
    const { result } = await loadedController(snapshot)
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const selectedProject = result.current.projection.nodes.find(node => node.id === targetProject.id)!

    act(() => result.current.focusProject(selectedProject.id))

    expect(result.current.scene).toEqual({ kind: "project", projectNodeID: targetProject.id })
    expect(result.current.projection.nodes).toHaveLength(250)
    expect(result.current.projection.nodes.every(node => node.projectID === targetProject.projectID)).toBe(true)
    expect(result.current.projection.nodes.some(node => node.kind === "overflow_group")).toBe(false)

    act(() => result.current.updateFilter({ projectID: foreignProjectID }))
    expect(result.current.scene).toEqual({ kind: "project", projectNodeID: targetProject.id })
    expect(result.current.projection.nodes).toHaveLength(0)
  })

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

  it("auto-frames only an initial or explicit-recentered project view and preserves a manual viewport", async () => {
    const { result } = await loadedController()
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    const framed = { offset: { x: 32, y: -18 }, scale: 0.62 }
    const manual = { offset: { x: 91, y: 37 }, scale: 0.8 }

    act(() => result.current.focusProject(project.id))
    expect(result.current.isViewportAutoFramed).toBe(true)
    act(() => result.current.frameViewport?.(framed))
    expect(result.current.viewport).toEqual(framed)
    act(() => result.current.setViewport(manual))
    expect(result.current.isViewportAutoFramed).toBe(false)
    act(() => result.current.frameViewport?.({ offset: { x: 0, y: 0 }, scale: 0.35 }))
    expect(result.current.viewport).toEqual(manual)

    act(() => result.current.handleEscape())
    act(() => result.current.focusProject(project.id))
    expect(result.current.isViewportAutoFramed).toBe(false)
    expect(result.current.viewport).toEqual(manual)
    act(() => result.current.recenterViewport())
    expect(result.current.isViewportAutoFramed).toBe(true)
    act(() => result.current.frameViewport?.(framed))
    expect(result.current.viewport).toEqual(framed)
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

  it("retains only a finite transient viewport pointer anchor for graph toolbar zoom", async () => {
    const { result } = await loadedController()
    expect(result.current.viewportPointerAnchor).toEqual({ x: 0, y: 0 })
    act(() => result.current.recordViewportPointerAnchor({ x: 48, y: -22 }))
    expect(result.current.viewportPointerAnchor).toEqual({ x: 48, y: -22 })
    act(() => result.current.recordViewportPointerAnchor({ x: Number.NaN, y: 0 }))
    expect(result.current.viewportPointerAnchor).toEqual({ x: 48, y: -22 })
  })

  it("recentres a followed visible node for confirmed layout updates and stops after manual stop", async () => {
    const { result } = await loadedController()
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.select(project.id))
    act(() => result.current.followSelected())
    act(() => result.current.applyConfirmedLayout({ ...result.current.layout.positions, [project.id]: { x: 380, y: -45 } }))
    expect(result.current.followedNodeID).toBe(project.id)
    expect(result.current.viewport).toEqual({ offset: { x: -380, y: 45 }, scale: 1 })

    act(() => result.current.stopFollowing())
    const stoppedViewport = result.current.viewport
    act(() => result.current.applyConfirmedLayout({ ...result.current.layout.positions, [project.id]: { x: 720, y: 30 } }))
    expect(result.current.viewport).toEqual(stoppedViewport)
  })

  it("stops follow before checkpointing a pinned manual layout", async () => {
    const { result } = await loadedController()
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.select(project.id))
    act(() => result.current.pin(project.id))
    act(() => result.current.followSelected())
    act(() => result.current.checkpointLayout({ ...result.current.layout.positions, [project.id]: { x: 41, y: 42 } }))

    expect(result.current.followedNodeID).toBeNull()
    expect(result.current.layout.pinnedNodeIDs).toContain(project.id)
    expect(result.current.layout.positions[project.id]).toEqual({ x: 41, y: 42 })
  })

  it("persists finite pinned checkpoints across a confirmed-session rebuild", async () => {
    const controlPlane = session()
    await controlPlane.load()
    const preferences = storage()
    const { result, unmount } = renderHook(() => useWorkMapController({ session: controlPlane, storage: preferences }))
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    const moved = { x: 141, y: 242 }
    act(() => result.current.pin(project.id))
    act(() => result.current.checkpointLayout({ ...result.current.layout.positions, [project.id]: moved }))
    await act(async () => result.current.retry())

    expect(result.current.layout.positions[project.id]).toEqual(moved)
    expect(JSON.parse(preferences.values.get(WORK_MAP_PREFERENCES_KEY)!).pins[`${project.projectID}::${project.id}`]).toEqual(moved)
    unmount()

    const rebuilt = renderHook(() => useWorkMapController({ session: controlPlane, storage: preferences }))
    expect(rebuilt.result.current.layout.positions[project.id]).toEqual(moved)
  })

  it("clears an expanded aggregate that is no longer available in the base projection", async () => {
    const { result } = await loadedController(createWorkMapBudgetFixture(), { maxNodes: 20, maxEdges: 30 })
    act(() => result.current.updateFilter({ timeRange: "all" }))
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.focus(project.id))
    const aggregate = result.current.projection.nodes.find(node => node.kind === "overflow_group" || node.kind === "history_group")!
    act(() => result.current.focus(aggregate.id))
    expect(result.current.expansion.requestedGroupID).toBe(aggregate.id)

    act(() => result.current.updateFilter({ query: "no matching work" }))
    expect(result.current.expansion.requestedGroupID).toBeNull()
  })

  it("subscribes to external reconciling and stale session transitions", async () => {
    const snapshot = createShadowControlPlaneFixture()
    let rejectRefresh: (error: Error) => void = () => undefined
    const controlPlane = new ControlPlaneSession({
      loadSnapshot: vi.fn().mockResolvedValueOnce(snapshot).mockImplementationOnce(() => new Promise((_, reject) => { rejectRefresh = reject })),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await controlPlane.load()
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, storage: storage() }))

    let refresh!: Promise<void>
    act(() => { refresh = controlPlane.retry() })
    expect(result.current.status.code).toBe("reconciling")
    await act(async () => { rejectRefresh(new Error("raw transport detail")); await refresh })
    expect(result.current.status).toEqual({ code: "stale", copy: "Showing the last confirmed work map while refresh is unavailable." })
  })

  it("repairs presentation references to removed nodes while retaining surviving layout checkpoints", async () => {
    const controlPlane = session()
    await controlPlane.load()
    const initial = controlPlane.state
    const { result, rerender } = renderHook(({ state }) => useWorkMapController({ session: controlPlane, sessionState: state, storage: storage(), now: () => new Date("2026-08-17T12:00:00.000Z") }), { initialProps: { state: initial } })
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
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, storage: storage() }))
    await act(async () => result.current.retry())

    expect(result.current.status).toEqual({ code: "stale", copy: "Showing the last confirmed work map while refresh is unavailable." })
    expect(result.current.projection.nodes).not.toHaveLength(0)
  })

  it("mirrors a supplied session-state override after its own retry completes", async () => {
    const controlPlane = new ControlPlaneSession({
      loadSnapshot: vi.fn().mockResolvedValueOnce(snapshotAt(42)).mockResolvedValueOnce(snapshotAt(42)),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await controlPlane.load()
    const loaded = controlPlane.state
    if (loaded.status !== "loaded") throw new Error("expected a loaded control-plane session")
    const staleOverride = { ...loaded, status: "stale" as const, reconnectRequired: true, reason: "repository_unavailable" as const }
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, sessionState: staleOverride, storage: storage() }))

    await act(async () => result.current.retry())
    expect(result.current.sessionState).toMatchObject({ status: "loaded", confirmedSequence: 42 })
  })

  it("ignores an old session retry after the hook switches sessions", async () => {
    let resolveOld: (value: ReturnType<typeof snapshotAt>) => void = () => undefined
    const oldSession = new ControlPlaneSession({
      loadSnapshot: vi.fn().mockResolvedValueOnce(snapshotAt(42)).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve })),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    const replacement = session(snapshotAt(50))
    await oldSession.load()
    await replacement.load()
    const { result, rerender } = renderHook(({ active }) => useWorkMapController({ session: active, storage: storage() }), { initialProps: { active: oldSession } })
    let oldRetry!: Promise<void>
    act(() => { oldRetry = result.current.retry() })
    rerender({ active: replacement })
    await act(async () => { resolveOld(snapshotAt(43)); await oldRetry })

    expect(result.current.sessionState).toMatchObject({ status: "loaded", confirmedSequence: 50 })
  })

  it("lets only the last overlapping controller retry update a supplied state override", async () => {
    let resolveFirst: (value: ReturnType<typeof snapshotAt>) => void = () => undefined
    let resolveSecond: (value: ReturnType<typeof snapshotAt>) => void = () => undefined
    const controlPlane = new ControlPlaneSession({
      loadSnapshot: vi.fn()
        .mockResolvedValueOnce(snapshotAt(42))
        .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
        .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve })),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await controlPlane.load()
    const loaded = controlPlane.state
    if (loaded.status !== "loaded") throw new Error("expected a loaded control-plane session")
    const staleOverride = { ...loaded, status: "stale" as const, reconnectRequired: true, reason: "repository_unavailable" as const }
    const { result } = renderHook(() => useWorkMapController({ session: controlPlane, sessionState: staleOverride, storage: storage() }))
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => {
      first = result.current.retry()
      second = result.current.retry()
    })
    await act(async () => { resolveSecond(snapshotAt(42)); await second })
    expect(result.current.sessionState.status).toBe("loaded")
    await act(async () => { resolveFirst(snapshotAt(42)); await first })
    expect(result.current.sessionState.status).toBe("loaded")
  })

  it("does not update after an in-flight retry completes post-unmount", async () => {
    let resolveRefresh: (value: ReturnType<typeof snapshotAt>) => void = () => undefined
    const controlPlane = new ControlPlaneSession({
      loadSnapshot: vi.fn().mockResolvedValueOnce(snapshotAt(42)).mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve })),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await controlPlane.load()
    const { result, unmount } = renderHook(() => useWorkMapController({ session: controlPlane, sessionState: controlPlane.state, storage: storage() }))
    let retry!: Promise<void>
    act(() => { retry = result.current.retry() })
    unmount()
    await act(async () => { resolveRefresh(snapshotAt(42)); await retry })

    expect(controlPlane.state).toMatchObject({ status: "loaded", confirmedSequence: 42 })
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
