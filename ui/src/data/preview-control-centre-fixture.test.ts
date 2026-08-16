import { describe, expect, it } from "vitest"

import {
  PREVIEW_FIXTURE_REVISION,
  createPreviewControlCentreFixture,
} from "./preview-control-centre-fixture"

describe("preview control-centre fixture", () => {
  it("is deterministic and uses only bounded safe payload fields", () => {
    const first = createPreviewControlCentreFixture()
    const second = createPreviewControlCentreFixture()

    expect(first).toEqual(second)
    expect(first.fixtureRevision).toBe(PREVIEW_FIXTURE_REVISION)
    expect(first.source).toBe("Local preview")
    expect(first.authority).toBe("read_only")
    expect(JSON.stringify(first)).not.toMatch(/secret|token|credential|worktree|raw log/i)
    expect(Object.keys(first).sort()).toEqual([
      "authority",
      "counters",
      "fixtureRevision",
      "inboxItems",
      "projects",
      "runners",
      "source",
      "tasks",
    ])
    expect(new Set(first.tasks.flatMap((task) => Object.keys(task)))).toEqual(
      new Set([
        "definitionOfDone",
        "evidence",
        "id",
        "needsAttention",
        "priority",
        "projectName",
        "pullRequestNumber",
        "runState",
        "summary",
        "title",
        "updatedAt",
      ]),
    )
    expect(new Set(first.tasks.flatMap((task) => task.evidence.flatMap((evidence) => Object.keys(evidence))))).toEqual(
      new Set(["id", "name", "result", "source", "summary"]),
    )
    expect(new Set(first.inboxItems.flatMap((item) => Object.keys(item)))).toEqual(
      new Set(["createdAt", "detail", "id", "isResolved", "kind", "taskID", "taskTitle", "title"]),
    )
    expect(new Set(first.runners.flatMap((runner) => Object.keys(runner)))).toEqual(
      new Set(["activeTaskTitle", "health", "id", "lastSeenAt", "location", "name", "profiles"]),
    )
    expect(new Set(first.projects.flatMap((project) => Object.keys(project)))).toEqual(
      new Set(["autonomySummary", "defaultBranch", "id", "name", "repository", "requiredGates"]),
    )
    expect(Object.keys(first.counters).sort()).toEqual([
      "activeTaskCount",
      "onlineRunnerCount",
      "openInboxCount",
      "readyForHumanCount",
    ])
  })

  it("marks unknown evidence as needing attention", () => {
    const snapshot = createPreviewControlCentreFixture()
    const task = snapshot.tasks.find((candidate) => candidate.title === "Harden upload admission")

    expect(task).toBeDefined()
    expect(task?.evidence.some((evidence) => evidence.result === "UNKNOWN")).toBe(true)
    expect(task?.needsAttention).toBe(true)
  })

  it("derives actionable inbox and task/runner counters", () => {
    const snapshot = createPreviewControlCentreFixture()

    expect(snapshot.counters).toEqual({
      openInboxCount: 3,
      activeTaskCount: 2,
      readyForHumanCount: 1,
      onlineRunnerCount: 2,
    })
    expect(snapshot.inboxItems).toHaveLength(4)
    expect(snapshot.inboxItems.filter((item) => !item.isResolved)).toHaveLength(3)
    expect(snapshot.inboxItems.find((item) => item.id === "preview-inbox-resolved-upload-review")?.isResolved).toBe(true)
  })
})
