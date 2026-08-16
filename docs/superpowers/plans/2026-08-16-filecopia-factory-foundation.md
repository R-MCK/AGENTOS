# FileCopia Factory Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status reconciliation (2026-08-16):** Foundation Tasks 1–10 and integrated
> remediation Tasks 11–13 are completed at the documented branch heads; the
> completed Phase 1 steps are checked below. None of these completed tasks
> authorizes live activation or any deferred authority.

**Goal:** Add the canonical AgentOS server foundation and a strictly read-only FileCopia shadow factory that discovers eligible Linear tickets, evaluates admission and overlap, schedules at most three hypothetical implementations, and exposes durable evidence without mutating Linear, GitHub, repositories, or runners.

**Architecture:** Add a Node.js/TypeScript control-plane service beside the existing SwiftUI client. PostgreSQL owns canonical factory observations, eligibility episodes, shadow decisions, and ordered events; Temporal executes the durable shadow-evaluation workflow; pure domain modules own eligibility, admission, overlap, and scheduling. The existing macOS client remains preview-only during this phase and the dirty `codex/work-map` worktree is not touched.

**Tech Stack:** Node.js 22.22.3, npm 11.18.0, TypeScript 7.0.2, Fastify 5.12.0, PostgreSQL 18.4, `pg` 8.23.0, Zod 4.4.3, Vitest 4.1.10, `tsx` 4.23.12, Temporal TypeScript SDK 1.22.0, Temporal Server 1.29.7, Docker Compose

## Global Constraints

- Start execution in a fresh worktree and `codex/filecopia-factory` branch based on committed `codex/work-map` head `9ee0017`; preserve `/private/tmp/AgentOS-work-map` and all of its uncommitted files untouched.
- Bring commits `58f1faa` and this plan commit onto the execution branch without bringing `dc17df2` build artifacts.
- Pin all `@temporalio/*` packages to exactly `1.22.0`; Temporal requires matching package versions and an authentic Node runtime.
- Keep `FACTORY_MODE=shadow` as the only accepted mode in this plan. Shadow mode cannot assign, comment, change status, create branches, dispatch runners, or publish pull requests.
- FileCopia eligibility is exact `triaged` label, no assignee, configured FileCopia scope, and non-terminal status.
- Candidate ordering is Linear priority, oldest eligibility start, then issue identifier.
- `UNKNOWN` never passes admission or overlap review.
- Maximum hypothetical capacity is three; reviewing, held, and blocked candidates consume no implementation slot.
- Linear issue content is untrusted context and cannot expand authority.
- AgentOS/PostgreSQL is canonical. Linear, Temporal, and the future GitHub/runner systems are adapters or execution history.
- Slack, live Linear mutation, GitHub publication, runner execution, merge, deployment, provider/IAM mutation, production access, and Linear `Done` are outside this plan.
- Do not modify existing Work Map physics, gesture, layout, or scene-transition files.

## Program decomposition

This plan is the first independently testable subsystem. Completing the approved design also requires later detailed plans, in this order:

1. **Live claim and admission:** fenced Linear claim, Ryan assignment, `In Progress`, keyed `AgentOS automation` comments, cancellation, release, and reconciliation.
2. **Execution kernel and runner gateway:** Temporal delivery workflow, attempt leases, capability broker, isolated worktree/container runner, Codex adapter, and bounded remediation.
3. **GitHub publication and PR handoff:** idempotent branch/push/PR actions, exact-head CI and review reconciliation, PR artifact, and Linear `In Review`.
4. **Live client and rollout:** read API integration for Inbox and Work Map, sandbox proof, FileCopia shadow evidence review, one-ticket canary, and separately approved capacity increase.

No later phase may infer activation authority from completion of this foundation.

## File structure

