# Personal AgentOS V1 Design

**Date:** 2026-08-15

**Status:** Approved design

**Audience:** Ryan's personal cross-project software-delivery workflow

## Summary

AgentOS is an always-on personal control plane for dispatching, observing and governing autonomous software-delivery runs across projects. It owns the durable task record, runs a Codex adapter inside throwaway containers on registered machines, and uses a durable workflow engine for retries, waits and recovery.

V1 proves one complete path: create a bounded AgentOS task, execute it in an isolated container, validate it with project-selected skills, remediate bounded failures, and autonomously open or update a reviewed pull request. Merge, deployment, provider mutation and production access remain separate human-only gates.

## Product boundary

### Goals

- Provide one personal cross-project task and inbox surface.
- Keep AgentOS task state canonical while linking Linear and GitHub records.
- Run container-compatible web and backend repositories on trusted registered runners.
- Give tasks PR autonomy by default, subject to stricter project policy.
- Preserve durable execution across control-plane or runner restarts.
- Record evidence, artifacts, attempts, messages and approvals in one audit history.
- Keep the agent runtime replaceable through a provider-neutral runner contract.

### Non-goals for V1

- Merging pull requests, deploying software or accessing production.
- Xcode, simulators, physical-device testing or other host-native toolchains.
- Claude or other agent-provider adapters beyond Codex.
- Scheduled triggers, open-ended goals or autonomous recurring loops.
- Commercial multi-user tenancy, billing or organization administration.
- Treating Linear, GitHub, Thinkbox or workflow-engine history as the canonical task database.

## Core decisions

| Concern | V1 decision |
| --- | --- |
| Product | Personal cross-project control centre |
| First workflow | Software-delivery task to reviewed PR |
| Task authority | AgentOS owns task, message, approval, evidence and artifact state |
| Default autonomy | Inspect, plan, edit, test, commit, push and open/update PR |
| Human-only boundaries | Merge, deploy, provider mutation and production access |
| Deployment | Always-on control plane with registered remote runners |
| Orchestration | Self-hosted Temporal workflow engine |
| Runtime contract | Provider-neutral, with Codex as the only V1 adapter |
| Isolation | One fresh throwaway container per task run |
| Supported repositories | Container-compatible web and backend projects |
| Remediation | Three bounded attempts per failing code or review gate |

The application language and web framework are intentionally not prescribed by this design. The implementation plan may select them, but it must preserve the component boundaries and contracts defined here.

## Architecture

```mermaid
flowchart TD
    U["Ryan"] --> UI["AgentOS web UI and API"]
    UI <--> DB["Postgres<br/>Canonical product state"]
    UI --> W["AgentOS workflow worker"]
    W <--> T["Temporal<br/>Durable execution history"]
    W --> G["Runner gateway and policy broker"]
    G --> R["Registered runner daemon"]
    R --> C["Throwaway task container<br/>Repo + Codex adapter + pinned skills"]
    W --> A["GitHub, Linear and Thinkbox adapters"]
    C --> O["Artifact store<br/>Logs, patches and reports"]
    C -- "Evidence and bounded commands" --> G
    A --> DB
    O --> DB
    UI --> H["Human-only transition signals"]
    H --> W
```

### Component ownership

#### Web UI and API

Provides task intake, task timeline, runner status, inbox messages, evidence inspection and approval controls. It never infers a later approval from an earlier one.

#### AgentOS domain service and Postgres

Owns projects, task definitions, run summaries, project policies, agent profiles, messages, approvals, evidence metadata and artifact references. User-visible task truth must not exist only inside Temporal history.

#### Temporal workflow engine and AgentOS workflow worker

Owns durable execution mechanics: activity scheduling, timers, retries, signals, cancellation and recovery. Workflow code implements the approved state machine and writes meaningful transitions back to the AgentOS domain service.

#### Runner gateway and policy broker

Authenticates registered runners, matches jobs to declared capabilities, evaluates the frozen task contract, leases one job at a time and issues short-lived task capabilities. Runners cannot enlarge their own authority.

#### Registered runner daemon

Maintains an outbound authenticated connection to the gateway, advertises container-compatible capacity and creates or destroys task containers. It does not receive permanent project credentials.

#### Task container

Contains the repository checkout, Codex adapter, pinned skill snapshot, declared tools and approved network policy. It inherits no ambient host credentials or filesystem access. Credentials are revoked before destruction.

#### External adapters

