import { render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { App } from "./App"
import { FixtureControlPlaneRepository } from "./repositories/fixture-control-plane-repository"

beforeEach(() => {
  window.localStorage.clear()
  window.location.hash = ""
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__")
})

function installTransportGuards() {
  const fetchSpy = vi.spyOn(globalThis, "fetch")
  const invokeSpy = vi.fn()
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: { invoke: invokeSpy },
  })
  return { fetchSpy, invokeSpy }
}

describe("AgentOS shadow control-plane shell", () => {
  it("loads the validated factory-shadow snapshot with its exact source label", async () => {
    render(<App repository={new FixtureControlPlaneRepository("factory_shadow")} />)

    expect(screen.getByRole("status", { name: "Loading control plane" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getAllByText("Repository fixture — FileCopia shadow").length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByText(/read-only fixture; mutations are disabled/i).length).toBeGreaterThan(0)
  })

  it("recovers through the session retry path without a network or Tauri command", async () => {
    const { fetchSpy, invokeSpy } = installTransportGuards()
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
})