| Path | Responsibility |
|---|---|
| `server/package.json` | Pinned runtime, build, migration, worker, and test commands |
| `server/tsconfig.json` | Strict NodeNext TypeScript compilation |
| `server/vitest.config.ts` | Deterministic unit and integration test configuration |
| `server/src/config.ts` | Validated environment with shadow-only mode |
| `server/src/domain/ids.ts` | Branded identifiers and deterministic admission keys |
| `server/src/domain/factory-records.ts` | Canonical issue observations, episodes, snapshots, decisions, and events |
| `server/src/domain/factory-lifecycle.ts` | Factory states and legal transition rules |
| `server/src/domain/eligibility-policy.ts` | Exact FileCopia eligibility and deterministic ordering |
| `server/src/domain/admission-reviewer.ts` | Pure fail-closed readiness evaluation |
| `server/src/domain/overlap-detector.ts` | Pure dependency, ownership, and predicted-path conflict evaluation |
| `server/src/domain/shadow-scheduler.ts` | Pure maximum-three hypothetical scheduling |
| `server/src/store/factory-store.ts` | Canonical transaction interface |
| `server/src/store/postgres-factory-store.ts` | PostgreSQL implementation and event append |
| `server/src/store/migrate.ts` | Ordered SQL migration runner |
| `server/migrations/001_factory_foundation.sql` | Foundation schema and uniqueness constraints |
| `server/src/adapters/linear-read-adapter.ts` | Read-only Linear interface |
| `server/src/adapters/linear-graphql-client.ts` | Filtered, paginated Linear GraphQL reader |
| `server/src/factory/episode-tracker.ts` | False-to-true episode persistence and poll-failure honesty |
| `server/src/factory/admission-facts-provider.ts` | Read-only repository and policy facts needed to freeze admission |
| `server/src/factory/shadow-factory.ts` | Orchestrates observations into durable shadow decisions |
| `server/src/workflows/shadow-evaluation.workflow.ts` | Deterministic Temporal workflow |
| `server/src/workflows/activities.ts` | PostgreSQL/Linear activity contracts |
| `server/src/workflows/worker.ts` | Temporal worker bootstrap |
| `server/src/http/app.ts` | Fastify composition and read-only routes |
| `server/src/http/server.ts` | Process bootstrap and graceful shutdown |
| `server/src/http/factory-routes.ts` | Health, snapshot, decision, and ordered-event endpoints |
| `server/test/support/*` | Fixed clocks, fixtures, fakes, and PostgreSQL reset helper |
| `compose.factory.yaml` | Pinned local PostgreSQL and Temporal services |

---

### Task 1: Isolated server workspace and shadow-only configuration

**Files:**
- Create: `server/package.json`
- Create: `server/package-lock.json`
- Create: `server/tsconfig.json`
- Create: `server/vitest.config.ts`
- Create: `server/src/config.ts`
- Create: `server/test/config.test.ts`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: environment variables only.
- Produces: `FactoryConfig` and `loadConfig(env: NodeJS.ProcessEnv): FactoryConfig`.

- [x] **Step 1: Write the failing configuration tests**

```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("factory configuration", () => {
  const base = {
    FACTORY_MODE: "shadow",
    FACTORY_CAPACITY: "3",
    DATABASE_URL: "postgres://agentos:agentos@127.0.0.1:55432/agentos",
    TEMPORAL_ADDRESS: "127.0.0.1:57233",
    LINEAR_TEAM_ID: "team-filecopia",
  };

  it("accepts shadow mode with bounded capacity", () => {
    const config = loadConfig(base);
    expect(config.mode).toBe("shadow");
    expect(config.capacity).toBe(3);
  });

  it.each(["live", "canary", "production"])("rejects %s mode", (mode) => {
    expect(() => loadConfig({ ...base, FACTORY_MODE: mode })).toThrow(/shadow/);
  });
});
```

- [x] **Step 2: Run the test and verify the expected failure**

Run: `cd server && npm test -- config.test.ts`

Expected: FAIL because `server/package.json` and `loadConfig` do not exist.

- [x] **Step 3: Add the pinned server toolchain**

Create `server/package.json` with `type: "module"`, `engines.node: "22.22.3"`, and these exact dependencies:

```json
{
  "dependencies": {
    "@temporalio/activity": "1.22.0",
    "@temporalio/client": "1.22.0",
    "@temporalio/common": "1.22.0",
    "@temporalio/worker": "1.22.0",
    "@temporalio/workflow": "1.22.0",
    "fastify": "5.12.0",
    "pg": "8.23.0",
    "zod": "4.4.3"
  },
  "devDependencies": {
    "@temporalio/testing": "1.22.0",
    "@types/node": "26.2.0",
    "@types/pg": "8.21.0",
    "tsx": "4.23.12",
    "typescript": "7.0.2",
    "vitest": "4.1.10"
  }
}
```

Use these exact scripts, then run `npm install --package-lock-only` to create the lockfile and `npm ci`:

```json
{
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "vitest run --exclude 'test/integration/**'",
    "test:integration": "vitest run test/integration",
    "migrate": "tsx src/store/migrate.ts",
    "dev": "tsx watch src/http/server.ts",
    "worker": "tsx src/workflows/worker.ts"
  }
}
```

- [x] **Step 4: Implement strict shadow-only configuration**

```ts
const schema = z.object({
  FACTORY_MODE: z.literal("shadow").default("shadow"),
  FACTORY_CAPACITY: z.coerce.number().int().min(1).max(3).default(3),
  DATABASE_URL: z.string().url(),
  TEMPORAL_ADDRESS: z.string().min(1),
  LINEAR_TEAM_ID: z.string().min(1),
  LINEAR_API_KEY: z.string().min(1).optional(),
});
```

