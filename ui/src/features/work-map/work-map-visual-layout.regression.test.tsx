import { act, render, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture, createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneEventPage } from "@/domain/control-plane-v1"
import { FixtureControlPlaneRepository } from "@/repositories/fixture-control-plane-repository"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { WorkMapView } from "./WorkMapView"
import { useWorkMapController } from "./use-work-map-controller"

const DESKTOP = { width: 1280, height: 800 }
const MOBILE = { width: 390, height: 844 }
const MOBILE_STAGE = { width: 361, height: 464 }
const FIXED_NOW = new Date("2026-08-17T12:00:00.000Z")
const NODE_SIZE = { width: 184, height: 146 }

function storage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

function rect(width: number, height: number): DOMRect {
  return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height, toJSON: () => ({}) } as DOMRect
}

function fixtureSession() {
  const snapshot = createShadowControlPlaneFixture()
  return new ControlPlaneSession({
    loadSnapshot: vi.fn(async () => snapshot),
    events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
  })
}

function stage(container: HTMLElement, viewport: { width: number; height: number }) {
  const stage = container.querySelector<HTMLElement>("[data-testid='work-map-stage']")!
  const viewportElement = stage.parentElement!
  Object.defineProperty(viewportElement, "getBoundingClientRect", { configurable: true, value: () => rect(viewport.width, viewport.height) })
  act(() => window.dispatchEvent(new Event("resize")))
  return { stage, viewportElement, canvas: container.querySelector<SVGSVGElement>("svg.work-map-canvas")! }
}

function visibleNodeCount(container: HTMLElement, viewport: { width: number; height: number }, scale = 1) {
  return [...container.querySelectorAll<HTMLButtonElement>("button[data-work-map-node-id]")].filter(node => {
    const left = Number.parseFloat(node.style.left)
    const top = Number.parseFloat(node.style.top)
    const centerX = viewport.width / 2 + left * scale
    const centerY = viewport.height / 2 + top * scale
    return Number.isFinite(left) && Number.isFinite(top) && centerX >= 0 && centerY >= 0 && centerX <= viewport.width && centerY <= viewport.height
  }).length
}

function nodeBounds(container: HTMLElement, nodeID: string, viewport: { width: number; height: number }, view: { offset: { x: number; y: number }; scale: number }) {
  const node = container.querySelector<HTMLButtonElement>(`button[data-work-map-node-id='${nodeID}']`)
  if (!node) throw new Error(`Missing work-map node: ${nodeID}`)
  const left = Number.parseFloat(node.style.left)
  const top = Number.parseFloat(node.style.top)
  const width = NODE_SIZE.width * view.scale
  const height = NODE_SIZE.height * view.scale
  const centerX = viewport.width / 2 + view.offset.x + left * view.scale
  const centerY = viewport.height / 2 + view.offset.y + top * view.scale
  return { left: centerX - width / 2, right: centerX + width / 2, top: centerY - height / 2, bottom: centerY + height / 2 }
}

function intersectsViewport(bounds: { left: number; right: number; top: number; bottom: number }, viewport: { width: number; height: number }) {
  return bounds.right > 0 && bounds.left < viewport.width && bounds.bottom > 0 && bounds.top < viewport.height
}

describe("Work Map visual layout regression", () => {
  it("gives the desktop constellation a real stage and keeps a factory ticket practically visible after focusing", async () => {
    const session = fixtureSession()
    await act(async () => session.load())
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => FIXED_NOW }))
    const { container, rerender } = render(<WorkMapView controller={result.current} />)
    const constellation = stage(container, DESKTOP)

    expect(constellation.canvas).toHaveAttribute("width", String(DESKTOP.width))
    expect(constellation.canvas).toHaveAttribute("height", String(DESKTOP.height))
    expect(visibleNodeCount(container, DESKTOP)).toBeGreaterThanOrEqual(1)

    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    const ticket = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    act(() => result.current.focusProject(project.id))
    expect(result.current.scene).toEqual({ kind: "project", projectNodeID: project.id })
    await waitFor(() => expect(result.current.layout.positions[ticket.id]).toBeDefined())
    rerender(<WorkMapView controller={result.current} />)
    expect(container.querySelectorAll("button[data-work-map-node-id]")).toHaveLength(2)
    stage(container, DESKTOP)
    expect(visibleNodeCount(container, DESKTOP, result.current.viewport.scale)).toBeGreaterThanOrEqual(2)
  })

  it("keeps the 250-node budget graph useful in a desktop viewport without reducing its semantic graph", async () => {
    const fixture = createWorkMapBudgetFixture()
    const session = new ControlPlaneSession(new FixtureControlPlaneRepository("work_map_budget"))
    await act(async () => session.load())
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => FIXED_NOW }))
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    act(() => result.current.focusProject(project.id))
    const { container } = render(<WorkMapView controller={result.current} />)
    const focused = stage(container, DESKTOP)

    expect(fixture.workMap.nodes).toHaveLength(250)
    expect(fixture.workMap.edges).toHaveLength(500)
    expect(container.querySelectorAll("button[data-work-map-node-id]")).toHaveLength(250)
    expect(container.querySelectorAll(".work-map-canvas [data-testid^='work-map-edge-']")).toHaveLength(500)
    expect(focused.canvas).toHaveAttribute("width", String(Math.round(DESKTOP.width / result.current.viewport.scale)))
    expect(focused.canvas).toHaveAttribute("height", String(Math.round(DESKTOP.height / result.current.viewport.scale)))
    expect(visibleNodeCount(container, DESKTOP, result.current.viewport.scale)).toBeGreaterThanOrEqual(12)
  })

  it("keeps a constellation project selectable on a phone-sized viewport", async () => {
    const session = fixtureSession()
    await act(async () => session.load())
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => FIXED_NOW }))
    const { container } = render(<WorkMapView controller={result.current} />)
    const constellation = stage(container, MOBILE)

    expect(constellation.canvas).toHaveAttribute("width", String(MOBILE.width))
    expect(constellation.canvas).toHaveAttribute("height", String(MOBILE.height))
    expect(visibleNodeCount(container, MOBILE)).toBeGreaterThanOrEqual(1)
  })

  it("fits the default focused factory graph inside a phone-sized stage with both semantic nodes hittable", async () => {
    const session = fixtureSession()
    await act(async () => session.load())
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => FIXED_NOW }))
    const project = result.current.projection.nodes.find(node => node.kind === "project")!
    const ticket = result.current.projection.nodes.find(node => node.kind === "shadow_ticket")!
    act(() => result.current.focusProject(project.id))
    await waitFor(() => expect(result.current.layout.positions[ticket.id]).toBeDefined())
    const { container } = render(<WorkMapView controller={result.current} />)
    stage(container, MOBILE_STAGE)

    const projectBounds = nodeBounds(container, project.id, MOBILE_STAGE, result.current.viewport)
    const ticketBounds = nodeBounds(container, ticket.id, MOBILE_STAGE, result.current.viewport)
    expect(intersectsViewport(projectBounds, MOBILE_STAGE)).toBe(true)
    expect(intersectsViewport(ticketBounds, MOBILE_STAGE)).toBe(true)
  })
})
