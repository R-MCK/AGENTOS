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

export const MAX_DRAFT_TITLE_LENGTH = 160
export const MAX_DRAFT_PROJECT_LENGTH = 120
export const MAX_DEFINITION_LINE_LENGTH = 240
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

function cloneSnapshot(snapshot: ControlCentreSnapshot): ControlCentreSnapshot {
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => ({
      ...task,
      definitionOfDone: [...task.definitionOfDone],
      evidence: task.evidence.map((evidence) => ({ ...evidence })),
    })),
    inboxItems: snapshot.inboxItems.map((item) => ({ ...item })),
    runners: snapshot.runners.map((runner) => ({ ...runner, profiles: [...runner.profiles] })),
    projects: snapshot.projects.map((project) => ({ ...project, requiredGates: [...project.requiredGates] })),
    counters: { ...snapshot.counters },
  }
}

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

    if (!title) {
      throw new Error("Draft title is required")
    }
    if (!projectName) {
      throw new Error("Draft project is required")
    }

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
    this.snapshot = {
      ...this.snapshot,
      tasks,
      source: PREVIEW_SOURCE,
      authority: PREVIEW_AUTHORITY,
      fixtureRevision: PREVIEW_FIXTURE_REVISION,
      counters: deriveCounters(tasks, this.snapshot.inboxItems, this.snapshot.runners),
    }

    return { ...draft, definitionOfDone: [...draft.definitionOfDone], evidence: [] }
  }
}

export const InMemoryControlCentreRepository = PreviewControlCentreRepository
export const InMemoryPreviewControlCentreRepository = PreviewControlCentreRepository