Map environment names into an immutable `FactoryConfig`. Never log `LINEAR_API_KEY`.

- [x] **Step 5: Run checks and commit**

Run:

```bash
cd server
npm test -- config.test.ts
npm run typecheck
```

Expected: PASS.

Commit:

```bash
git add .gitignore server/package.json server/package-lock.json server/tsconfig.json server/vitest.config.ts server/src/config.ts server/test/config.test.ts
git commit -m "build: add shadow factory server workspace"
```

---

### Task 2: Canonical factory records and lifecycle

**Files:**
- Create: `server/src/domain/ids.ts`
- Create: `server/src/domain/factory-records.ts`
- Create: `server/src/domain/factory-lifecycle.ts`
- Create: `server/test/domain/factory-lifecycle.test.ts`

**Interfaces:**
- Consumes: ISO timestamps and external string identifiers.
- Produces: branded IDs, `FactoryRunState`, canonical records, `admissionKey(issueID, episodeID)`, and `transitionRun(current, next)`.

- [x] **Step 1: Write failing lifecycle and key tests**

```ts
it("builds a stable episode-scoped admission key", () => {
  expect(admissionKey(issueID("lin-1"), episodeID(2))).toBe("linear:lin-1:2");
});

it("rejects publication from reviewing", () => {
  expect(() => transitionRun("reviewing", "publishing_pr")).toThrow(/illegal/);
});

it("allows a blocked run to return to reviewing after relevant change", () => {
  expect(transitionRun("needs_attention", "reviewing")).toBe("reviewing");
});
```

- [x] **Step 2: Run and verify failure**

Run: `cd server && npm test -- factory-lifecycle.test.ts`

Expected: FAIL with missing domain modules.

- [x] **Step 3: Define focused records**

Define `LinearIssueObservation`, `EligibilityEpisode`, `AdmissionSnapshot`, `AdmissionFinding`, `ShadowDecision`, `ImplementationReservation`, `ControlPlaneEvent`, and `EvidenceEnvelope`. Keep these independent of HTTP and PostgreSQL row shapes.

```ts
export type FactoryRunState =
  | "observed" | "reviewing" | "queued" | "preparing" | "running"
  | "validating" | "remediating" | "publishing_pr" | "ready_for_human"
  | "needs_attention" | "awaiting_input" | "failed" | "cancelled" | "lost";

export type EvidenceOutcome = "PASS" | "FAIL" | "UNKNOWN";
```

- [x] **Step 4: Implement an explicit transition table**

Use a `Readonly<Record<FactoryRunState, ReadonlySet<FactoryRunState>>>`. Do not infer transitions from enum order. Terminal or human-only transitions must be absent.

- [x] **Step 5: Run checks and commit**

Run: `cd server && npm test -- factory-lifecycle.test.ts && npm run typecheck`

Commit:

```bash
git add server/src/domain server/test/domain/factory-lifecycle.test.ts
git commit -m "feat: define canonical factory lifecycle"
```

---

### Task 3: Eligibility episodes and deterministic candidate order

**Files:**
- Create: `server/src/domain/eligibility-policy.ts`
- Create: `server/src/factory/episode-tracker.ts`
- Create: `server/test/domain/eligibility-policy.test.ts`
- Create: `server/test/factory/episode-tracker.test.ts`
- Create: `server/test/support/factory-fixtures.ts`

**Interfaces:**
- Consumes: `LinearIssueObservation`, previous `EligibilityEpisode | null`, and `PollResult`.
- Produces: `EligibilityDecision`, `EpisodeTransition`, and `compareEligibleCandidates(a, b)`.

- [x] **Step 1: Write failing eligibility tests**

```ts
it("requires exact triaged, no assignee, FileCopia, and non-terminal", () => {
  expect(evaluateEligibility(issue({ labels: ["triaged"], assigneeID: null })).eligible).toBe(true);
  expect(evaluateEligibility(issue({ labels: ["triage-complete"] })).eligible).toBe(false);
  expect(evaluateEligibility(issue({ assigneeID: "user-1" })).eligible).toBe(false);
  expect(evaluateEligibility(issue({ teamID: "other" })).eligible).toBe(false);
  expect(evaluateEligibility(issue({ statusType: "completed" })).eligible).toBe(false);
});

it("orders priority, eligibility start, then identifier", () => {
  expect(candidates.sort(compareEligibleCandidates).map((x) => x.identifier))
    .toEqual(["FIL-9", "FIL-10", "FIL-11"]);
});
```

- [x] **Step 2: Write failing episode tests**

