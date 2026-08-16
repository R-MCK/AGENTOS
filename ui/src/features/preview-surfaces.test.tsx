import { cleanup, render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import { OverviewView } from "@/features/overview/OverviewView"
import { InboxView } from "@/features/inbox/InboxView"
import { ProjectsView } from "@/features/projects/ProjectsView"
import { RunnersView } from "@/features/runners/RunnersView"

const snapshot = createPreviewControlCentreFixture()

describe("preview feature surfaces", () => {
  it("shows the first unresolved attention item and routes its review action to Inbox", async () => {
    const user = userEvent.setup()
    const navigate = vi.fn()

    render(<OverviewView snapshot={snapshot} navigate={navigate} />)

    expect(screen.getByRole("heading", { name: "Review pull request handoff" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /review inbox/i }))
    expect(navigate).toHaveBeenCalledWith("inbox")
  })

  it("shows at most four recent tasks and routes each task action to Tasks", async () => {
    const user = userEvent.setup()
    const navigate = vi.fn()
    const tasks = Array.from({ length: 5 }, (_, index) => ({
      ...snapshot.tasks[0],
      id: `task-${index}`,
      title: `Task ${index}`,
    }))

    render(<OverviewView snapshot={{ ...snapshot, tasks }} navigate={navigate} />)

    expect(screen.getAllByRole("button", { name: /Task [0-3]/ })).toHaveLength(4)
    expect(screen.queryByRole("button", { name: /Task 4/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Task 0FileCopia DMS/ }))
    expect(navigate).toHaveBeenCalledWith("tasks")
  })

  it("excludes resolved inbox items and exposes no mutation controls", () => {
    render(<InboxView snapshot={snapshot} />)

    expect(screen.getByText("3 open items")).toBeInTheDocument()
    expect(screen.queryByText("Confirm test-suite evidence")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /approve|resolve|dismiss|retry/i })).not.toBeInTheDocument()
  })

  it("renders honest empty states for inbox, runners, and projects", () => {
    const emptySnapshot = { ...snapshot, inboxItems: [], runners: [], projects: [] }

    render(<InboxView snapshot={emptySnapshot} />)
    expect(screen.getByRole("heading", { name: "Inbox is clear" })).toBeInTheDocument()

    render(<RunnersView runners={[]} />)
    expect(screen.getByRole("heading", { name: "No runners available" })).toBeInTheDocument()

    render(<ProjectsView projects={[]} />)
    expect(screen.getByRole("heading", { name: "No projects available" })).toBeInTheDocument()
  })

  it("shows bounded project fields and explicit runner health text", () => {
    render(<ProjectsView projects={snapshot.projects} />)
    expect(screen.getByText("filecopia-com/dms")).toBeInTheDocument()
    expect(screen.getAllByText("Default branch: main")).toHaveLength(3)
    expect(screen.getByText("Required gates: Ticket readiness, Security, Compliance, Review")).toBeInTheDocument()
    expect(screen.queryByText(/secret|token|credential|production/i)).not.toBeInTheDocument()

    cleanup()
    render(<RunnersView runners={snapshot.runners} />)
    expect(screen.getByRole("status", { name: "Busy" })).toBeInTheDocument()
    expect(screen.getByText("Running: Add campaign evidence ledger")).toBeInTheDocument()
    expect(screen.getByText(/Offline — last seen 10:00/)).toBeInTheDocument()
  })
})
