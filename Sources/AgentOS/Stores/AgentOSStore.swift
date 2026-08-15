import Foundation
import Observation

@Observable
@MainActor
final class AgentOSStore {
    var tasks: [TaskRecord]
    var inboxItems: [InboxItem]
    var runners: [RunnerRecord]
    var projects: [ProjectRecord]

    init(
        tasks: [TaskRecord] = [],
        inboxItems: [InboxItem] = [],
        runners: [RunnerRecord] = [],
        projects: [ProjectRecord] = []
    ) {
        self.tasks = tasks
        self.inboxItems = inboxItems
        self.runners = runners
        self.projects = projects
    }

    var openInboxCount: Int {
        inboxItems.count { !$0.isResolved }
    }

    var activeTaskCount: Int {
        tasks.count { task in
            ![RunState.draft, .readyForHuman, .failed, .cancelled, .closed].contains(task.runState)
        }
    }

    var readyForHumanCount: Int {
        tasks.count { $0.runState == .readyForHuman }
    }

    var onlineRunnerCount: Int {
        runners.count { $0.health != .offline }
    }

    @discardableResult
    func createDraft(title: String, projectName: String, definitionOfDone: String) -> TaskRecord {
        let checklist = definitionOfDone
            .split(separator: "\n")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let task = TaskRecord(
            title: title.trimmingCharacters(in: .whitespacesAndNewlines),
            projectName: projectName,
            summary: "Draft task — contract not yet frozen.",
            definitionOfDone: checklist,
            priority: .normal,
            runState: .draft
        )
        tasks.insert(task, at: 0)
        return task
    }
}

extension AgentOSStore {
    static var preview: AgentOSStore {
        let now = Date.now
        let readyTask = TaskRecord(
            title: "Harden upload admission",
            projectName: "FileCopia DMS",
            summary: "The implementation and required checks are complete. Merge remains a human-only transition.",
            definitionOfDone: [
                "Reject duplicate uploads atomically",
                "Preserve current mobile API compatibility",
                "Open a reviewed pull request with evidence"
            ],
            priority: .high,
            runState: .readyForHuman,
            updatedAt: now.addingTimeInterval(-540),
            pullRequestNumber: 492,
            evidence: [
                EvidenceRecord(name: "Test suite", source: "project-template@3f8b", result: .pass, summary: "624 examples passed."),
                EvidenceRecord(name: "Code review", source: "code-reviewer@91c2", result: .pass, summary: "No blocking findings remain."),
                EvidenceRecord(name: "Production readiness", source: "policy@82aa", result: .unknown, summary: "Deployment is outside this run's authority.")
            ]
        )

        let runningTask = TaskRecord(
            title: "Add campaign evidence ledger",
            projectName: "Campaign Copilot",
            summary: "Codex is implementing the bounded task inside an isolated runner container.",
            definitionOfDone: [
                "Persist typed evidence envelopes",
                "Expose task history in the API",
                "Pass backend contract tests"
            ],
            priority: .normal,
            runState: .running,
            updatedAt: now.addingTimeInterval(-126),
            evidence: []
        )

        let awaitingTask = TaskRecord(
            title: "Refresh portfolio case studies",
            projectName: "Portfolio",
            summary: "The run is paused because the source-of-truth content has not been selected.",
            definitionOfDone: ["Replace two outdated case studies", "Validate responsive layouts"],
            priority: .normal,
            runState: .awaitingInput,
            updatedAt: now.addingTimeInterval(-1_920),
            evidence: [
                EvidenceRecord(name: "Content source", source: "admission-policy@1", result: .unknown, summary: "A canonical content source is required.")
            ]
        )

        let tasks = [readyTask, runningTask, awaitingTask]
        return AgentOSStore(
            tasks: tasks,
            inboxItems: [
                InboxItem(taskID: readyTask.id, taskTitle: readyTask.title, kind: .approval, title: "Review pull request handoff", detail: "PR #492 is ready. Approving records the merge decision; AgentOS V1 will not merge it.", createdAt: now.addingTimeInterval(-480)),
                InboxItem(taskID: awaitingTask.id, taskTitle: awaitingTask.title, kind: .question, title: "Choose the content source", detail: "Should this run use the published portfolio or the current CV as its canonical source?", createdAt: now.addingTimeInterval(-1_880)),
                InboxItem(taskID: runningTask.id, taskTitle: runningTask.title, kind: .blocker, title: "Runner nearing time ceiling", detail: "The task has 18 minutes left in its frozen run contract.", createdAt: now.addingTimeInterval(-60))
            ],
            runners: [
                RunnerRecord(id: UUID(), name: "mini-pc-01", location: "Home lab", health: .busy, activeTaskTitle: runningTask.title, profiles: ["docker-web", "docker-backend"], lastSeenAt: now.addingTimeInterval(-8)),
                RunnerRecord(id: UUID(), name: "mac-studio", location: "Local", health: .online, activeTaskTitle: nil, profiles: ["docker-web"], lastSeenAt: now.addingTimeInterval(-21)),
                RunnerRecord(id: UUID(), name: "backup-node", location: "Remote", health: .offline, activeTaskTitle: nil, profiles: ["docker-backend"], lastSeenAt: now.addingTimeInterval(-7_200))
            ],
            projects: [
                ProjectRecord(id: UUID(), name: "FileCopia DMS", repository: "filecopia-com/dms", defaultBranch: "main", autonomySummary: "Approval-bound elevated workflow", requiredGates: ["Ticket readiness", "Security", "Compliance", "Review"]),
                ProjectRecord(id: UUID(), name: "Campaign Copilot", repository: "ryanmckay/campaign-copilot", defaultBranch: "main", autonomySummary: "PR autonomy", requiredGates: ["Tests", "Review"]),
                ProjectRecord(id: UUID(), name: "Portfolio", repository: "ryanmckay/portfolio", defaultBranch: "main", autonomySummary: "PR autonomy", requiredGates: ["Build", "Visual review"])
            ]
        )
    }
}