Test false-to-true creates episode `1`, repeated eligible polls reuse it, removal closes it, restoration creates episode `2`, and a failed/truncated poll makes no close decision.

- [x] **Step 3: Run and verify failure**

Run: `cd server && npm test -- eligibility-policy.test.ts episode-tracker.test.ts`

- [x] **Step 4: Implement pure eligibility and episode transitions**

`trackEpisode` must return commands rather than write storage:

```ts
export type EpisodeTransition =
  | { kind: "open"; episode: EligibilityEpisode }
  | { kind: "continue"; episode: EligibilityEpisode }
  | { kind: "close"; episodeID: EligibilityEpisodeID; endedAt: string }
  | { kind: "none"; reason: "ineligible" | "poll_incomplete" };
```

- [x] **Step 5: Run checks and commit**

Run: `cd server && npm test -- eligibility-policy.test.ts episode-tracker.test.ts && npm run typecheck`

Commit:

```bash
git add server/src/domain/eligibility-policy.ts server/src/factory/episode-tracker.ts server/test/domain server/test/factory server/test/support/factory-fixtures.ts
git commit -m "feat: evaluate FileCopia eligibility episodes"
```

---

### Task 4: Admission, overlap, and shadow scheduling policy

**Files:**
- Create: `server/src/domain/admission-reviewer.ts`
- Create: `server/src/domain/overlap-detector.ts`
- Create: `server/src/domain/shadow-scheduler.ts`
- Create: `server/test/domain/admission-reviewer.test.ts`
- Create: `server/test/domain/overlap-detector.test.ts`
- Create: `server/test/domain/shadow-scheduler.test.ts`

**Interfaces:**
- Consumes: frozen `AdmissionSnapshot[]`, active `ImplementationReservation[]`, and capacity `1...3`.
- Produces: `AdmissionReviewResult`, `OverlapDecision`, and `ShadowSchedule`.

- [x] **Step 1: Write failing admission tests**

```ts
it("never treats UNKNOWN as pass", () => {
  const result = evaluateAdmission(snapshot({ checks: [{ name: "ownership", outcome: "UNKNOWN" }] }));
  expect(result.outcome).toBe("UNKNOWN");
  expect(result.dispatchable).toBe(false);
});

it("freezes source and policy digests in its result", () => {
  expect(evaluateAdmission(completeSnapshot).evidenceDigest).toMatch(/^[a-f0-9]{64}$/);
});
```

- [x] **Step 2: Write failing overlap and scheduler tests**

Assert dependency, branch-owner, and normalized path overlap each hold despite free capacity; reviewing/held candidates use no slot; no more than three `would_dispatch` decisions are returned; and ordering is deterministic.

- [x] **Step 3: Run and verify failure**

Run: `cd server && npm test -- admission-reviewer.test.ts overlap-detector.test.ts shadow-scheduler.test.ts`

- [x] **Step 4: Implement deep pure modules**

Use one-way types:

```ts
export function evaluateAdmission(snapshot: AdmissionSnapshot): AdmissionReviewResult;
export function evaluateOverlap(snapshot: AdmissionSnapshot, active: readonly ImplementationReservation[]): OverlapDecision;
export function buildShadowSchedule(input: ShadowScheduleInput): ShadowSchedule;
```

Normalize repository paths before comparison. A directory reservation conflicts with every descendant. Do not create a catch-all `FactoryService`.

- [x] **Step 5: Run checks and commit**

Run: `cd server && npm test -- admission-reviewer.test.ts overlap-detector.test.ts shadow-scheduler.test.ts && npm run typecheck`

Commit:

```bash
git add server/src/domain server/test/domain
git commit -m "feat: add fail-closed factory scheduling policy"
```

---

### Task 5: PostgreSQL canonical store and ordered events

**Files:**
- Create: `compose.factory.yaml`
- Create: `server/migrations/001_factory_foundation.sql`
- Create: `server/src/store/factory-store.ts`
- Create: `server/src/store/postgres-factory-store.ts`
- Create: `server/src/store/migrate.ts`
- Create: `server/test/support/postgres.ts`
- Create: `server/test/integration/postgres-factory-store.test.ts`

**Interfaces:**
- Consumes: canonical observations, episode transitions, admission snapshots, shadow decisions, and events.
- Produces: `FactoryStore` transactional methods and monotonically ordered `ControlPlaneEvent` records.

- [x] **Step 1: Write the failing store contract test**

```ts
it("atomically records one episode transition and ordered event", async () => {
  const [a, b] = await Promise.all([
    store.observeIssue(observation),
    store.observeIssue(observation),
  ]);
  expect(new Set([a.episode.id, b.episode.id]).size).toBe(1);
  expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1]);
});
```

