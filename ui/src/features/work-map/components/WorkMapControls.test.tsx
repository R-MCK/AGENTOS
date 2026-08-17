import { act, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { createShadowControlPlaneFixture, createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneEventPage } from "@/domain/control-plane-v1"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { useWorkMapController } from "../use-work-map-controller"
import { WorkMapControls } from "./WorkMapControls"

const NOW = new Date("2026-08-17T12:00:00.000Z")

function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) }
}

async function controls() {
  const fixture = createWorkMapBudgetFixture()
  const session = new ControlPlaneSession({
    loadSnapshot: vi.fn(async () => fixture),
    events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
  })
  await session.load()
  const hook = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => NOW }))
  act(() => hook.result.current.updateFilter({ timeRange: "all" }))
  const view = render(<WorkMapControls controller={hook.result.current} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: "Filters" }))
  return { ...hook, ...view, fixture, refresh: () => view.rerender(<WorkMapControls controller={hook.result.current} />), user }
}

describe("WorkMapControls", () => {
  it("exposes only supported shadow-snapshot status and type choices with grouped keyboard labels", async () => {
    const session = new ControlPlaneSession({
      loadSnapshot: vi.fn(async () => createShadowControlPlaneFixture()),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await session.load()
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => NOW }))
    render(<WorkMapControls controller={result.current} />)
    fireEvent.click(screen.getByRole("button", { name: "Filters" }))

    expect(screen.getByRole("group", { name: "Status" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Type" })).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Restricted" })).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Unknown" })).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Running" })).not.toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Task runs" })).not.toBeInTheDocument()
  })

  it("applies status and type checkbox filters by keyboard and shows their active state", async () => {
    const { refresh, result, user } = await controls()
    const unknown = screen.getByRole("checkbox", { name: "Unknown" })
    unknown.focus()
    await user.keyboard(" ")
    expect(result.current.filter.statuses).toEqual(new Set(["unknown"]))
    refresh()
    expect(screen.getByRole("button", { name: "Filters (1)" })).toHaveAttribute("aria-expanded", "true")

    await user.click(screen.getByRole("checkbox", { name: "Task runs" }))
    expect(result.current.filter.kinds).toEqual(new Set(["task_run"]))
    refresh()
    expect(screen.getByRole("button", { name: "Filters (2)" })).toHaveAttribute("aria-expanded", "true")
  })

  it.each([
    ["Project", "projectID"],
    ["Task", "taskID"],
    ["Agent", "agentID"],
    ["Runner", "runnerID"],
    ["Gate", "gateID"],
  ] as const)("selects an applicable %s without exposing an opaque identifier", async (label, key) => {
    const { result, user } = await controls()
    const select = screen.getByRole("combobox", { name: label })
    select.focus()
    await user.keyboard("{Enter}")
    const option = screen.getAllByRole("option").find(candidate => !candidate.textContent?.startsWith("All "))!

    expect(option.textContent).not.toMatch(/^[a-f0-9]{32,}$/i)
    await user.click(option)
    expect(result.current.filter[key]).not.toBeNull()
  })

  it("clears an active intersection without retaining hidden entity choices", async () => {
    const { refresh, result, user } = await controls()
    const task = screen.getByRole("combobox", { name: "Task" })
    task.focus()
    await user.keyboard("{Enter}")
    const taskOption = screen.getAllByRole("option").find(option => !option.textContent?.startsWith("All "))!
    await user.click(taskOption)
    refresh()
    await user.click(screen.getByRole("checkbox", { name: "Unknown" }))
    expect(result.current.filter.statuses).toEqual(new Set(["unknown"]))
    expect(result.current.hasActiveFilters).toBe(true)
    refresh()

    await user.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(result.current.filter).toMatchObject({ timeRange: "live", projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null })
    expect(result.current.filter.statuses).toEqual(new Set())
    expect(result.current.filter.kinds).toEqual(new Set())
  })

  it("uses the controller projection clock, not the wall clock, for 24-hour entity availability", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const fixture = createWorkMapBudgetFixture()
    const session = new ControlPlaneSession({
      loadSnapshot: vi.fn(async () => fixture),
      events: vi.fn(async after => parseControlPlaneEventPage({ schema: "agentos.control-plane.events", version: 1, after, nextAfter: after, events: [], hasMore: false, gapDetected: false, reconnectRequired: false })),
    })
    await session.load()
    const { result } = renderHook(() => useWorkMapController({ session, storage: storage(), now: () => new Date("2030-01-01T00:00:00.000Z") }))
    act(() => result.current.updateFilter({ timeRange: "24h" }))
    render(<WorkMapControls controller={result.current} />)
    fireEvent.click(screen.getByRole("button", { name: "Filters" }))

    expect(result.current.projectionNow).toEqual(new Date("2030-01-01T00:00:00.000Z"))
    expect(screen.queryByRole("combobox", { name: "Task" })).not.toBeInTheDocument()
    vi.useRealTimers()
  })
})
