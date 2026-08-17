import {
  deriveCounters,
  taskNeedsAttention,
  type ControlCentreSnapshot,
  type DraftTaskInput,
  type TaskRecord,
} from "@/domain/control-plane"
import { DRAFT_TASK_SUMMARY, PREVIEW_AUTHORITY, PREVIEW_SOURCE } from "@/domain/preview-policy"
import { createPreviewControlCentreFixture, PREVIEW_FIXTURE_REVISION, PREVIEW_FIXTURE_NOW } from "@/data/preview-control-centre-fixture"
import type { ControlCentreRepository } from "./control-centre-repository"

/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const MAX_DRAFT_TITLE_LENGTH = 160
/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const MAX_DRAFT_PROJECT_LENGTH = 120
/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const MAX_DEFINITION_LINE_LENGTH = 240
/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const MAX_DEFINITION_LINES = 30

function bounded(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength)
}

function normalizeDefinitionOfDone(value: string): string[] {
  return value
    .split("\n")
    .map((line) => bounded(line, MAX_DEFINITION_LINE_LENGTH))
    .filter((line) => line.length > 0)
    .slice(0, MAX_DEFINITION_LINES)
}

function cloneEvidence(evidence: TaskRecord["evidence"][number]): TaskRecord["evidence"][number] {
  return {
    id: evidence.id,
    name: evidence.name,
    source: evidence.source,
    result: evidence.result,
    summary: evidence.summary,
  }
}

function cloneTask(task: TaskRecord): TaskRecord {
  const base = {
    id: task.id,
    title: task.title,
    projectName: task.projectName,
    summary: task.summary,
    definitionOfDone: task.definitionOfDone.map((line) => line),
    priority: task.priority,
    runState: task.runState,
    updatedAt: task.updatedAt,
    evidence: task.evidence.map(cloneEvidence),
    needsAttention: task.needsAttention,
  }
  return task.pullRequestNumber === undefined
    ? base
    : {
        id: task.id,
        title: task.title,
        projectName: task.projectName,
        summary: task.summary,
        definitionOfDone: task.definitionOfDone.map((line) => line),
        priority: task.priority,
        runState: task.runState,
        updatedAt: task.updatedAt,
        pullRequestNumber: task.pullRequestNumber,
        evidence: task.evidence.map(cloneEvidence),
        needsAttention: task.needsAttention,
      }
}

function cloneSnapshot(snapshot: ControlCentreSnapshot): ControlCentreSnapshot {
  const tasks = snapshot.tasks.map(cloneTask)
  const inboxItems = snapshot.inboxItems.map((item) => ({
    id: item.id,
    taskID: item.taskID,
    taskTitle: item.taskTitle,
    kind: item.kind,
    title: item.title,
    detail: item.detail,
    createdAt: item.createdAt,
    isResolved: item.isResolved,
  }))
  const runners = snapshot.runners.map((runner) => runner.activeTaskTitle === undefined ? {
    id: runner.id,
    name: runner.name,
    location: runner.location,
    health: runner.health,
    profiles: runner.profiles.map((profile) => profile),
    lastSeenAt: runner.lastSeenAt,
  } : {
    id: runner.id,
    name: runner.name,
    location: runner.location,
    health: runner.health,
    activeTaskTitle: runner.activeTaskTitle,
    profiles: runner.profiles.map((profile) => profile),
    lastSeenAt: runner.lastSeenAt,
  })
  const projects = snapshot.projects.map((project) => ({
    id: project.id,
    name: project.name,
    repository: project.repository,
    defaultBranch: project.defaultBranch,
    autonomySummary: project.autonomySummary,
    requiredGates: project.requiredGates.map((gate) => gate),
  }))
  return {
    tasks,
    inboxItems,
    runners,
    projects,
    counters: deriveCounters(tasks, inboxItems, runners),
    source: snapshot.source,
    authority: snapshot.authority,
    fixtureRevision: snapshot.fixtureRevision,
  }
}

/**
 * @deprecated Task 13 replaces the old React preview with ControlPlaneSession.
 * This isolated adapter exists only to keep the unintegrated preview compiling.
 */
export class PreviewControlCentreRepository implements ControlCentreRepository {
  private snapshot: ControlCentreSnapshot
  private draftSequence: number

  constructor(snapshot: ControlCentreSnapshot = createPreviewControlCentreFixture()) {
    this.snapshot = cloneSnapshot(snapshot)
    this.draftSequence = 0
  }

  async loadSnapshot(): Promise<ControlCentreSnapshot> {
    return cloneSnapshot(this.snapshot)
  }

  async createLocalDraft(input: DraftTaskInput): Promise<TaskRecord> {
    const title = bounded(input.title, MAX_DRAFT_TITLE_LENGTH)
    const projectName = bounded(input.projectName, MAX_DRAFT_PROJECT_LENGTH)

    if (!title) throw new Error("Draft title is required")
    if (!projectName) throw new Error("Draft project is required")

    this.draftSequence += 1
    const draft: TaskRecord = {
      id: `preview-task-draft-${this.draftSequence}`,
      title,
      projectName,
      summary: DRAFT_TASK_SUMMARY,
      definitionOfDone: normalizeDefinitionOfDone(input.definitionOfDone),
      priority: "normal",
      runState: "draft",
      updatedAt: PREVIEW_FIXTURE_NOW,
      evidence: [],
      needsAttention: taskNeedsAttention({ runState: "draft", evidence: [] }),
    }

    const tasks = [draft, ...this.snapshot.tasks]
    this.snapshot = cloneSnapshot({
      tasks,
      inboxItems: this.snapshot.inboxItems,
      runners: this.snapshot.runners,
      projects: this.snapshot.projects,
      counters: deriveCounters(tasks, this.snapshot.inboxItems, this.snapshot.runners),
      source: PREVIEW_SOURCE,
      authority: PREVIEW_AUTHORITY,
      fixtureRevision: PREVIEW_FIXTURE_REVISION,
    })

    return cloneTask(draft)
  }
}

/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const InMemoryControlCentreRepository = PreviewControlCentreRepository
/** @deprecated Task 13 deletes this compatibility-only preview adapter. */
export const InMemoryPreviewControlCentreRepository = PreviewControlCentreRepository