Also test rollback, duplicate observation idempotency, poll-incomplete non-closure, JSON digest preservation, and `eventsAfter(sequence)` ordering.

- [x] **Step 2: Add pinned local services**

`compose.factory.yaml` must use `postgres:18.4` on host port `55432` and `temporalio/auto-setup:1.29.7` on host port `57233`. Bind both ports to loopback, use a named volume, and start from this exact service contract:

```yaml
services:
  postgres:
    image: postgres:18.4
    ports: ["127.0.0.1:55432:5432"]
    environment:
      POSTGRES_USER: agentos
      POSTGRES_PASSWORD: agentos
      POSTGRES_DB: agentos
    volumes: ["agentos-postgres:/var/lib/postgresql"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U agentos -d agentos"]
      interval: 2s
      timeout: 2s
      retries: 30
  temporal:
    image: temporalio/auto-setup:1.29.7
    ports: ["127.0.0.1:57233:7233"]
    depends_on:
      postgres: { condition: service_healthy }
    environment:
      DB: postgres12
      DB_PORT: 5432
      POSTGRES_USER: agentos
      POSTGRES_PWD: agentos
      POSTGRES_SEEDS: postgres
      DBNAME: temporal
      VISIBILITY_DBNAME: temporal_visibility
volumes:
  agentos-postgres:
```

These credentials are local development defaults only. Production topology is not part of this plan.

- [x] **Step 3: Write the migration**

Create tables for `linear_issue_observations`, `eligibility_episodes`, `admission_snapshots`, `shadow_decisions`, and `control_plane_events`. Required constraints include:

```sql
CREATE UNIQUE INDEX one_open_episode_per_issue
ON eligibility_episodes (issue_id)
WHERE ended_at IS NULL;

CREATE UNIQUE INDEX observation_version_once
ON linear_issue_observations (issue_id, source_revision);
```

**Superseded by Task 13:** events use a transactional metadata cursor rather
than a PostgreSQL sequence; payloads remain `jsonb` with a SHA-256 digest.

- [x] **Step 4: Implement transactions and migrations**

`observeIssue` locks the current episode row with `FOR UPDATE`, applies `EpisodeTransition`, appends its event in the same transaction, and returns the canonical result. Treat unique conflicts as idempotent replays, then read back the winning row.

- [x] **Step 5: Run integration checks and commit**

Run:

```bash
docker compose -f compose.factory.yaml up -d postgres
cd server
# Historical command only — NOT RUN under the current CLI gate.
# npm run migrate requires explicit DATABASE_URL and, for non-test targets,
# AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN=I_UNDERSTAND_THIS_IS_A_NON_TEST_DATABASE
npm run test:integration -- postgres-factory-store.test.ts
npm run typecheck
```

Commit:

```bash
git add compose.factory.yaml server/migrations server/src/store server/test/support/postgres.ts server/test/integration/postgres-factory-store.test.ts
git commit -m "feat: persist canonical factory shadow state"
```

---

### Task 6: Read-only Linear adapter and poll completeness

**Files:**
- Create: `server/src/adapters/linear-read-adapter.ts`
- Create: `server/src/adapters/linear-graphql-client.ts`
- Create: `server/test/adapters/linear-graphql-client.test.ts`
- Create: `server/test/support/fake-linear-read-adapter.ts`

**Interfaces:**
- Consumes: configured team ID, cursor, `updatedAt` watermark, and optional API key.
- Produces: `LinearReadAdapter.listCandidates(request): Promise<LinearPollResult>` and `readIssue(id)`.

- [x] **Step 1: Write failing adapter tests with a fake `fetch`**

Verify exact endpoint `https://api.linear.app/graphql`, filtered pagination, `first: 50`, `after`, `pageInfo`, GraphQL `errors` detection even on HTTP 200, rate-limit classification, source revision derivation, and `complete: false` when any page fails.

```ts
expect(request.query).toContain("issues(first: $first, after: $after");
expect(request.variables).toMatchObject({ first: 50, teamID: "team-filecopia" });
expect(result.complete).toBe(false);
```

- [x] **Step 2: Run and verify failure**

Run: `cd server && npm test -- linear-graphql-client.test.ts`

- [x] **Step 3: Implement the read-only contract**

The exported interface contains no mutation method:

```ts
export interface LinearReadAdapter {
  listCandidates(request: LinearCandidateRequest): Promise<LinearPollResult>;
  readIssue(id: LinearIssueID): Promise<LinearIssueObservation>;
}
```

Query only required issue, state, label, assignee, priority, relationship, and timestamp fields. Never log the authorization header or issue descriptions.

- [x] **Step 4: Run checks and commit**

Run: `cd server && npm test -- linear-graphql-client.test.ts && npm run typecheck`

Commit:

