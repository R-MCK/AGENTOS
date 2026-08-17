import { render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { App } from "./App"
import { createPreviewControlCentreFixture } from "./data/preview-control-centre-fixture"
import type { ControlCentreRepository } from "./repositories/control-centre-repository"

const repository: ControlCentreRepository = {
  loadSnapshot: async () => createPreviewControlCentreFixture(),
  createLocalDraft: async () => {
    throw new Error("not part of the shell")
  },
}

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

describe("AgentOS preview shell", () => {
  it("loads repository-backed preview data with truthful source and authority wording", async () => {
    render(<App repository={repository} />)

    expect(screen.getByRole("status", { name: "Loading preview" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getAllByText("Local preview").length).toBeGreaterThan(0)
    expect(screen.getByText(/read-only preview; no production authority/i)).toBeInTheDocument()
    expect(screen.getByText("3", { selector: "[data-inbox-count]" })).toBeInTheDocument()
  })

  it("fails closed when repository source or authority values are not recognized", async () => {
    const fixture = createPreviewControlCentreFixture()
    const changingRepository: ControlCentreRepository = {
      loadSnapshot: async () => ({ ...fixture, source: "Changed source" as never, authority: "changed_authority" as never }),
      createLocalDraft: repository.createLocalDraft,
    }
    render(<App repository={changingRepository} />)

    await screen.findByRole("heading", { name: "Control centre" })
    expect(screen.getAllByText("Unrecognized preview source").length).toBeGreaterThan(0)
    expect(screen.getByText("Authority boundary not established")).toBeInTheDocument()
    expect(screen.queryByText("Local preview")).not.toBeInTheDocument()
    expect(screen.getByText("Unverified preview boundary")).toBeInTheDocument()
    expect(screen.getByText(/trust claims are withheld/i)).toBeInTheDocument()
    expect(screen.queryByText(/read-only control centre/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/no network or production authority/i)).not.toBeInTheDocument()
    expect(screen.getAllByRole("status", { name: "Unrecognized preview source" })[0]).toHaveClass("status-pill-attention")
  })

  it("withholds read-only authority claims when only the source is unknown", async () => {
    const fixture = createPreviewControlCentreFixture()
    const changingRepository: ControlCentreRepository = {
      loadSnapshot: async () => ({ ...fixture, source: "Changed source" as never }),
      createLocalDraft: repository.createLocalDraft,
    }
    render(<App repository={changingRepository} />)

    await screen.findByRole("heading", { name: "Control centre" })
    expect(screen.getByText("Authority boundary not established")).toBeInTheDocument()
    expect(screen.queryByText(/read-only preview; no production authority/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/no network or production authority/i)).not.toBeInTheDocument()
  })

  it("renders every section and keeps the selected section in local storage", async () => {
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    for (const section of ["Overview", "Work Map", "Inbox", "Tasks", "Runners", "Projects"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${section}`) })).toBeInTheDocument()
    }

    await user.click(screen.getByRole("button", { name: /^Inbox/ }))
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeInTheDocument()
    expect(window.localStorage.getItem("agentos.preview.section")).toBe("inbox")
    expect(screen.getByRole("button", { name: /^Inbox/ })).toHaveAttribute("aria-current", "page")
  })

  it("opens the deferred Work Map notice without fabricating a graph", async () => {
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    await user.click(screen.getByRole("button", { name: /^Work Map/ }))

    expect(await screen.findByRole("heading", { name: "Work Map preview deferred" })).toBeInTheDocument()
    expect(screen.getByText(/native preview remains the reference/i)).toBeInTheDocument()
    expect(screen.queryByRole("img", { name: /graph|map/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/point.3|connected/i)).not.toBeInTheDocument()
  })

  it("asserts route content for all six destinations", async () => {
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    const routes = [
      { label: /^Overview/, heading: "Control centre", content: "At a glance" },
      { label: /^Work Map/, heading: "Work Map preview deferred", content: "No graph rendered" },
      { label: /^Inbox/, heading: "Inbox", content: "3 open items" },
      { label: /^Tasks/, heading: "Tasks", content: "Harden upload admission" },
      { label: /^Runners/, heading: "Runners", content: "mini-pc-01" },
      { label: /^Projects/, heading: "Projects", content: "FileCopia DMS" },
    ]

    for (const route of routes) {
      await user.click(screen.getByRole("button", { name: route.label }))
      expect(await screen.findByRole("heading", { name: route.heading })).toBeInTheDocument()
      expect(screen.getByText(route.content)).toBeInTheDocument()
    }
  })

  it("recovers from repository errors without attempting a network or Tauri command", async () => {
    const failingRepository: ControlCentreRepository = {
      loadSnapshot: async () => {
        throw new Error("preview unavailable")
      },
      createLocalDraft: repository.createLocalDraft,
    }
    render(<App repository={failingRepository} />)

    expect(await screen.findByRole("alert")).toHaveTextContent("preview unavailable")
    expect(screen.getByRole("button", { name: "Retry preview" })).toBeInTheDocument()
  })

  it("does not call fetch or Tauri invoke while loading and navigating", async () => {
    const { fetchSpy, invokeSpy } = installTransportGuards()
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    for (const label of [/^Inbox/, /^Tasks/, /^Runners/, /^Projects/, /^Work Map/]) {
      await user.click(screen.getByRole("button", { name: label }))
    }

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invokeSpy).not.toHaveBeenCalled()
  })

  it("does not call fetch or Tauri invoke while retrying an error", async () => {
    const { fetchSpy, invokeSpy } = installTransportGuards()
    const failingRepository: ControlCentreRepository = {
      loadSnapshot: async () => { throw new Error("preview unavailable") },
      createLocalDraft: repository.createLocalDraft,
    }
    const user = userEvent.setup()
    render(<App repository={failingRepository} />)
    await screen.findByRole("alert")
    await user.click(screen.getByRole("button", { name: "Retry preview" }))
    await screen.findByRole("alert")

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invokeSpy).not.toHaveBeenCalled()
  })

  it("supports keyboard navigation with visible focusable section controls", async () => {
    const user = userEvent.setup()
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    const overview = screen.getByRole("button", { name: /^Overview/ })
    overview.focus()
    await user.keyboard("{ArrowDown}")

    expect(screen.getByRole("button", { name: /^Work Map/ })).toHaveFocus()
  })

  it("retains a persisted selection on the next render", async () => {
    window.localStorage.setItem("agentos.preview.section", "projects")
    render(<App repository={repository} />)

    expect(await screen.findByRole("heading", { name: "Projects" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Projects/ })).toHaveAttribute("aria-current", "page")
  })

  it("keeps the footer's accessible names aligned with visible authority text", async () => {
    render(<App repository={repository} />)
    await screen.findByRole("heading", { name: "Control centre" })

    const footer = screen.getByRole("contentinfo")
    expect(footer).toHaveTextContent("Read-only preview; no production authority")
    expect(footer).not.toHaveAttribute("aria-label", "Authority boundary")
  })
})
