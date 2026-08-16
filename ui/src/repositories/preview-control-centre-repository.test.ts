import { describe, expect, it } from "vitest"

import { PreviewControlCentreRepository } from "./preview-control-centre-repository"

describe("PreviewControlCentreRepository", () => {
  it("normalizes a local draft and inserts it at the top", async () => {
    const repository = new PreviewControlCentreRepository()

    const draft = await repository.createLocalDraft({
      title: "  Draft a bounded workflow  ",
      projectName: "  Portfolio  ",
      definitionOfDone: "  First outcome  \n\n   \nSecond outcome\n",
    })
    const snapshot = await repository.loadSnapshot()

    expect(draft).toMatchObject({
      id: "preview-task-draft-1",
      title: "Draft a bounded workflow",
      projectName: "Portfolio",
      definitionOfDone: ["First outcome", "Second outcome"],
      priority: "normal",
      runState: "draft",
      summary: "Draft task — contract not yet frozen.",
      needsAttention: false,
    })
    expect(snapshot.tasks[0]).toEqual(draft)
    expect(snapshot.counters.activeTaskCount).toBe(2)
  })

  it("rejects a blank title or project without mutating the preview", async () => {
    const repository = new PreviewControlCentreRepository()
    const before = await repository.loadSnapshot()

    await expect(
      repository.createLocalDraft({ title: "  ", projectName: "Portfolio", definitionOfDone: "Outcome" }),
    ).rejects.toThrow("title")
    await expect(
      repository.createLocalDraft({ title: "Task", projectName: "  ", definitionOfDone: "Outcome" }),
    ).rejects.toThrow("project")

    await expect(repository.loadSnapshot()).resolves.toEqual(before)
  })

  it("returns stable fixture IDs across repository instances", async () => {
    const first = await new PreviewControlCentreRepository().loadSnapshot()
    const second = await new PreviewControlCentreRepository().loadSnapshot()

    expect(first.tasks.map((task) => task.id)).toEqual(second.tasks.map((task) => task.id))
    expect(first.runners.map((runner) => runner.id)).toEqual(second.runners.map((runner) => runner.id))
    expect(first.projects.map((project) => project.id)).toEqual(second.projects.map((project) => project.id))
  })
})