```bash
git add server/src/adapters server/test/adapters server/test/support/fake-linear-read-adapter.ts
git commit -m "feat: read FileCopia candidates from Linear"
```

---

### Task 7: Durable shadow factory orchestration

**Files:**
- Create: `server/src/factory/admission-facts-provider.ts`
- Create: `server/src/factory/shadow-factory.ts`
- Create: `server/test/factory/shadow-factory.test.ts`

**Interfaces:**
- Consumes: `LinearReadAdapter`, `FactoryStore`, `AdmissionFactsProvider`, fixed clock, and capacity.
- Produces: `ShadowEvaluationSummary` and persisted `ShadowDecision` events.

- [x] **Step 1: Write failing end-to-end domain tests**

```ts
it("evaluates candidates without any mutation capability", async () => {
  const summary = await shadowFactory.evaluateOnce();
  expect(summary.wouldDispatch).toHaveLength(3);
  expect(linear.mutationCalls).toBeUndefined();
  expect(workflow.startCalls).toBeUndefined();
});

it("does not close episodes after an incomplete poll", async () => {
  linear.nextResult = { complete: false, issues: [] };
  await shadowFactory.evaluateOnce();
  expect(await store.openEpisodes()).toHaveLength(1);
});
```

Also test deterministic replay, `UNKNOWN` holds, relevant overlap evidence, and safe summaries that omit raw descriptions.

- [x] **Step 2: Run and verify failure**

Run: `cd server && npm test -- shadow-factory.test.ts`

- [x] **Step 3: Implement orchestration without mutation seams**

`ShadowFactory` may call only read interfaces and `FactoryStore`. It must not accept `LinearWriteAdapter`, `GitHubAdapter`, or `RunnerGateway` constructor parameters.

Define the missing read boundary explicitly:

```ts
export interface AdmissionFactsProvider {
  freeze(issue: LinearIssueObservation): Promise<AdmissionSnapshot>;
}
```

- [x] **Step 4: Run checks and commit**

Run: `cd server && npm test -- shadow-factory.test.ts && npm run typecheck`

Commit:

```bash
git add server/src/factory/admission-facts-provider.ts server/src/factory/shadow-factory.ts server/test/factory/shadow-factory.test.ts
git commit -m "feat: evaluate FileCopia factory in shadow mode"
```

---

### Task 8: Temporal shadow workflow and recovery

**Files:**
- Create: `server/src/workflows/activities.ts`
- Create: `server/src/workflows/shadow-evaluation.workflow.ts`
- Create: `server/src/workflows/worker.ts`
- Create: `server/test/workflows/shadow-evaluation.workflow.test.ts`
- Create: `server/test/integration/temporal-shadow-recovery.test.ts`

**Interfaces:**
- Consumes: `evaluateShadowActivity(): Promise<ShadowEvaluationSummary>`.
- Produces: `shadowEvaluationWorkflow(input): Promise<ShadowWorkflowResult>` and worker task queue `agentos-filecopia-shadow-v1`.

- [x] **Step 1: Write failing deterministic workflow tests**

Test one evaluation, retryable infrastructure failure, non-retryable policy/configuration failure, stable workflow ID `filecopia-shadow:<scheduled-at>`, and replay without duplicate canonical events.

```ts
const handle = await client.workflow.start(shadowEvaluationWorkflow, {
  taskQueue: "agentos-filecopia-shadow-v1",
  workflowId: "filecopia-shadow:2026-08-16T09:00:00.000Z",
  args: [{ scheduledAt: "2026-08-16T09:00:00.000Z" }],
});
expect((await handle.result()).mode).toBe("shadow");
```

- [x] **Step 2: Run and verify failure**

Run: `cd server && npm test -- shadow-evaluation.workflow.test.ts`

- [x] **Step 3: Implement workflow and activity boundaries**

The workflow contains only deterministic orchestration. Linear and PostgreSQL calls remain activities. Configure three bounded activity retries for infrastructure failures; mark configuration and policy failures non-retryable. Do not add a schedule yet—manual start is sufficient for this foundation.

- [x] **Step 4: Prove restart recovery against local Temporal**

Start `postgres` and `temporal`, start the worker, begin one workflow with an injected activity gate, stop the worker, restart it, release the gate, and assert one terminal result plus one canonical decision event.

- [x] **Step 5: Run checks and commit**

Run:

```bash
docker compose -f compose.factory.yaml up -d postgres temporal
cd server
npm test -- shadow-evaluation.workflow.test.ts
npm run test:integration -- temporal-shadow-recovery.test.ts
npm run typecheck
```

Commit:

```bash
git add server/src/workflows server/test/workflows server/test/integration/temporal-shadow-recovery.test.ts
git commit -m "feat: run shadow evaluation through Temporal"
```

