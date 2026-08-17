import { describe, expect, it } from "vitest"

import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import {
  MAX_DEFINITION_LINE_LENGTH,
  MAX_DEFINITION_LINES,
  MAX_DRAFT_PROJECT_LENGTH,
  MAX_DRAFT_TITLE_LENGTH,
  PreviewControlCentreRepository,
} from "./preview-control-centre-repository"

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

  it("bounds draft title, project, and definition payload fields", async () => {
    const repository = new PreviewControlCentreRepository()
    const draft = await repository.createLocalDraft({
      title: "T".repeat(MAX_DRAFT_TITLE_LENGTH + 20),
      projectName: "P".repeat(MAX_DRAFT_PROJECT_LENGTH + 20),
      definitionOfDone: Array.from(
        { length: MAX_DEFINITION_LINES + 4 },
        () => "D".repeat(MAX_DEFINITION_LINE_LENGTH + 20),
      ).join("\n"),
    })

    expect(draft.title).toHaveLength(MAX_DRAFT_TITLE_LENGTH)
    expect(draft.projectName).toHaveLength(MAX_DRAFT_PROJECT_LENGTH)
    expect(draft.definitionOfDone).toHaveLength(MAX_DEFINITION_LINES)
    expect(draft.definitionOfDone.every((line) => line.length === MAX_DEFINITION_LINE_LENGTH)).toBe(true)
  })

  it("returns stable fixture IDs across repository instances", async () => {
    const first = await new PreviewControlCentreRepository().loadSnapshot()
    const second = await new PreviewControlCentreRepository().loadSnapshot()

    expect(first.tasks.map((task) => task.id)).toEqual(second.tasks.map((task) => task.id))
    expect(first.runners.map((runner) => runner.id)).toEqual(second.runners.map((runner) => runner.id))
    expect(first.projects.map((project) => project.id)).toEqual(second.projects.map((project) => project.id))
  })

  it("reconstructs only the explicit safe snapshot fields", async () => {
    const fixture = createPreviewControlCentreFixture() as any
    fixture.token = "secret-token"
    fixture.tasks[0].path = "/private/worktree"
    fixture.tasks[0].evidence[0].log = "raw log"
    fixture.inboxItems[0].credential = "secret"
    fixture.runners[0].metadata = { token: "secret" }
    fixture.projects[0].databaseURL = "postgres://secret"

    const loaded = await new PreviewControlCentreRepository(fixture).loadSnapshot() as any

    expect(loaded).not.toHaveProperty("token")
    expect(loaded.tasks[0]).not.toHaveProperty("path")
    expect(loaded.tasks[0].evidence[0]).not.toHaveProperty("log")
    expect(loaded.inboxItems[0]).not.toHaveProperty("credential")
    expect(loaded.runners[0]).not.toHaveProperty("metadata")
    expect(loaded.projects[0]).not.toHaveProperty("databaseURL")
    expect(loaded.tasks[0].id).toBe(fixture.tasks[0].id)
    expect(loaded.counters.openInboxCount).toBe(3)
  })
})
