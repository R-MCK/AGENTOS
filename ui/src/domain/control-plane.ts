import type { PreviewAuthority, PreviewSource } from "./preview-policy"
import type { RunState } from "./run-state"
export type { RunState } from "./run-state"

export const TASK_PRIORITIES = ["low", "normal", "high", "critical"] as const
export type TaskPriority = (typeof TASK_PRIORITIES)[number]
export const EVIDENCE_RESULTS = ["PASS", "FAIL", "UNKNOWN"] as const
export type EvidenceResult = (typeof EVIDENCE_RESULTS)[number]
export const INBOX_ITEM_KINDS = ["approval", "question", "blocker"] as const
export type InboxItemKind = (typeof INBOX_ITEM_KINDS)[number]
export const RUNNER_HEALTH_VALUES = ["online", "busy", "offline"] as const
export type RunnerHealth = (typeof RUNNER_HEALTH_VALUES)[number]

export interface EvidenceRecord { readonly id: string; readonly name: string; readonly source: string; readonly result: EvidenceResult; readonly summary: string }
export interface TaskRecord {
  readonly id: string; readonly title: string; readonly projectName: string; readonly summary: string
  readonly definitionOfDone: readonly string[]; readonly priority: TaskPriority; readonly runState: RunState
  readonly updatedAt: string; readonly pullRequestNumber?: number; readonly evidence: readonly EvidenceRecord[]
  readonly needsAttention: boolean
}
export interface InboxItem {
  readonly id: string; readonly taskID: string; readonly taskTitle: string; readonly kind: InboxItemKind
  readonly title: string; readonly detail: string; readonly createdAt: string; readonly isResolved: boolean
}
export interface RunnerRecord {
  readonly id: string; readonly name: string; readonly location: string; readonly health: RunnerHealth
  readonly activeTaskTitle?: string; readonly profiles: readonly string[]; readonly lastSeenAt: string
}
export interface ProjectRecord {
  readonly id: string; readonly name: string; readonly repository: string; readonly defaultBranch: string
  readonly autonomySummary: string; readonly requiredGates: readonly string[]
}
export interface ControlCentreCounters {
  readonly openInboxCount: number; readonly activeTaskCount: number; readonly readyForHumanCount: number; readonly onlineRunnerCount: number
}
export interface ControlCentreSnapshot {
  readonly tasks: readonly TaskRecord[]; readonly inboxItems: readonly InboxItem[]; readonly runners: readonly RunnerRecord[]
  readonly projects: readonly ProjectRecord[]; readonly counters: ControlCentreCounters; readonly source: PreviewSource
  readonly authority: PreviewAuthority; readonly fixtureRevision: string
}
export interface DraftTaskInput { readonly title: string; readonly projectName: string; readonly definitionOfDone: string }

export function taskPriorityLabel(priority: TaskPriority): string { return priority.charAt(0).toUpperCase() + priority.slice(1) }
export function evidenceResultLabel(result: EvidenceResult): string { return result }
export function inboxItemKindLabel(kind: InboxItemKind): string { return kind.charAt(0).toUpperCase() + kind.slice(1) }
export function runnerHealthLabel(health: RunnerHealth): string { return health.charAt(0).toUpperCase() + health.slice(1) }
export function evidenceNeedsAttention(evidence: EvidenceRecord): boolean { return evidence.result !== "PASS" }
export function taskNeedsAttention(task: Pick<TaskRecord, "runState" | "evidence">): boolean {
  return task.runState === "awaiting_input" || task.runState === "ready_for_human" || task.evidence.some(evidenceNeedsAttention)
}
export function deriveCounters(
  tasks: readonly Pick<TaskRecord, "runState">[], inboxItems: readonly Pick<InboxItem, "isResolved">[], runners: readonly Pick<RunnerRecord, "health">[],
): ControlCentreCounters {
  return {
    openInboxCount: inboxItems.filter((item) => !item.isResolved).length,
    activeTaskCount: tasks.filter((task) => !["draft", "ready_for_human", "failed", "cancelled", "closed"].includes(task.runState)).length,
    readyForHumanCount: tasks.filter((task) => task.runState === "ready_for_human").length,
    onlineRunnerCount: runners.filter((runner) => runner.health !== "offline").length,
  }
}
