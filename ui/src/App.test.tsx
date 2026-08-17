import { render, screen } from "@testing-library/react"
import { StrictMode } from "react"
import { userEvent } from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { App } from "./App"
import { createShadowControlPlaneFixture } from "./data/control-plane-fixtures"
import { FixtureControlPlaneRepository } from "./repositories/fixture-control-plane-repository"
import { ControlPlaneSession } from "./repositories/control-plane-session"

beforeEach(() => {
  window.localStorage.clear()
  window.location.hash = ""
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__")
})

function installTransportGuards() {
  const fetchSpy = vi.spyOn(globalThis, "fetch")
  const invokeSpy = vi.fn()
  const webSocketSpy = vi.fn()
  const eventSourceSpy = vi.fn()
  const xmlHttpRequestSpy = vi.fn()
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: { invoke: invokeSpy },
  })
  vi.stubGlobal("WebSocket", webSocketSpy)
  vi.stubGlobal("EventSource", eventSourceSpy)
  vi.stubGlobal("XMLHttpRequest", xmlHttpRequestSpy)
  return { fetchSpy, invokeSpy, webSocketSpy, eventSourceSpy, xmlHttpRequestSpy }
}

describe("AgentOS shadow control-plane shell", () => {
  it("loads the validated factory-shadow snapshot with its exact source label", async () => {
    render(<App repository={new FixtureControlPlaneRepository("factory_shadow")} />)

    expect(screen.getByRole("status", { name: "Loading control plane" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getAllByText("Repository fixture — FileCopia shadow").length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByText(/read-only fixture; mutations are disabled/i).length).toBeGreaterThan(0)
  })

  it("reaches a loaded shell under StrictMode instead of reusing a disposed session", async () => {
    render(<StrictMode><App repository={new FixtureControlPlaneRepository("factory_shadow")} /></StrictMode>)

    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
  })

  it("defers disposal only across StrictMode setup replay, then disposes the replaced and final sessions", async () => {
    const disposed: ControlPlaneSession[] = []
    const dispose = ControlPlaneSession.prototype.dispose
    vi.spyOn(ControlPlaneSession.prototype, "dispose").mockImplementation(function (this: ControlPlaneSession) {
      disposed.push(this)
      dispose.call(this)
    })
    const first = new FixtureControlPlaneRepository("factory_shadow")
    const second = new FixtureControlPlaneRepository("work_map_budget")
    const view = render(<StrictMode><App repository={first} /></StrictMode>)
    await screen.findByRole("heading", { name: "Control centre" })
    await Promise.resolve()
    expect(disposed).toHaveLength(0)

    view.rerender(<StrictMode><App repository={second} /></StrictMode>)
    await Promise.resolve()
    expect(disposed).toHaveLength(1)
    view.unmount()
    await Promise.resolve()
    expect(disposed).toHaveLength(2)
    expect(disposed[0]).not.toBe(disposed[1])
  })

  it("recovers through the session retry path without a network or Tauri command", async () => {
    const { fetchSpy, invokeSpy, webSocketSpy, eventSourceSpy, xmlHttpRequestSpy } = installTransportGuards()
    const repository = new FixtureControlPlaneRepository("factory_shadow", {
      snapshot: () => { throw new Error("fixture unavailable") },
      events: () => ({ schema: "agentos.control-plane.events", version: 1, events: [], after: 0, nextAfter: 0, hasMore: false, gapDetected: false, reconnectRequired: false }),
    })
    const user = userEvent.setup()
    render(<App repository={repository} />)

    expect(await screen.findByRole("alert")).toHaveTextContent(/control-plane snapshot is unavailable/i)
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(await screen.findByRole("alert")).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invokeSpy).not.toHaveBeenCalled()
    expect(webSocketSpy).not.toHaveBeenCalled()
    expect(eventSourceSpy).not.toHaveBeenCalled()
    expect(xmlHttpRequestSpy).not.toHaveBeenCalled()
  })

  it("renders the real Work Map from the same session", async () => {
    const user = userEvent.setup()
    render(<App repository={new FixtureControlPlaneRepository("factory_shadow")} />)
    await screen.findByRole("heading", { name: "Control centre" })

    await user.click(screen.getByRole("button", { name: /^Work Map/ }))

    expect(await screen.findByRole("heading", { name: "Work Map" })).toBeInTheDocument()
    expect(screen.queryByText(/preview deferred/i)).not.toBeInTheDocument()
    expect(screen.getAllByText("Repository fixture — FileCopia shadow").length).toBeGreaterThanOrEqual(4)
  })

  it("keeps a confirmed Overview snapshot visible and marks it stale when a retry cannot refresh the repository", async () => {
    const { fetchSpy, invokeSpy, webSocketSpy, eventSourceSpy, xmlHttpRequestSpy } = installTransportGuards()
    let snapshotCalls = 0
    const repository = new FixtureControlPlaneRepository("factory_shadow", {
      snapshot: () => {
        snapshotCalls += 1
        if (snapshotCalls === 1) return createShadowControlPlaneFixture()
        throw new Error("transport details must stay hidden")
      },
      events: after => ({ schema: "agentos.control-plane.events", version: 1, events: [], after, nextAfter: after, hasMore: false, gapDetected: false, reconnectRequired: false }),
    })
    const user = userEvent.setup()
    render(<App repository={repository} />)
    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getByText("FIL-642: Shadow admission is held for human review")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Retry refresh" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/last confirmed snapshot retained/i)
    expect(screen.getByText("FIL-642: Shadow admission is held for human review")).toBeInTheDocument()
    expect(screen.queryByText(/transport details/i)).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invokeSpy).not.toHaveBeenCalled()
    expect(webSocketSpy).not.toHaveBeenCalled()
    expect(eventSourceSpy).not.toHaveBeenCalled()
    expect(xmlHttpRequestSpy).not.toHaveBeenCalled()
  })

  it("makes reconciliation visible on another non-Work-Map route while retaining its confirmed snapshot", async () => {
    let eventCalls = 0
    const repository = new FixtureControlPlaneRepository("factory_shadow", {
      snapshot: createShadowControlPlaneFixture,
      events: after => {
        eventCalls += 1
        return eventCalls === 1
          ? { schema: "agentos.control-plane.events", version: 1, events: [], after, nextAfter: after, hasMore: false, gapDetected: false, reconnectRequired: false }
          : { schema: "agentos.control-plane.events", version: 1, events: [{ sequence: after + 2, occurredAt: "2026-08-17T12:00:00.000Z", kind: "projection_invalidated" }], after, nextAfter: after + 2, hasMore: false, gapDetected: true, reconnectRequired: true }
      },
    })
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })
    await user.click(screen.getByRole("button", { name: /^Projects/ }))
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeInTheDocument()
    expect(screen.getByText("FileCopia")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Retry refresh" }))

    expect(await screen.findByRole("status", { name: /refreshing last confirmed snapshot/i })).toBeInTheDocument()
    expect(screen.getByText("FileCopia")).toBeInTheDocument()
  })
})