- **GitHub:** scoped clone, branch, push, pull request, checks and review state.
- **Linear:** optional ticket import and backlink; never canonical run state.
- **Thinkbox:** safe outcome summaries and continuation context; never secrets or raw unfiltered logs.

## Domain model

- **Project:** repository identity, default base branch, container profile, policy and adapter configuration.
- **Task:** user-authored outcome, definition of done, priority, project and linked external records.
- **Run:** one workflow execution for a task, including its frozen contract and current state.
- **Attempt:** one bounded agent or infrastructure attempt within a run.
- **AgentProfile:** provider-neutral role, model settings and permitted skill set.
- **Runner:** registered machine identity, health, capacity and supported container profiles.
- **Message:** asynchronous question, response or informational event in the task inbox.
- **Approval:** a human decision scoped to one named transition and one current evidence digest.
- **EvidenceEnvelope:** typed output from a skill, test, adapter or policy evaluation.
- **Artifact:** immutable log, patch, report, screenshot or other referenced output.

### Run states

`draft → admitted → queued → running → validating → publishing_pr → ready_for_human`

The workflow may also enter `awaiting_input`, `remediating`, `failed`, `cancelled` or `closed`. V1 can record a human merge decision, but it does not execute merge or any later mutation.

## Frozen run contract

Before a runner receives work, AgentOS resolves and stores an immutable contract containing:

- task and project identifiers;
- repository, base branch and base commit SHA;
- branch naming and ticket requirements;
- risk tier and project-specific gates;
- agent profile and provider adapter version;
- exact skill snapshot and required skills;
- container image digest and tool allowlist;
- filesystem mounts and network allowlist;
- short-lived credential scopes;
- required validation evidence;
- retry, time and cost ceilings;
- named human-only transitions.

A contract change creates a new version and requires the workflow to re-evaluate admission. It is never silently applied to an active attempt.

## Skills, evidence and gates

Skills perform bounded work. They do not grant permission or advance the workflow by claiming success in prose.

Each skill invocation returns an `EvidenceEnvelope` containing:

- run, attempt and project identifiers;
- skill name, source revision and content digest;
- input repository SHA and relevant policy digest;
- start and finish timestamps;
- result: `PASS`, `FAIL` or `UNKNOWN`;
- structured findings and unresolved unknowns;
- artifact references;
- residual-risk summary;
- producer identity and integrity metadata.

Gate evaluation combines required evidence envelopes with freshly read external state. Stale evidence, absent evidence and unverifiable external state produce `UNKNOWN`, never `PASS`.

Project policies choose the required skills. A FileCopia policy may require `ticket-review`, ticket readiness, security or compliance evidence and explicit pre-implementation approval even though PR autonomy is the cross-project default.

## Delivery lifecycle

```mermaid
flowchart TD
    U["Ryan creates an AgentOS task<br/>Outcome + project + definition of done"]
    C["Freeze run contract<br/>Repo SHA, risk, skills, tools, network and credentials"]
    A{"Admission policy satisfied?"}
    I["Inbox<br/>Missing evidence, decision or scoped approval"]

    U --> C --> A
    A -- "No or unknown" --> I
    I -- "Human response" --> A

    A -- "Yes" --> R["Throwaway container<br/>Codex executes bounded implementation"]
    S1["Skills<br/>ticket · project template · perspectives"] -. "Work instructions" .-> R

    R --> V["Validation<br/>Tests, review, security and compliance evidence"]
    S2["Skills<br/>code-reviewer · security-audit · compliance-audit"] -. "Typed evidence" .-> V

    V --> E{"Required evidence passes?"}
    E -- "Fail" --> R
    E -- "Unknown" --> I
    E -- "Pass" --> P["Autonomous publication<br/>Commit, push and open or update PR"]
    S3["Skills<br/>commit-helper · pr-triage"] -. "Publication evidence" .-> P

    P --> G{"Live CI and review state passes?"}
    G -- "Fail" --> R
    G -- "Unknown" --> I
    G -- "Pass" --> H["Ready for human<br/>PR, evidence matrix, risks and unknowns"]

    H --> M{"Approve merge?"}
    M -- "No" --> H
    M -- "Yes" --> D["Record decision only<br/>V1 does not merge or deploy"]
```

## Failure handling

Code, test and review failures receive at most three bounded remediation attempts per gate. An attempt must receive the exact failing evidence and may modify only the task workspace. After the third failure, AgentOS checkpoints recoverable work, revokes capabilities, destroys the container and requests direction.

