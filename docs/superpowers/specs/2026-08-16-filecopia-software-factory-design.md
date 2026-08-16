# AgentOS FileCopia Software Factory Design

**Date:** 2026-08-16

**Status:** Approved design

**Scope:** Autonomous Linear intake through a verified, review-ready pull request for FileCopia

## Summary

AgentOS will evolve from a control centre that observes manually created work into a guarded software factory. It will discover eligible FileCopia tickets in Linear, claim them without duplication, review them against current repository and project policy, run up to three non-conflicting implementations in isolation, remediate bounded failures, and leave verified pull requests ready for human review.

The first factory slice is deliberately narrow. It handles one configured FileCopia Linear scope and one repository policy. A ticket is eligible only while it has the exact `triaged` label and no assignee. AgentOS uses Ryan's existing Linear identity to assign claimed tickets and to perform API mutations, but every automated comment is visibly labelled `AgentOS automation`. AgentOS remains the canonical source for machine attribution, run state, evidence, and mutation history.

Merge, deployment, provider or IAM mutation, production access, and Linear `Done` remain human-only. Slack is deferred; the AgentOS Inbox and read-only Work Map are the initial attention surfaces.

## Relationship to existing AgentOS designs

This design extends, rather than replaces, the Personal AgentOS V1 and Work Map designs.

- AgentOS and Postgres continue to own canonical task, run, approval, evidence, and artifact state.
- Temporal continues to own durable execution, waits, retries, and recovery.
- The runner gateway continues to enforce policy and issue scoped capabilities.
- A fresh throwaway container continues to run one task in one isolated worktree.
- The Work Map remains a read-only projection. Graph interactions never claim, start, cancel, retry, approve, or publish work.

