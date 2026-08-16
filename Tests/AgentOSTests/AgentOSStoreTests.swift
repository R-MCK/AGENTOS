import Foundation
import Testing
@testable import AgentOS

@Suite("AgentOS store")
@MainActor
struct AgentOSStoreTests {
    @Test("Creating a task produces a bounded draft")
    func createDraft() {
        let store = AgentOSStore(
            projects: [ProjectRecord(
                id: UUID(),
                name: "Example",
                repository: "example/repo",
                defaultBranch: "main",
                autonomySummary: "PR autonomy",
                requiredGates: ["Tests"]
            )]
        )

        let task = store.createDraft(
            title: "  Ship the slice  ",
            projectName: "Example",
            definitionOfDone: "Build passes\n\nReview passes"
        )

        #expect(task.title == "Ship the slice")
        #expect(task.runState == .draft)
        #expect(task.definitionOfDone == ["Build passes", "Review passes"])
        #expect(store.tasks.first?.id == task.id)
    }

    @Test("Unknown evidence always requires attention")
    func unknownEvidenceNeedsAttention() {
        let task = TaskRecord(
            title: "Check policy",
            projectName: "Example",
            summary: "",
            definitionOfDone: [],
            priority: .normal,
            runState: .validating,
            evidence: [EvidenceRecord(name: "Policy", source: "test", result: .unknown, summary: "Unavailable")]
        )

        #expect(task.needsAttention)
    }

    @Test("Only actionable inbox items are counted")
    func openInboxCount() {
        let taskID = UUID()
        let store = AgentOSStore(inboxItems: [
            InboxItem(taskID: taskID, taskTitle: "One", kind: .question, title: "Question", detail: "", isResolved: false),
            InboxItem(taskID: taskID, taskTitle: "One", kind: .approval, title: "Done", detail: "", isResolved: true)
        ])

        #expect(store.openInboxCount == 1)
    }

    @Test("Human gates are counted separately from active execution")
    func readyForHumanCount() {
        let store = AgentOSStore(tasks: [
            TaskRecord(title: "Running", projectName: "Example", summary: "", definitionOfDone: [], priority: .normal, runState: .running),
            TaskRecord(title: "Review", projectName: "Example", summary: "", definitionOfDone: [], priority: .normal, runState: .readyForHuman)
        ])

        #expect(store.activeTaskCount == 1)
        #expect(store.readyForHumanCount == 1)
    }
}
