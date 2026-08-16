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
    expect(Object.keys(first)).toEqual(
      expect.arrayContaining([
        "tasks",
        "inboxItems",
        "runners",
        "projects",
        "counters",
        "source",
        "authority",
        "fixtureRevision",
      ]),
    )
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
  })
})
