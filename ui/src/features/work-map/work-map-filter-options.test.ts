import { createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { parseControlPlaneSnapshot } from "@/domain/control-plane-v1"
import { describe, expect, it } from "vitest"

import { DEFAULT_WORK_MAP_FILTER } from "./domain/projection"
import { availableWorkMapEntityOptions, availableWorkMapProjectOptions, workMapNodeFilterLabel } from "./work-map-filter-options"

const NOW = new Date("2026-08-17T12:00:00.000Z")

describe("Work Map filter options", () => {
  it("keeps project choices intersected with active filters while retaining a no-result selected project for recovery", () => {
    const raw = structuredClone(createWorkMapBudgetFixture()) as unknown as {
      projects: Array<Record<string, unknown>>
      workMap: { nodes: Array<Record<string, unknown>> }
    }
    const originalProject = raw.workMap.nodes.find(node => node.kind === "project")!
    const foreignProjectID = "f".repeat(64)
    raw.projects.push({ id: foreignProjectID, name: "Foreign project", repository: "foreign/repo", defaultBranch: null })
    raw.workMap.nodes.push({ ...originalProject, id: foreignProjectID, projectID: foreignProjectID, parentID: null, label: "Foreign project", title: "Foreign project", details: { ...(originalProject.details as Record<string, unknown>), projectID: foreignProjectID, name: "Foreign project", repository: "foreign/repo" } })
    const sourceRun = raw.workMap.nodes.find(node => node.kind === "task_run")!
    raw.workMap.nodes.push({ ...sourceRun, id: "e".repeat(64), projectID: foreignProjectID, parentID: foreignProjectID, label: "Foreign matching task", title: "Foreign matching task", details: { ...(sourceRun.details as Record<string, unknown>), runID: "e".repeat(64), stage: "running", outcome: "UNKNOWN" } })
    const snapshot = parseControlPlaneSnapshot(raw)
    const filter = { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all" as const, query: "Foreign matching" }

    expect(availableWorkMapProjectOptions(snapshot.workMap, filter, NOW).map(option => option.value)).toEqual([foreignProjectID])
    expect(availableWorkMapProjectOptions(snapshot.workMap, { ...filter, projectID: originalProject.projectID as string }, NOW).map(option => option.value).sort()).toEqual([foreignProjectID, originalProject.projectID].sort())
  })

  it("never uses a 64-character lowercase hexadecimal identifier in visible labels", () => {
    const opaque = "a".repeat(64)
    expect(workMapNodeFilterLabel({ id: opaque, kind: "runner", title: "Build runner", label: opaque, projectID: "project", parentID: null, status: "running", updatedAt: null, runID: null })).toBe("Build runner")
    expect(workMapNodeFilterLabel({ id: opaque, kind: "task_run", title: opaque, label: opaque, projectID: "project", parentID: null, status: "running", updatedAt: null, runID: null })).toBe("Task run")
  })

  it("uses the supplied projection clock for time-filtered entity options", () => {
    const snapshot = createWorkMapBudgetFixture()
    const task = snapshot.workMap.nodes.find(node => node.kind === "task_run")!
    task.updatedAt = "2026-08-17T00:00:00.000Z"
    const filter = { ...DEFAULT_WORK_MAP_FILTER, timeRange: "24h" as const }

    expect(availableWorkMapEntityOptions(snapshot.workMap, filter, "taskID", new Date("2026-08-17T12:00:00.000Z")).some(option => option.value === task.id)).toBe(true)
    expect(availableWorkMapEntityOptions(snapshot.workMap, filter, "taskID", new Date("2026-08-19T12:00:00.000Z")).some(option => option.value === task.id)).toBe(false)
  })
})
