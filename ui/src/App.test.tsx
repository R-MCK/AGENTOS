import { render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { beforeEach, describe, expect, it } from "vitest"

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

describe("AgentOS preview shell", () => {
  it("loads repository-backed preview data with truthful source and authority wording", async () => {
    render(<App repository={repository} />)

    expect(screen.getByRole("status", { name: "Loading preview" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getAllByText("Local preview").length).toBeGreaterThan(0)
    expect(screen.getByText(/read-only preview; no production authority/i)).toBeInTheDocument()
    expect(screen.getByText("3", { selector: "[data-inbox-count]" })).toBeInTheDocument()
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