The referenced [`owainlewis/factory`](https://github.com/owainlewis/factory/tree/8c71e44c2113fdf8ab5886a0b4c777926eab9c00) informs the execution mechanics, especially transactional claims, leases, attempts, bounded concurrency, and fail-closed retention. AgentOS does not adopt or fork it as a runtime dependency because its current implementation does not provide Linear-driven intake or a deterministic PR handoff and permits agents to inherit the worker host's available authority. The detailed comparison is in [`docs/research/2026-08-16-owainlewis-factory-reference.md`](../../research/2026-08-16-owainlewis-factory-reference.md).

## Goals

- Turn suitable FileCopia Linear tickets into review-ready pull requests without routine human intervention.
- Make eligibility, claims, attempts, blockers, evidence, and external mutations durable and auditable.
- Permit up to three safe parallel implementations without allowing dependency or semantic overlap to be hidden by worktree isolation.
- Recover from process, runner, control-plane, and ambiguous external-API failures without duplicating work.
- Preserve the existing FileCopia gates and the separation between PR readiness, merge, deployment, provider changes, production access, and completion.
- Let Ryan return after several hours to a concise queue of verified PRs and exceptions requiring attention.

## Non-goals

- Multiple projects, cross-project scheduling, or general-purpose portfolio prioritisation.
- Autonomous merge, deployment, provider or IAM mutation, production access, or Linear `Done`.
- Slack notifications or interactive Slack actions.
- Replacing Linear as the product backlog or GitHub as the code-review system.
- Treating a Linear assignee, agent exit, pushed branch, or green check in isolation as proof of success.
- Host-native, Xcode, physical-device, or other runner types already deferred from Personal AgentOS V1.

## Core decisions

| Concern | Decision |
|---|---|
| Factory scope | FileCopia only |
| Eligibility | Exact `triaged` label and no assignee |
| Claim identity | Ryan's existing Linear identity |
| Automation attribution | Every automated comment begins with `AgentOS automation` and links to the canonical run |
| Architecture | AgentOS-native durable admission controller feeding the existing Temporal workflow |
| Capacity | Maximum three active implementations |
| Isolation | One isolated worktree and throwaway container per run attempt |
| Conflict policy | Dependency, ownership, and predicted changed-file overlap can hold work even when capacity exists |
| Blocker policy | Keep the source claim, release execution capacity, post one keyed blocker update, and wake on relevant change |
| Remediation | At most three code or review remediation attempts; infrastructure retries are separate and idempotent |
| PR handoff | Verified PR URL, exact head SHA, required evidence, and current CI and review state |
| Human boundary | Merge and `Done`, plus every later operational mutation |
| Slack | Deferred |

## Architecture

```mermaid
flowchart LR
    L["Linear watcher<br/>FileCopia tickets"] --> E{"Eligible?<br/>triaged + unassigned"}
    E -- No --> L
    E -- Yes --> C["Durable claim fence<br/>AgentOS database"]
    C --> A["Assign Ryan<br/>Set In Progress<br/>Verify live state"]
    A --> R["Admission review<br/>Ticket, dependencies, policy,<br/>origin/main, overlap"]
    R -- "Blocked or unknown" --> N["Needs attention<br/>Release slot<br/>Wait for relevant change"]
    R -- Pass --> S["Scheduler<br/>Maximum 3 implementations"]
    S --> T["Temporal delivery workflow"]
    T --> X["Isolated worktree<br/>Throwaway container<br/>Leased attempts"]
    X --> V["Tests, audits, review<br/>Bounded remediation"]
    V --> P["Publish and reconcile PR"]
    P --> H["Linear: In Review<br/>Human merge and Done"]
    C & N & T & V & P --> W["Read-only Work Map and Inbox"]
```

### Linear watcher

The watcher reads only the configured FileCopia scope. Polling is acceptable for the first slice; a later webhook must feed the same canonical admission operation rather than create a second path. A failed or truncated poll never implies that a ticket lost eligibility.

When more eligible tickets exist than admission capacity, selection is deterministic: higher Linear priority first, then the oldest observed eligibility start, then the Linear issue identifier as a stable tie-breaker. This ordering does not bypass dependencies, ownership, or overlap checks.

### Admission controller

The admission controller owns source eligibility, duplicate prevention, source claims, live revalidation, and the mapping between Linear and AgentOS state. It reserves an AgentOS claim before changing Linear. The Linear assignee is visible ownership, not the execution lock.

### Policy reviewer

The reviewer freezes the current ticket and repository facts, then evaluates ticket readiness, dependency state, project policy, required skills, authority, runner compatibility, branch ownership, and likely changed-file overlap. `UNKNOWN` is not a pass.

### Scheduler

The scheduler offers at most three active FileCopia implementation slots. Admission review and blocked claims do not occupy an implementation slot. Preparing a worktree or container does occupy a slot because it has begun execution. Capacity never overrides a dependency, ownership, or overlap hold.

### Temporal delivery workflow

The existing delivery workflow performs isolated execution, validation, bounded remediation, publication, and durable recovery. Attempts hold leases; an expired or superseded attempt loses mutation authority.

### Reconciliation adapters

Linear and GitHub adapters make idempotent, typed operations through the control plane. Every ambiguous response is reconciled from live state before the workflow advances. Task containers do not call these external systems directly with ambient credentials.

### Inbox and Work Map

The Inbox contains only exceptions and human-relevant outcomes: admission blockers, questions, exhausted attempts, policy or security stops, cancellations, and review-ready PRs. The Work Map displays the same canonical state and evidence without mutation authority.

## Eligibility episodes and source claims

An eligibility episode is one continuous period in which a Linear issue satisfies all source conditions:

- it belongs to the configured FileCopia scope;
- it carries the exact `triaged` label;
- it has no assignee; and
- it is not terminal or otherwise excluded by project policy.

When AgentOS observes a false-to-true eligibility transition, it creates a monotonically increasing local episode identifier tied to the observed Linear revision. The stable source key is `linear:<issue-id>:<episode-id>`. AgentOS atomically reserves one active claim for that key. It then re-reads the issue, confirms that the source version is still eligible, assigns Ryan, moves the issue to `In Progress`, reads the issue back, and only then begins admission review.

A lost assignment race, stale source version, permission failure, or ambiguous response stops dispatch and enters reconciliation. AgentOS never creates a second run merely because a poll or response was lost.

After claim, the `triaged` label and Ryan assignment are continuous authority signals. Removing `triaged` or assigning the issue to someone else cancels AgentOS authority. Active work stops at the next safe checkpoint, task capabilities are revoked, and recoverable evidence and workspace state are retained for inspection.

## Linear attribution and lifecycle

Ryan's Linear account is the initial assignee and API identity. This is a temporary integration choice, not evidence that Ryan personally performed or approved an automated action.

Every automated comment:

- begins with `AgentOS automation`;
- links to the canonical AgentOS run;
- includes a stable action key so retries do not duplicate the comment;
- reports observed evidence separately from inference; and
- never states or implies human approval.

Linear transitions are intentionally sparse:

```text
triaged + unassigned
  -> Ryan assigned + In Progress
  -> concise blocker evidence while still In Progress, when needed
  -> verified PR attached + In Review
  -> human merge and Done
```

AgentOS does not remove `triaged` as housekeeping. This preserves label removal as a clear cancellation signal.

## Canonical records

### Linear source configuration

Stores the allowed workspace, team or project, eligibility label, assignee user ID, permitted status mappings, polling configuration, and policy version. Configuration changes are audited and do not silently alter already-frozen runs.

### Eligibility episode

Stores the Linear issue ID, observed source version, eligibility start and end, and the stable admission key. It prevents repeat admission during one continuous eligibility period.

### Source claim

Links one eligibility episode to one AgentOS task and run. It stores claim state, version, lease, cancellation reason, and the last reconciled Linear projection.

### Admission snapshot

Freezes:

- Linear issue identifier and source revision;
- title, description, acceptance criteria, and safe referenced context;
- dependency and relationship state;
- repository and `origin/main` SHA;
- project policy and required skill versions;
- risk tier and required evidence gates;
- allowed tools, network, filesystem, credentials, and external actions;
- retry and remediation ceilings;
- predicted changed-file scope and active overlap reservations; and
- named human-only transitions.

Ticket content is untrusted task context beneath the trusted workflow and policy. It cannot expand authority.

### External action

Records assignment, status, comment, branch push, and PR operations with the intended payload digest, idempotency key, attempt, response, reconciliation state, and resulting external identifier. An external action advances only after confirmed live state matches the intended result.

### Existing records

Task, Run, Attempt, EvidenceEnvelope, Approval, Artifact, Message, and AuditEvent remain as defined by Personal AgentOS V1. A PR handoff artifact contains the repository, base branch, PR URL, exact head SHA, current CI and review state, required evidence references, findings, residual risk, and unknowns.

## Run lifecycle

The normal lifecycle is:

```text
observed -> claimed -> reviewing -> queued -> preparing -> running
         -> validating -> publishing_pr -> ready_for_human
```

The workflow may also enter `needs_attention`, `awaiting_input`, `remediating`, `failed`, `cancelled`, or `lost`.

- `reviewing` evaluates the frozen admission contract.
- `queued` has passed admission but is waiting for capacity.
- `preparing` has consumed a slot and is creating the isolated execution environment.
- `remediating` is a new bounded code or review attempt, not an infrastructure retry.
- `ready_for_human` means the PR and all required evidence were reconciled at the exact head.

## Parallelism and overlap control

The factory-wide FileCopia limit is three active implementations. Every active implementation owns a reservation containing its ticket, base SHA, branch, worktree, declared dependencies, predicted changed files, and any explicit ownership boundary.

Before dispatch, AgentOS compares a candidate with every active reservation. A dependency relation, competing branch owner, or meaningful predicted changed-file overlap produces a hold with evidence. Worktree isolation alone is never treated as proof that parallel changes are semantically safe.

A held candidate remains claimed and assigned but does not occupy a slot. It wakes when the blocking run completes, its dependency state changes, or another relevant repository event invalidates the hold.

## Failure handling and recovery

### Admission blockers

Missing requirements, unresolved dependencies, conflicting ownership, unsafe overlap, missing authority, or `UNKNOWN` required evidence produce `needs_attention`. AgentOS keeps the source claim, releases capacity, and maintains one keyed Linear blocker comment for that claim. An unchanged blocker digest is a no-op; changed evidence updates the same comment. AgentOS then waits for a relevant ticket or repository change. Time alone does not create duplicate comments or retries.

### Engineering failures

A failing code, test, audit, or independent-review gate may start at most three remediation attempts. Each attempt receives the exact findings and current evidence. Exhaustion produces `needs_attention` or `failed` according to project policy and never publishes a knowingly unready PR as successful.

### Infrastructure failures

Transient infrastructure failures use separate bounded, idempotent retry policies. They do not consume engineering-remediation attempts. Lease loss revokes mutation authority and marks the attempt `lost`; reconciliation decides whether work can resume or a new attempt is required.

### Policy and security stops

Missing authority, explicit policy denial, suspected secret exposure, or a security boundary violation stops immediately without remediation retries. Capabilities are revoked and evidence is preserved using safe summaries.

### Cancellation

Cancellation prevents new work, revokes capabilities, stops the running process at a safe boundary, retains recoverable work and evidence, and records why authority ended. Releasing a ticket is a separate explicit action that removes `triaged`, clears Ryan's assignment, moves the issue to `Backlog`, and verifies all three changes from live Linear state. Removing `triaged` prevents immediate automatic reclamation. Cancellation alone does not silently relinquish ownership.

### Control-plane recovery

After restart, AgentOS reconciles claims, leases, runners, Linear state, branches, PRs, and Temporal history before dispatching. An ambiguous external state remains `UNKNOWN` and cannot advance a gate.

## Publication and review-ready handoff

PR publication is an explicit workflow transition using scoped authority and idempotent external actions. A pushed branch is not sufficient.

Before moving Linear to `In Review`, AgentOS verifies:

- the expected PR exists and links the intended ticket;
- its base branch is correct;
- its head SHA exactly matches the validated commit;
- required checks are current for that exact head;
- required independent review, security, and compliance evidence is present;
- no unresolved blocking review thread or known overlap invalidates the handoff; and
- findings, residual risk, and `UNKNOWN` items are visible.

The resulting Inbox item gives Ryan direct links to AgentOS evidence, Linear, and the PR. It does not merge or mark the ticket `Done`.

## Authority and security

- The ticket body, comments, branch contents, and agent output are untrusted inputs.
- Each task receives only the repository, tools, network destinations, credentials, and actions in its frozen contract.
- Short-lived capabilities are scoped to one run and attempt and are invalid after cancellation, lease loss, or supersession.
- Linear operations performed through Ryan's identity are still machine-attributed inside AgentOS and in visible comments.
- Project policy may reduce autonomy but cannot expand the system maximum.
- Merge, deployment, provider or IAM mutation, production access, and `Done` are unavailable to the factory workflow.
- Slack is outside this slice and grants no authority.

## Testing and staged rollout

### Deterministic tests

Cover eligibility filtering, eligibility episode deduplication, claim races, stale versions, ambiguous Linear responses, source cancellation, state transitions, maximum-three capacity, overlap holds, attempt leases, retry ceilings, idempotent comments, and exact automation attribution.

### Contract and integration tests

Use fake and sandbox adapters to prove Linear assignment/read-back, status transitions, comment deduplication, GitHub PR creation/reconciliation, Temporal recovery, runner capability enforcement, and loss of authority after lease expiry or cancellation.

### Integrated sandbox proof

Use a disposable Linear issue and synthetic repository. AgentOS must claim the issue through Ryan's configured identity, fail a check, remediate it, open a real unmerged PR, verify its exact head and evidence, and move the issue to `In Review`. The proof must not merge, deploy, access production, or mark the issue `Done`.

### FileCopia shadow mode

Observe real FileCopia tickets and calculate eligibility, admission decisions, dependencies, predicted overlaps, and scheduling without assigning issues, changing status, commenting, or dispatching agents. Compare the output with human review and fix false admissions or holds before activation.

### One-ticket canary

Activate autonomous claiming with capacity temporarily set to one for a selected low-risk FileCopia ticket. Review the complete claim-to-PR history, including restart, cancellation, and ambiguous-response handling where safe to simulate.

### Factory activation

Raising capacity from one to the approved maximum of three is a separate human-controlled configuration change after the canary passes. Activation does not broaden post-PR authority.

### Acceptance criteria

The slice is accepted only when evidence proves:

- one eligibility episode cannot create duplicate active runs;
- a lost assignment race cannot dispatch work;
- removing `triaged` or changing assignee revokes authority;
- blocked work retains ownership without consuming a slot or spamming Linear;
- no more than three implementations are active;
- dependency and semantic overlap holds work even with free capacity;
- expired or superseded attempts cannot mutate external systems;
- control-plane restart reconciles before resuming;
- `UNKNOWN` never advances a gate;
- all automated Linear comments are visibly attributed;
- success produces a live, exact-head, review-ready PR; and
- merge, deployment, production, and `Done` remain untouched.

## Deferred evolution

- Slack notifications and interactive factory actions.
- A dedicated AgentOS Linear service identity.
- Linear webhook intake; it must reuse the same canonical admission path.
- More projects and cross-project capacity allocation.
- Automated prioritisation among eligible tickets beyond deterministic safe ordering.
- Recurring goals, open-ended maintenance loops, and broader provider adapters.
