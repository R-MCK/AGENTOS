import { render, screen, within } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import type { DraftTaskInput, TaskRecord } from "@/domain/control-plane"
import { PreviewControlCentreRepository } from "@/repositories/preview-control-centre-repository"
import { TasksView } from "./TasksView"

const snapshot = createPreviewControlCentreFixture()

function renderTasks(repository = new PreviewControlCentreRepository(snapshot), tasksSnapshot = snapshot) {
  return render(<TasksView snapshot={tasksSnapshot} repository={repository} />)
}

describe("Tasks preview surface", () => {
  it("selects a task and renders lifecycle, success criteria, and typed evidence", async () => {
    const user = userEvent.setup()
    renderTasks()

    expect(screen.getByRole("heading", { name: "Harden upload admission" })).toBeInTheDocument()
    expect(screen.getAllByRole("status", { name: "Ready for human" })).not.toHaveLength(0)
    expect(screen.getByText("Reject duplicate uploads atomically")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Evidence" })).toBeInTheDocument()
    expect(screen.getByText("Production readiness")).toBeInTheDocument()
    expect(screen.getByText("UNKNOWN")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Add campaign evidence ledger/i }))
    expect(screen.getByRole("heading", { name: "Add campaign evidence ledger" })).toBeInTheDocument()
    expect(screen.getAllByRole("status", { name: "Running" })).not.toHaveLength(0)
    expect(screen.getByText(/Codex is implementing/i)).toBeInTheDocument()
  })

  it("explains PR handoff and human-only merge, deploy, provider, and production gates", () => {
    renderTasks()

    expect(screen.getByText("PR #492 handoff")).toBeInTheDocument()
    expect(screen.getByText(/Merge, deploy, provider changes, and production activation require explicit human authority/i)).toBeInTheDocument()
    expect(screen.getByText(/This preview cannot approve, merge, deploy, or activate production/i)).toBeInTheDocument()
  })

  it("reconciles failed and awaiting-input states without presenting mutation actions", async () => {
    const failed: TaskRecord = { ...snapshot.tasks[0], id: "failed-task", title: "Failed task", runState: "failed", summary: "The run stopped after a failed check." }
    const waiting: TaskRecord = { ...snapshot.tasks[2], id: "waiting-task", title: "Waiting task" }
    const failedSnapshot = { ...snapshot, tasks: [failed, waiting] }
    renderTasks(new PreviewControlCentreRepository(failedSnapshot), failedSnapshot)

    expect(screen.getAllByRole("status", { name: "Failed" })).not.toHaveLength(0)
    expect(screen.getByText(/reconcile the failed evidence and choose the next step/i)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /retry|cancel|approve|merge|deploy/i })).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole("button", { name: /Waiting task/i }))
    expect(screen.getAllByRole("status", { name: "Awaiting input" })).not.toHaveLength(0)
    expect(screen.getByText(/Provide canonical context before this run can continue/i)).toBeInTheDocument()
  })

  it("validates the local draft dialog, focuses the title, closes on Escape, and inserts normalized draft at top", async () => {
    const user = userEvent.setup()
    const repository = new PreviewControlCentreRepository(snapshot)
    renderTasks(repository)

    await user.click(screen.getByRole("button", { name: /new local draft/i }))
    const title = screen.getByRole("textbox", { name: /outcome or task title/i })
    expect(title).toHaveFocus()
    expect(screen.getByText(/non-canonical local preview/i)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /create local draft/i }))
    expect(screen.getByText("Outcome or task title is required")).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: /outcome or task title/i })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: /outcome or task title/i })).toHaveAttribute("required")
    expect(screen.getByRole("textbox", { name: /outcome or task title/i })).toHaveAttribute("aria-describedby", "draft-title-error")

    await user.type(title, "  Draft a safer upload path  ")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /new local draft/i }))
    await user.type(screen.getByRole("textbox", { name: /outcome or task title/i }), "  Draft a safer upload path  ")
    await user.click(screen.getByRole("button", { name: /create local draft/i }))
    expect(screen.getByText("Project is required")).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: /project/i })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: /project/i })).toHaveAttribute("aria-describedby", "draft-project-error")
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /new local draft/i }))
    await user.type(screen.getByRole("textbox", { name: /outcome or task title/i }), "  Draft a safer upload path  ")
    await user.type(screen.getByRole("textbox", { name: /project/i }), "  FileCopia DMS  ")
    await user.type(screen.getByRole("textbox", { name: /definition of done/i }), "  First line  \n\n second line \n  ")
    await user.click(screen.getByRole("button", { name: /create local draft/i }))

    expect(await screen.findByRole("heading", { name: "Draft a safer upload path" })).toBeInTheDocument()
    expect(screen.getAllByText("FileCopia DMS").length).toBeGreaterThan(0)
    expect(screen.getByText("First line")).toBeInTheDocument()
    expect(screen.getByText("second line")).toBeInTheDocument()
    expect(screen.getByText(/Draft task — contract not yet frozen/i)).toBeInTheDocument()
    const taskList = within(screen.getByRole("region", { name: "Task list" }))
    expect(taskList.getAllByRole("listitem")[0]).toHaveTextContent("1. Draft a safer upload path")
    expect(screen.getByRole("region", { name: /Draft a safer upload path/i })).toBeInTheDocument()
  })

  it("uses the repository only and never calls network or Tauri transport for local drafts", async () => {
    const user = userEvent.setup()
    const createLocalDraft = vi.fn(async (input: DraftTaskInput) => new PreviewControlCentreRepository(snapshot).createLocalDraft(input))
    const repository = { loadSnapshot: async () => snapshot, createLocalDraft }
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const invokeSpy = vi.fn()
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: { invoke: invokeSpy } })
    render(<TasksView snapshot={snapshot} repository={repository} />)

    await user.click(screen.getByRole("button", { name: /new local draft/i }))
    await user.type(screen.getByRole("textbox", { name: /outcome or task title/i }), "Local only")
    await user.type(screen.getByRole("textbox", { name: /project/i }), "Preview")
    await user.click(screen.getByRole("button", { name: /create local draft/i }))

    expect(createLocalDraft).toHaveBeenCalledTimes(1)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invokeSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__")
  })
})
