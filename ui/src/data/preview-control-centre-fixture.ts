import {
  deriveCounters,
  taskNeedsAttention,
  type ControlCentreSnapshot,
  type EvidenceRecord,
  type InboxItem,
  type ProjectRecord,
  type RunnerRecord,
  type TaskRecord,
} from "@/domain/control-plane"
import { PREVIEW_AUTHORITY, PREVIEW_SOURCE } from "@/domain/preview-policy"

export const PREVIEW_FIXTURE_REVISION = "2026-08-16.preview.v1"
export const PREVIEW_FIXTURE_NOW = "2026-08-16T12:00:00.000Z"

function evidence(
  id: string,
  name: string,
  source: string,
  result: EvidenceRecord["result"],
  summary: string,
): EvidenceRecord {
  return { id, name, source, result, summary }
}

function task(record: Omit<TaskRecord, "needsAttention">): TaskRecord {
  return { ...record, needsAttention: taskNeedsAttention(record) }
}

export function createPreviewControlCentreFixture(): ControlCentreSnapshot {
  const readyTask = task({
    id: "preview-task-ready-upload-admission",
    title: "Harden upload admission",
    projectName: "FileCopia DMS",
    summary: "The implementation and required checks are complete. Merge remains a human-only transition.",
    definitionOfDone: [
      "Reject duplicate uploads atomically",
      "Preserve current mobile API compatibility",
      "Open a reviewed pull request with evidence",
    ],
    priority: "high",
    runState: "ready_for_human",
    updatedAt: "2026-08-16T11:51:00.000Z",
    pullRequestNumber: 492,
    evidence: [
      evidence("preview-evidence-upload-tests", "Test suite", "project-template@3f8b", "PASS", "624 examples passed."),
      evidence("preview-evidence-upload-review", "Code review", "code-reviewer@91c2", "PASS", "No blocking findings remain."),
      evidence(
        "preview-evidence-upload-production",
        "Production readiness",
        "policy@82aa",
        "UNKNOWN",
        "Deployment is outside this run's authority.",
      ),
    ],
  })

  const runningTask = task({
    id: "preview-task-campaign-evidence-ledger",
    title: "Add campaign evidence ledger",
    projectName: "Campaign Copilot",
    summary: "Codex is implementing the bounded task inside an isolated runner container.",
    definitionOfDone: [
      "Persist typed evidence envelopes",
      "Expose task history in the API",
      "Pass backend contract tests",
    ],
    priority: "normal",
    runState: "running",
    updatedAt: "2026-08-16T11:57:54.000Z",
    evidence: [],
  })

  const awaitingTask = task({
    id: "preview-task-portfolio-case-studies",
    title: "Refresh portfolio case studies",
    projectName: "Portfolio",
    summary: "The run is paused because the source-of-truth content has not been selected.",
    definitionOfDone: ["Replace two outdated case studies", "Validate responsive layouts"],
    priority: "normal",
    runState: "awaiting_input",
    updatedAt: "2026-08-16T11:28:00.000Z",
    evidence: [
      evidence(
        "preview-evidence-portfolio-source",
        "Content source",
        "admission-policy@1",
        "UNKNOWN",
        "A canonical content source is required.",
      ),
    ],
  })

  const tasks = [readyTask, runningTask, awaitingTask]
  const inboxItems: InboxItem[] = [
    {
      id: "preview-inbox-review-upload-pr",
      taskID: readyTask.id,
      taskTitle: readyTask.title,
      kind: "approval",
      title: "Review pull request handoff",
      detail: "PR #492 is ready. Approving records the merge decision; AgentOS V1 will not merge it.",
      createdAt: "2026-08-16T11:52:00.000Z",
      isResolved: false,
    },
    {
      id: "preview-inbox-choose-content-source",
      taskID: awaitingTask.id,
      taskTitle: awaitingTask.title,
      kind: "question",
      title: "Choose the content source",
      detail: "Should this run use the published portfolio or the current CV as its canonical source?",
      createdAt: "2026-08-16T11:28:40.000Z",
      isResolved: false,
    },
    {
      id: "preview-inbox-runner-time-ceiling",
      taskID: runningTask.id,
      taskTitle: runningTask.title,
      kind: "blocker",
      title: "Runner nearing time ceiling",
      detail: "The task has 18 minutes left in its frozen run contract.",
      createdAt: "2026-08-16T11:59:00.000Z",
      isResolved: false,
    },
    {
      id: "preview-inbox-resolved-upload-review",
      taskID: readyTask.id,
      taskTitle: readyTask.title,
      kind: "approval",
      title: "Confirm test-suite evidence",
      detail: "This preview acknowledgement has already been resolved.",
      createdAt: "2026-08-16T11:40:00.000Z",
      isResolved: true,
    },
  ]
  const runners: RunnerRecord[] = [
    {
      id: "preview-runner-mini-pc-01",
      name: "mini-pc-01",
      location: "Home lab",
      health: "busy",
      activeTaskTitle: runningTask.title,
      profiles: ["docker-web", "docker-backend"],
      lastSeenAt: "2026-08-16T11:59:52.000Z",
    },
    {
      id: "preview-runner-mac-studio",
      name: "mac-studio",
      location: "Local",
      health: "online",
      profiles: ["docker-web"],
      lastSeenAt: "2026-08-16T11:59:39.000Z",
    },
    {
      id: "preview-runner-backup-node",
      name: "backup-node",
      location: "Remote",
      health: "offline",
      profiles: ["docker-backend"],
      lastSeenAt: "2026-08-16T10:00:00.000Z",
    },
  ]
  const projects: ProjectRecord[] = [
    {
      id: "preview-project-filecopia-dms",
      name: "FileCopia DMS",
      repository: "filecopia-com/dms",
      defaultBranch: "main",
      autonomySummary: "Approval-bound elevated workflow",
      requiredGates: ["Ticket readiness", "Security", "Compliance", "Review"],
    },
    {
      id: "preview-project-campaign-copilot",
      name: "Campaign Copilot",
      repository: "ryanmckay/campaign-copilot",
      defaultBranch: "main",
      autonomySummary: "PR autonomy",
      requiredGates: ["Tests", "Review"],
    },
    {
      id: "preview-project-portfolio",
      name: "Portfolio",
      repository: "ryanmckay/portfolio",
      defaultBranch: "main",
      autonomySummary: "PR autonomy",
      requiredGates: ["Build", "Visual review"],
    },
  ]

  return {
    tasks,
    inboxItems,
    runners,
    projects,
    counters: deriveCounters(tasks, inboxItems, runners),
    source: PREVIEW_SOURCE,
    authority: PREVIEW_AUTHORITY,
    fixtureRevision: PREVIEW_FIXTURE_REVISION,
  }
}

export const previewControlCentreFixture = createPreviewControlCentreFixture