Infrastructure retries are counted separately because they do not represent agent remediation. Activities must be idempotent: replaying a workflow or redelivering an event must not create duplicate commits, branches, comments or pull requests. When the frozen contract's infrastructure-retry ceiling is reached, the workflow stops and requests direction.

Missing authority, policy denial and security violations do not consume remediation attempts. They stop immediately and create a high-priority inbox item. Relevant artifacts may be quarantined from routine display while remaining available for authorized investigation.

Cancellation stops new work, revokes task capabilities, preserves the audit record and destroys the container. Control-plane recovery resumes from Temporal history and reconciles AgentOS product state before dispatching further work.

```mermaid
flowchart TD
    A["Activity returns a result"] --> C{"Classify the result"}
    C -- "Success" --> N["Record evidence and advance"]
    C -- "Test or review failure" --> L{"Remediation attempts used < 3?"}
    L -- "Yes" --> R["Increment attempt and issue bounded fix instruction"]
    R --> W["Codex remediates inside the task container"]
    W --> A
    L -- "No" --> I["Revoke, destroy and request direction"]
    C -- "Transient infrastructure failure" --> X{"Infrastructure retry ceiling reached?"}
    X -- "No" --> T["Idempotent retry with backoff"]
    T --> A
    X -- "Yes" --> I
    C -- "Unknown or missing authority" --> I
    C -- "Policy or security violation" --> S["Stop immediately and quarantine relevant artifacts"]
    S --> I
```

## Inbox and approvals

The inbox contains only items needing awareness or action: agent questions, missing evidence, exhausted retries, policy/security stops and human-only transitions. Informational events remain in the task timeline.

Every approval records:

- the named transition being approved;
- the task, run and current evidence digest;
- the approving human identity;
- decision, timestamp and optional rationale;
- expiry or invalidation conditions.

New commits, changed live checks, changed policy or changed evidence invalidate an approval whose scope no longer matches. Merge approval does not imply deployment, provider or production approval.

## Security model

- Runners authenticate to the gateway using machine identity and outbound connections.
- Each task receives short-lived, least-privilege credentials.
- Containers receive allowlisted mounts and networks only.
- Secrets are never written into task prompts, evidence envelopes, artifacts or Thinkbox summaries.
- Agent output is untrusted input to policy evaluation.
- Runner, workflow and adapter commands carry idempotency keys.
- All meaningful state transitions append an audit event.
- Container image, skill snapshot, policy and repository input are content-addressed.
- A project policy may reduce autonomy but cannot silently exceed the system's maximum authority.

## Testing and acceptance

```mermaid
flowchart TD
    A["Deterministic core tests<br/>Domain rules · policy · gate transitions · attempt limits"]
    B["Contract tests<br/>Runner protocol · Codex adapter · evidence · external adapters"]
    C["Integrated control-plane tests<br/>Postgres · Temporal · artifacts · runner gateway"]
    D["Isolation and security tests<br/>Credential expiry · denied network · denied mounts · impersonation"]
    E["Recovery tests<br/>Kill runner · restart control plane · duplicate events · interrupted containers"]
    F["End-to-end sandbox proof<br/>Synthetic repository → failure → remediation → reviewed PR"]
    G{"V1 acceptance gate"}

    A --> B --> C --> D --> E --> F --> G
    G -- "Pass" --> P["Vertical slice accepted"]
    G -- "Fail" --> R["Fix owning layer and rerun from that layer"]
```

### Required V1 acceptance evidence

- A task and frozen run contract survive control-plane restart.
- A registered runner receives only a compatible, leased job.
- The task container cannot read undeclared host paths or credentials.
- Expired or out-of-scope credentials fail closed.
- Skill outputs are stored as typed, versioned evidence envelopes.
- `UNKNOWN` evidence cannot advance a gate.
- A deterministic test or review failure triggers no more than three remediations.
- Runner loss can resume without duplicating commits or pull requests.
- A real pull request is opened in a dedicated synthetic GitHub repository.
- The final task view shows the pull request, evidence matrix, residual risks and unknowns.
- The V1 system cannot merge, deploy, mutate a provider or access production.

## Deferred evolution

The architecture deliberately leaves seams for additional agent-provider adapters, host-native runner types, scheduled triggers, long-running goals and multiple runners. These are separate future specifications. They must not be added opportunistically to the first implementation plan.