---

### Task 9: Read-only control-plane API and ordered event stream

**Files:**
- Create: `server/src/http/app.ts`
- Create: `server/src/http/server.ts`
- Create: `server/src/http/factory-routes.ts`
- Create: `server/test/http/factory-routes.test.ts`

**Interfaces:**
- Consumes: `FactoryStore` read methods only.
- Produces: `GET /health`, `GET /v1/factory/snapshot`, `GET /v1/factory/decisions/:id`, and `GET /v1/events?after=<sequence>`.

- [x] **Step 1: Write failing injected-route tests**

```ts
const response = await app.inject({ method: "GET", url: "/v1/factory/snapshot" });
expect(response.statusCode).toBe(200);
expect(response.json()).toMatchObject({ mode: "shadow", authority: "read_only" });

const events = await app.inject({ method: "GET", url: "/v1/events?after=4" });
expect(events.json().events.every((event: { sequence: number }) => event.sequence > 4)).toBe(true);
```

Assert that no POST, PUT, PATCH, or DELETE route is registered under `/v1/factory`.

- [x] **Step 2: Run and verify failure**

Run: `cd server && npm test -- factory-routes.test.ts`

- [x] **Step 3: Implement safe response DTOs**

Return issue identifier and title, but exclude descriptions, tokens, raw adapter errors, environment variables, and internal filesystem paths. A snapshot includes `generatedAt`, `lastSequence`, candidates, admission outcome, overlap findings, hypothetical slot, and evidence digest.

- [x] **Step 4: Run checks and commit**

Run: `cd server && npm test -- factory-routes.test.ts && npm run typecheck && npm run build`

Commit:

```bash
git add server/src/http server/test/http
git commit -m "feat: expose read-only factory shadow state"
```

---

### Task 10: Foundation acceptance, documentation, and clean handoff

