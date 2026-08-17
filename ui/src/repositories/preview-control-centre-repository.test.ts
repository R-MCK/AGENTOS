import { describe, expect, it } from "vitest"

import { createPreviewControlCentreFixture } from "@/data/preview-control-centre-fixture"
import {
  MAX_DEFINITION_LINE_LENGTH,
  MAX_DEFINITION_LINES,
  MAX_DRAFT_PROJECT_LENGTH,
  MAX_DRAFT_TITLE_LENGTH,
  PreviewControlCentreRepository,
} from "./preview-control-centre-repository"

describe("PreviewControlCentreRepository compatibility adapter", () => {
  it("keeps the legacy local draft behavior until Task 13 replaces the preview", async () => {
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
    })
    expect(snapshot.tasks[0]).toEqual(draft)
  })

  it("continues to reject invalid and oversized legacy draft input", async () => {
    const repository = new PreviewControlCentreRepository()

    await expect(repository.createLocalDraft({ title: "  ", projectName: "Portfolio", definitionOfDone: "Outcome" })).rejects.toThrow("title")
    const draft = await repository.createLocalDraft({
      title: "T".repeat(MAX_DRAFT_TITLE_LENGTH + 20),
      projectName: "P".repeat(MAX_DRAFT_PROJECT_LENGTH + 20),
      definitionOfDone: Array.from({ length: MAX_DEFINITION_LINES + 4 }, () => "D".repeat(MAX_DEFINITION_LINE_LENGTH + 20)).join("\n"),
    })

    expect(draft.title).toHaveLength(MAX_DRAFT_TITLE_LENGTH)
    expect(draft.projectName).toHaveLength(MAX_DRAFT_PROJECT_LENGTH)
    expect(draft.definitionOfDone).toHaveLength(MAX_DEFINITION_LINES)
  })

  it("continues to expose only safe legacy fixture fields", async () => {
    const fixture = createPreviewControlCentreFixture() as any
    fixture.token = "secret-token"
    fixture.tasks[0].path = "/private/worktree"

    const loaded = await new PreviewControlCentreRepository(fixture).loadSnapshot() as any

    expect(loaded).not.toHaveProperty("token")
    expect(loaded.tasks[0]).not.toHaveProperty("path")
  })
})
