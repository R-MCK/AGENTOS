# Owain Lewis Factory: reference for AgentOS

**Reviewed:** 2026-08-16

**Upstream snapshot:** [`owainlewis/factory@8c71e44`](https://github.com/owainlewis/factory/tree/8c71e44c2113fdf8ab5886a0b4c777926eab9c00)

**Scope:** What the project demonstrates, what it does not implement, and which patterns are useful for the FileCopia-only AgentOS factory.

## Executive conclusion

Factory is a strong reference for the **execution control plane** beneath AgentOS: durable work records, capability-based worker claims, concurrency limits, leases, isolated worktrees, lifecycle events, cancellation, retry history, and fail-closed cleanup. It is not a drop-in reference for our **Linear intake and delivery policy**. The current implementation admits saved Routines manually or by schedule; GitHub event triggers remain future direction, and the project explicitly does not aim to replace Linear or another issue tracker ([README, current scope](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/README.md#L155-L173), [product vision](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/software-factory/vision.md#L113-L130)).

The best adaptation is therefore: **AgentOS owns Linear discovery, fenced source claiming, FileCopia policy gates, evidence, and PR handoff; the Factory patterns inform dispatch and execution mechanics.**

## What Factory currently does

| Concern | Source-confirmed behavior | Implication for AgentOS |
|---|---|---|
| Intake | An operator runs a saved Routine with an idempotency key, or the scheduler claims a due occurrence. Admission freezes the Routine and repository list and creates one Work with one Target per repository ([architecture](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L226-L235)). Provider-driven issue, PR, and webhook triggers were deliberately removed from the first Routines model ([Routines design](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/routines/design.md#L19-L31)). | There is no implemented Linear ticket watcher to reuse. Build Linear intake as an AgentOS adapter that emits the same canonical run path as manual admission. |
| Ticket eligibility and claiming | Factory eligibility is execution-oriented: a Target is blocked until a healthy Worker has the required runtime, capacity, and repository access; Workers poll for claims ([architecture](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L99-L125), [claim flow](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L237-L250)). | `triaged AND unassigned AND FileCopia` is our separate source eligibility rule. Reserve the AgentOS claim first, then re-read, assign, and verify Linear before dispatch; do not use the external assignee field as the execution lock. |
| Concurrency | A Routine carries a per-Work concurrency limit. A Worker supports 1–100 preparing/running Attempts, default 10; each session has its own worktree, manifest, lease, and process group ([architecture](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L70-L88), [worker contract](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/worker.md#L12-L31)). | Configure AgentOS for three active FileCopia tickets globally. Treat intake/review work that has not begun implementation separately from a scarce execution slot. |
| Isolation | The Worker fetches and freezes the base commit, then creates a managed branch and worktree. Git metadata operations are serialized per repository, but agents in distinct worktrees for the same repository may run concurrently ([worker contract](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/worker.md#L108-L148)). | Worktrees prevent Git-state collisions but not semantic overlap. AgentOS still needs FileCopia dependency and likely-changed-file overlap checks before dispatch. Keep AgentOS's stronger throwaway-container boundary. |
| Lifecycle | Target states are `blocked`, `queued`, `preparing`, `running`, `succeeded`, `failed`, and `cancelled`; Work state is derived from its Targets. An Attempt is a leased try and may additionally end `lost` ([architecture](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L90-L118)). | Preserve separate Ticket, Run, and Attempt state. Map Linear status only at deliberate boundaries; never derive AgentOS truth from Linear alone. |
| Retries and blockers | Unroutable work remains visibly blocked with a reason. Lease loss stops the process and produces a lost Attempt. Only failed or cancelled Targets can be explicitly retried, preserving history ([architecture](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L254-L264)). | Keep AgentOS's distinct bounded infrastructure retries and three remediation attempts. For a policy/input blocker, keep the ticket assigned, release its slot, post keyed evidence once, and re-evaluate on a ticket change. |
| GitHub and PRs | Managed checkout uses authenticated `gh`; Factory has no separate GitHub API client ([README](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/README.md#L55-L74)). Agents use available Worker credentials, while Factory deliberately does not intermediate issues, comments, branches, or pull requests and does not promise exactly-once external effects ([product vision](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/software-factory/vision.md#L84-L116)). | AgentOS should retain typed GitHub adapter operations, scoped credentials, idempotency markers, and live PR/CI/review reconciliation rather than treating an agent's final message as proof. |
| PR handoff | Pull-request creation is prompt/agent-owned rather than a deterministic, gated Factory transition; autonomous merge and approval are explicit non-goals ([product vision](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/software-factory/vision.md#L156-L165)). Its cleanup check considers a commit “published” when reachable from any remote ref; this does not prove a PR exists or is review-ready ([cleanup implementation](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/internal/worker/reconcile.go#L415-L438)). | Keep the agreed AgentOS boundary: verify and store the PR URL and exact head SHA, then move Linear to **In Review**; merge and **Done** remain human-controlled. |
| Safety and authority | Claims and terminal completion are idempotent and active mutations require a matching unexpired lease. Cleanup fails closed and retains dirty, failed, unpublished, or uncertain worktrees ([invariants](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/ARCHITECTURE.md#L137-L158)). The system is trusted single-operator infrastructure; its worker can use the host user's permissions and the repository allowlist is not a filesystem/tool sandbox ([security policy](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/SECURITY.md#L30-L50)). | Adopt the leases, idempotency, retention, and evidence trail. Do not adopt ambient host authority: FileCopia agents should retain short-lived least-privilege capabilities inside throwaway containers. |

## Useful historical intake patterns, with caution

The repository contains a detailed GitHub issue-ingest design, but its header says it is **superseded and must not be implemented** ([status](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L1-L13)). It is not evidence of current functionality, and Linear was explicitly out of scope ([out of scope](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L430-L438)). Several invariants are nevertheless valuable design prompts for our Linear adapter:

- Create at most one run for one continuous eligibility episode, using a stable request key; persist the pending claim before dispatch so a lost response cannot duplicate work ([historical design](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L84-L101)).
- Treat ticket title/body/comments as untrusted context beneath a trusted, versioned workflow and policy ([historical invariants](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L149-L161)).
- Revalidate the live eligibility marker immediately before mutation because a label can change after polling ([historical caution](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L413-L423)).
- Do not interpret a failed or truncated poll as ticket removal or permission to re-arm work ([historical failure behavior](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/docs/github-ingest/design.md#L258-L280)).

## Recommended FileCopia factory flow

```text
Linear discovery
  FileCopia + triaged + unassigned
        |
        v
Claim fence and Linear update
  reserve unique AgentOS source claim -> re-read eligibility
  -> assign AgentOS -> verify assignment -> set In Progress
        |
        v
Admission review
  freeze ticket revision + origin/main SHA + policy + skills
  dependency, risk, authority, and overlap checks
        |
        +-- blocked/unknown -> keep assigned, release slot,
        |                    post keyed evidence, await ticket change
        v
Execution pool (maximum 3)
  one ticket -> one run -> isolated worktree/container -> leased attempts
        |
        v
Validation and bounded remediation
  tests + review + security/compliance evidence as policy requires
        |
        v
PR publication and reconciliation
  idempotent branch/push/PR -> verify live CI/reviews -> Linear In Review
        |
        v
Human boundary
  merge and Done
```

### Decisions to carry into the AgentOS specification

1. **One canonical admission path:** Linear polling, later Linear webhooks, and manual starts should all create the same AgentOS Run contract.
2. **Fenced source claim:** eligibility is `project = FileCopia`, label contains `triaged`, assignee is empty. First reserve a unique active claim in AgentOS using an eligibility-episode key such as `linear:<issue-id>:<triage-episode>`; then re-read the issue, assign the AgentOS service identity, verify the assignment, and move it to **In Progress**. The Linear assignee mutation is an external side effect, not the execution lock; a lost race or ambiguous response must stop and reconcile rather than dispatch duplicate work.
3. **Three active implementations:** enforce a FileCopia-wide concurrency limit of three, with a separate overlap gate because worktree isolation alone permits conflicting same-repository work.
4. **Frozen evidence-bearing contract:** snapshot ticket revision, dependency state, repository/base SHA, policies, skills, tool/network permissions, retry ceilings, and PR authority before execution.
5. **Leased, idempotent attempts:** use stable claim/run/publication keys; a stale attempt must lose mutation authority when its lease expires.
6. **Honest blocker state:** retain the claim but release capacity, distinguish `BLOCKED`/`UNKNOWN` from execution failure, and wake only on relevant Linear or repository state changes.
7. **PR as a verified handoff:** success requires a reconciled PR URL, exact head SHA, required evidence, and current CI/review state—not merely a successful agent exit or prose report.
8. **Human-only completion:** no autonomous merge, deployment, provider/IAM mutation, production action, or Linear **Done** transition.

## Main cautions

- The upstream project is in developer preview and warns of compatibility-breaking changes ([README](https://github.com/owainlewis/factory/blob/8c71e44c2113fdf8ab5886a0b4c777926eab9c00/README.md#L3-L11)); borrow patterns, not contracts or schema wholesale.
- Its current `gh` model grants the agent the host user's available credentials. That is simpler than AgentOS's intended short-lived capability model but materially weaker as an authority boundary.
- Same-repository parallel sessions are supported, but semantic conflict detection is not demonstrated. FileCopia needs explicit dependency and changed-file overlap admission.
- Provider mutations are agent-owned and not exactly-once. AgentOS must reconcile Linear and GitHub after every ambiguous response and before advancing a gate.
- A terminal agent process is not equivalent to a review-ready PR. AgentOS's EvidenceEnvelope and live-state gates remain essential.