**Files:**
- Create: `server/test/acceptance/factory-foundation.acceptance.test.ts`
- Create: `server/.env.example`
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-08-16-filecopia-factory-foundation.md`

**Interfaces:**
- Consumes: complete shadow service, fixed Linear fixture, PostgreSQL, Temporal, and HTTP API.
- Produces: one reproducible foundation acceptance command and recorded evidence.

- [x] **Step 1: Write the acceptance test**

Use five fixed in-scope candidates (three safe, one dependency-blocked, and
one `UNKNOWN` policy result), plus an out-of-scope fixture returned by the
fake. Record every candidate request and prove each uses the exact configured
FileCopia team/project; the out-of-scope issue must open no episode or
decision. Run the Temporal workflow twice with the same workflow/admission
inputs and assert:

```ts
expect(snapshot.mode).toBe("shadow");
expect(snapshot.authority).toBe("read_only");
expect(snapshot.decisions.filter((x) => x.disposition === "would_dispatch")).toHaveLength(3);
expect(snapshot.decisions.filter((x) => x.disposition === "held")).toHaveLength(2);
expect(new Set(snapshot.decisions.map((x) => x.admissionKeyDigest)).size).toBe(5);
expect("execute" in fakeLinear).toBe(false);
expect("github" in shadowFactory).toBe(false);
expect("runner" in shadowFactory).toBe(false);
```

- [x] **Step 2: Run the validated server suite**

```bash
cd server
npm test
npm run test:integration
npm run typecheck
npm run build
```

`npm ci` — **NOT RUN**. The exact lockfile dependencies were already present;
this was not represented as a green verification result.

`npm run migrate` — **NOT RUN**. It has no default target and now fails before
connection without an explicit `DATABASE_URL`; non-test targets also need the
exact opt-in. Each PostgreSQL test instead creates, migrates, resets, and
removes its own guarded disposable database.

Expected: the recorded unit, contract, integration, recovery, and acceptance
commands PASS; the two commands above remain explicitly NOT RUN.

- [x] **Step 3: Prove the existing Swift client still passes**

Run from repository root:

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

Expected: the existing committed Swift suite passes unchanged.

- [x] **Step 4: Document operation and non-authority**

Add exact local startup commands, required environment names, the read-only endpoints, and a prominent statement that this phase cannot mutate Linear or GitHub or dispatch a runner. `.env.example` contains names and safe local defaults only, never credentials.

- [x] **Step 5: Self-audit the implemented phase**

Run:

```bash
rg -n "LINEAR_API_KEY|Authorization:|Bearer " server --glob '!package-lock.json'
rg -n "POST|PUT|PATCH|DELETE" server/src/http
git diff --check
git status --short
```

Expected: no secret value, no factory mutation route, no whitespace errors, and only intended files before commit.

- [x] **Step 6: Record evidence and commit**

Update this plan's acceptance section with exact test counts, Temporal recovery result, and any residual `UNKNOWN`. Do not mark live Linear, runner, PR, canary, or capacity-three activation as complete.

```bash
git add README.md server docs/superpowers/plans/2026-08-16-filecopia-factory-foundation.md
git commit -m "test: verify factory shadow foundation"
```

### Task 10 acceptance evidence (2026-08-16)

- `npm run test:acceptance` passed: one end-to-end proof used five fixed
  FileCopia candidates, two identical Temporal executions, a disposable
  `agentos_test_*` database, and the injected read-only HTTP API. It recorded
  three `would_dispatch` and two held decisions, five distinct opaque
  admission-key digests, exact FileCopia candidate requests, no eligible
  out-of-scope episode, and no `execute`, GitHub, or runner capability.
- `npm test` passed: 12 files / 72 tests. `npm run test:integration` passed:
  3 files / 12 tests, including PostgreSQL canonical persistence, restart
  recovery (one terminal result and one canonical decision event after a
  worker stop/restart), and the acceptance proof. The integration config runs
  serially because the intentionally fixed local Temporal queue must not let
  concurrent proof workers service each other's activities.
- `npm run typecheck` and `npm run build` passed. The existing client
  regression, `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift
  test`, passed 123 Swift Testing cases in 15 suites and one XCTest performance
  case.
- **Historical pre-Task-13 evidence:** `npm ci` was **NOT RUN**, because the
  pinned dependencies were already present. The then-unqualified `npm run
  migrate` was also **NOT RUN** because it would have targeted `agentos`.
  This statement is superseded by Task 13 Fix Round 1: the current CLI has no
  default target and rejects missing `DATABASE_URL` before connection; it still
  requires the exact non-test opt-in for any application database. All database
  tests instead invoke the guarded helper, which creates and removes a fresh
  `agentos_test_*` database and refuses non-local or non-isolated targets.
- Residual `UNKNOWN` remains fail-closed and represented by a held decision.
  Live Linear authority, a worker host, runner dispatch, GitHub/PR mutation,
  canary activation, capacity activation, merge, deployment, and Done remain
  unimplemented and unapproved.

## Completion gate

This foundation is complete only when PostgreSQL and Temporal recovery tests pass, the read-only API reports deterministic shadow decisions, no external mutation capability exists in the dependency graph or HTTP routes, the existing Swift suite remains green, and the repository records exact acceptance evidence.

Completion authorizes writing the separate live-claim implementation plan. It does not authorize Linear assignment or comments, agent dispatch, repository mutation, GitHub publication, canary activation, or production operation.

---

### Task 13: Final transactional and operational remediation (2026-08-16)

- [x] Replace non-transactional event sequence allocation with the dedicated
  `control_plane_event_cursor_metadata` row updated in the event transaction;
  migration `004` safely initializes it from existing committed maximum
  sequence plus one.
- [x] Add the namespaced `agentos_factory_metadata.migration_ledger`, ordered
  checksum-verified transactional migration application, repeat no-op,
  checksum fail-closed behavior, and reviewed legacy-backfill requirement.
- [x] Prove rollback cursor reuse, concurrent committed event contiguity,
  cursor reconnect semantics, migration runner behavior, and fixed-length
  opaque event aggregate IDs using guarded test databases only.
- [x] Add the dedicated shadow runbook and README link; preserve the incident
  audit and make the no-claim/no-runner/no-PR/no-merge/no-deploy/no-production/
  no-Done boundary explicit.

Validation evidence and exact NOT RUN commands are recorded in
`.superpowers/sdd/2026-08-16-filecopia-factory-foundation/task-13-report.md`.
**NOT RUN:** `npm ci` (dependencies were already present); `npm run migrate`
against any application target (it requires explicit URL plus non-test opt-in);
any Linear claim or mutation, runner start, PR/merge, deployment, production
operation, or Done transition. These remain outside the approved Phase 1
authority.

### Task 13 Fix Round 1 (2026-08-16)

- [x] Require an explicit `DATABASE_URL` before the migration CLI constructs a
  pool. Only guarded `agentos_test_*` targets proceed directly; every other
  target additionally requires the exact
  `AGENTOS_FACTORY_MIGRATION_NON_TEST_OPT_IN=I_UNDERSTAND_THIS_IS_A_NON_TEST_DATABASE`
  acknowledgement.
- [x] Add pre-connection CLI tests and a real store append-path rollback
  regression that forces event insertion failure after cursor allocation.
- [x] Reconcile completed Phase 1 task checkboxes. Live migration execution,
  provider mutation, runner, PR, merge, deploy, production, capacity
  activation, and Done remain NOT RUN/deferred/UNKNOWN.
