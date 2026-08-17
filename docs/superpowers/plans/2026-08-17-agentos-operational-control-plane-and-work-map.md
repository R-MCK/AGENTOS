# AgentOS Operational Control Plane and Work Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn AgentOS into a truthful read-only control plane for canonical FileCopia shadow tickets and replace the Tauri Work Map placeholder with a complete, bounded, accessible graph experience that can accept future operational records without inventing them.

**Architecture:** One server-owned `agentos.control-plane` V1 snapshot projects a coherent repeatable-read view into both ticket surfaces and a typed Work Map. The current projector emits only canonical shadow tickets and explicitly marks runs, attempts, evidence, artifacts, runners, and human-input records unavailable; future operational variants exist in the closed contract but may be emitted only after their canonical tables exist. The Tauri client validates every payload at runtime and consumes it through a repository seam with two real adapters: an explicit repository-fixture adapter now and a future authenticated transport adapter; this plan deliberately leaves network activation closed because loopback is not authentication.

**Tech Stack:** Node.js 22.22.3, TypeScript 7.0.2 server, Fastify 5.12.0, PostgreSQL, Zod 4.4.3, React 19.2.8, TypeScript 6.0.3 UI, Vite 8.2.1, Vitest 4.1.10, Tauri 2.11.x, Rust 1.77.2+, Canvas plus semantic HTML controls, Swift 6/SwiftUI as the semantic reference

## Global Constraints

- AgentOS remains read-only: no Linear or GitHub mutation, ticket claim, dispatch, runner action, approval, retry, merge, deployment, provider/IAM change, production activation, signing, notarization, updater, or default-client cutover.
- A shadow `would_dispatch` decision is hypothetical. It must render only as `shadow_would_dispatch`, never as queued, running, validating, PR-ready, completed, or evidence that a runner exists.
- For `factory_shadow` and `factory_shadow_fixture`, normal lifecycle stages (`observed` through `lost`) may appear only when backed by canonical durable task/run records; this plan adds no such records and the current projector must never emit those stages. The visibly synthetic `work_map_budget_fixture` may exercise them only with `fixture_only` availability.
- `PASS`, `FAIL`, and `UNKNOWN` remain distinct. `UNKNOWN` never advances a gate, becomes green, or contributes to a success count.
- Zero means the source proved zero. Unimplemented or unobserved dimensions use `null` counters and explicit availability values, never a fabricated zero.
- Live/shadow transport remains read-only and disabled by default. The exact opt-in value `unsafe_loopback_dev` is for local contract inspection only and is not authentication or Tauri activation.
- The Tauri production CSP remains `connect-src 'self'`; native capability permissions remain empty; UI source and built assets remain free of `fetch`, `invoke`, `XMLHttpRequest`, `WebSocket`, and `/v1/` transport markers.
- The default Tauri repository is `factory_shadow_fixture`; the separate `work_map_budget_fixture` is acceptance-only. Both are visibly labelled fixture data and have no production authority.
- Preserve the existing deterministic preview as an explicit fallback/development mode. Do not silently fall back from a malformed or failed live source to fixture data.
- Server responses are allow-listed by construction: no raw Linear IDs, descriptions, acceptance criteria, prompts, logs, credentials, tokens, private keys, worktree paths, arbitrary event payloads, or unreviewed URLs.
- Snapshot text fields are single-line and at most 500 characters; opaque identifiers and digests are lowercase SHA-256 hex; event pages contain at most 250 events.
- Runtime validation is strict: wrong schema/version, extra fields, invalid dates/digests, unsafe integers, unknown discriminants, oversized arrays/text, dangling edges, and duplicate IDs fail closed.
- Graph recovery preserves the last confirmed snapshot, rejects duplicate/gapped/invalid event progress, reloads after a contiguous invalidation page, and never replaces confirmed state with an older cursor.
- Source graph payloads are bounded to 1,000 nodes and 2,000 edges; every rendered projection is hard-capped at 250 nodes and 500 edges.
- The deterministic acceptance fixture must render exactly 250 nodes and 500 edges after projection, not merely before projection.
- Work Map is presentation-only. Selection, inspect, focus, search, filters, pan, zoom, drag, pin, follow, and reset never write canonical workflow state.
- Persist only filters, per-scene viewport, and pins in local storage. Never persist canonical tickets, graph snapshots, events, evidence, or transport credentials.
- Pointer movement must cross 8 CSS pixels before drag begins. Zoom is clamped to `0.35...2.5`. Screen deltas convert to scene coordinates exactly once. Release projection is capped at 240 scene points.
- Settling uses a critically damped spring with damping ratio `1.0` and response `0.35` seconds. Reduced Motion performs immediate placement and no spring/reposition animation.
- Every status and relationship combines colour with text, icon, border, or line pattern. Canvas edges are non-interactive and accessibility-hidden; every visible node is a semantic focusable button.
- Browser acceptance covers exact `1280x800` and `390x844` viewports. Packaged Tauri acceptance covers direct pointer, keyboard, accessibility-tree, stale/recovery, and reduced-motion behavior.
- Performance evidence requires a fresh packaged-Tauri run of the exact 250-node/500-edge fixture: average at least 55 FPS during continuous pan and drag, and visible press feedback beginning within 100 ms. Projection/layout benchmarks are not substitutes.
- Every acceptance report records each gate as `PASS`, `FAIL`, or `UNKNOWN`, including exact dimensions, fixture identity, command, commit, and reason. No inferred evidence is promoted to PASS.
- Existing `/v1/factory/*` endpoints remain compatibility routes. No task changes the SwiftUI default app, SwiftUI source semantics, or rollback bundle.

---

## Binding architecture decisions

### One coherent V1 read model

The deep module is `ControlPlaneProjector.project(source): ControlPlaneSnapshotV1`. Its interface hides canonical joins, redaction, stable IDs, availability rules, counters, and graph construction. HTTP and tests call this interface; views never reconstruct truth from unrelated records.

```ts
export type ControlPlaneSnapshotV1 = Readonly<{
  schema: "agentos.control-plane";
  version: 1;
  source: {
    kind: "factory_shadow" | "factory_shadow_fixture" | "work_map_budget_fixture";
    scope: "filecopia";
    authority: "read_only";
  };
  availability: {
    ticketStages: "shadow_only";
    operationalRuns: "not_implemented" | "fixture_only";
    attempts: "not_implemented" | "fixture_only";
    evidence: "not_implemented" | "fixture_only";
    artifacts: "not_implemented" | "fixture_only";
    runners: "not_observed" | "fixture_only";
    humanInput: "not_implemented" | "fixture_only";
    mutations: "disabled";
  };
  freshness: {
    generatedAt: string;
    sourceObservedAt: string | null;
    complete: boolean;
    reason: null | "no_source_poll" | "poll_incomplete" | "canonical_join_incomplete";
  };
  cursor: { sequence: number; snapshotID: string };
  counters: {
    shadowCandidates: number;
    shadowHeld: number;
    shadowNeedsAttention: number;
    activeTasks: null;
    readyForHuman: null;
    onlineRunners: null;
  };
  tickets: readonly ShadowTicketV1[];
  inboxItems: readonly ShadowBlockerV1[];
  projects: readonly ControlPlaneProjectV1[];
  runners: { availability: "not_observed"; items: readonly [] };
  workMap: WorkMapSnapshotV1;
}>;

export type ShadowTicketStage =
  | "shadow_would_dispatch"
  | "shadow_held"
  | "shadow_needs_attention";
```

`WorkMapNodeV1` is a discriminated union, not a metadata bag. It includes `project`, `shadow_ticket`, `task_run`, `agent_attempt`, `gate`, `artifact`, `runner`, and `human_input`; `history_group` and `overflow_group` are client-projection-only. The current server projector may emit only `project` and `shadow_ticket`. A `shadow_ticket` contains the exact shadow stage and bounded admission findings. It is not a `task_run`.

### V1 events invalidate; they do not manufacture graph mutations

The current canonical event log lacks graph-shaped task/run events. V1 therefore exposes a strict ordered invalidation event rather than pretending a generic event is a node mutation:

```ts
export type ControlPlaneEventV1 = Readonly<{
  sequence: number;
  occurredAt: string;
  kind: "projection_invalidated";
}>;
```

The client validates a contiguous page, advances no displayed projection from the event payload, enters `reconciling`, and reloads one coherent snapshot. Duplicate/old events are ignored. A gap, unknown schema, invalid payload, or a refreshed snapshot behind the confirmed event cursor freezes the last confirmed state and reports stale/reconnect-required. A future contract version may add typed node mutations after canonical operational records exist.

### Network activation stays closed

The server contract is implemented and testable through Fastify injection. Bootstrap exposes it only when `AGENTOS_LOCAL_READ_EXPOSURE=unsafe_loopback_dev` and `HOST=127.0.0.1`; otherwise the new routes are absent. This opt-in is explicitly unauthenticated development inspection. The Tauri app does not include an HTTP adapter, network permission, token store, or CSP exception in this plan. Opening the channel requires a separate threat model and an authenticated, scope-bound local principal.

### Current value versus future operational value

- Now: canonical FileCopia shadow tickets, their true hypothetical/held/attention stage, safe findings, incomplete-poll freshness, and graph relationships derived from the canonical projection.
- Now in Tauri: the full Work Map interaction model against runtime-validated, clearly labelled repository fixtures using the same V1 contract.
- Explicitly unavailable: durable tasks/runs/attempts, runner health, evidence envelopes, artifacts/PR state, messages/approvals, live operational counters, and operational lifecycle stages.
- Future gate: add those canonical records first, then extend the projector and enable a separately authenticated transport. No UI inference substitutes for persistence.

## File structure

| Path | Responsibility |
| --- | --- |
| `server/migrations/005_factory_source_polls.sql` | Canonical complete/incomplete source-poll record and materialization link |
| `server/src/domain/control-plane-read-model.ts` | Server-owned V1 closed contract and bounds |
| `server/src/domain/source-poll-identity.ts` | Stable poll and snapshot identities |
| `server/src/control-plane/control-plane-projector.ts` | Pure canonical-source to ticket/graph projection and redaction |
| `server/src/store/factory-store.ts` | Coherent projection-source read interface |
| `server/src/store/postgres-factory-store.ts` | Transactional poll persistence and repeatable-read canonical join |
| `server/src/http/control-plane-routes.ts` | Versioned snapshot/event routes and media types |
| `ui/src/domain/control-plane-v1.ts` | Strict Zod schemas plus inferred client types |
| `ui/src/data/control-plane-fixtures.ts` | Honest shadow fixture and exact 250/500 acceptance fixture |
| `ui/src/repositories/control-plane-repository.ts` | Snapshot/event repository interface |
| `ui/src/repositories/fixture-control-plane-repository.ts` | Validating repository fixture adapter |
| `ui/src/repositories/create-control-plane-repository.ts` | Fail-closed build-mode selection between the two explicit fixtures |
| `ui/src/repositories/control-plane-session.ts` | Load/reconcile/stale state machine and cursor recovery |
| `ui/src/features/work-map/domain/*` | Pure graph reducer, projection, layout, physics, navigation, preferences |
| `ui/src/features/work-map/components/*` | Canvas edges, semantic nodes, controls, inspector, status, scenes |
| `ui/src/features/work-map/WorkMapView.tsx` | Feature root and constellation/focused-project composition |
| `ui/src/features/*` and `ui/src/App.tsx` | Truthful shadow stage surfaces and route integration |
| `script/verify_tauri_preview.sh` | Closed-network and cross-stack policy gate |
| `docs/runbooks/tauri-preview.md` | Fixture modes, evidence commands, activation boundary, UNKNOWNs |

---

### Task 1: Persist canonical source-poll completeness

**Files:**
- Create: `server/migrations/005_factory_source_polls.sql`
- Create: `server/src/domain/source-poll-identity.ts`
- Modify: `server/src/domain/factory-records.ts`
- Modify: `server/src/store/factory-store.ts`
- Modify: `server/src/store/postgres-factory-store.ts`
- Modify: `server/src/factory/shadow-factory.ts`
- Test: `server/test/domain/source-poll-identity.test.ts`
- Test: `server/test/factory/shadow-factory.test.ts`
- Test: `server/test/integration/postgres-factory-store.test.ts`

**Interfaces:**
- Produces: `FactorySourcePoll`, `canonicalSourcePollID(input)`, `FactoryStore.recordIncompleteSourcePoll(poll)`, and complete-poll persistence inside `recordShadowEvaluation(evaluation, decisions, poll)`.
- Consumes: existing shadow evaluation identity, exact FileCopia scope, and transactional event cursor.

- [ ] **Step 1: Write failing identity and persistence tests**

```ts
expect(canonicalSourcePollID(input)).toBe(canonicalSourcePollID(structuredClone(input)));
expect(await store.latestSourcePoll()).toMatchObject({
  value: { complete: false, observedIssueCount: 1, evaluationID: null },
});
expect(await store.latestCompleteShadowEvaluation()).toBeNull();
```

Add an integration assertion that a complete `FactorySourcePoll` and its `ShadowEvaluation` commit together, while a forced decision insert failure leaves neither poll nor evaluation and reuses the rolled-back event sequence.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `cd server && npm test -- source-poll-identity.test.ts shadow-factory.test.ts && npm run test:integration -- postgres-factory-store.test.ts`

Expected: FAIL because the type, migration, and store methods do not exist.

- [ ] **Step 3: Add the closed record and migration**

```ts
export type FactorySourcePoll = Readonly<{
  id: string;
  scope: "filecopia";
  observedAt: ISOTimestamp;
  complete: boolean;
  observedIssueCount: number;
  observationSetDigest: string;
  evaluationID: ShadowEvaluationID | null;
}>;
```

`factory_source_polls` stores `id`, `observed_at`, `complete`, `evaluation_id`, `payload`, and `payload_digest`. Enforce `complete = (evaluation_id IS NOT NULL)`. Persist incomplete polls after observations and persist complete polls in the evaluation/decision transaction. Emit `factory_source_poll_recorded` without raw issue IDs.

- [ ] **Step 4: Prove behavior**

Run: `cd server && npm test -- source-poll-identity.test.ts shadow-factory.test.ts && npm run test:integration -- postgres-factory-store.test.ts && npm run typecheck`

Expected: identical polls replay idempotently; incomplete polls remain visible without decisions; complete poll/evaluation commit is atomic.

- [ ] **Step 5: Commit**

```bash
git add server/migrations/005_factory_source_polls.sql server/src/domain server/src/store server/src/factory server/test
git commit -m "feat: persist factory source poll completeness"
```

---

### Task 2: Define the server-owned V1 contract

**Files:**
- Create: `server/src/domain/control-plane-read-model.ts`
- Test: `server/test/domain/control-plane-read-model.test.ts`

**Interfaces:**
- Produces: `ControlPlaneSnapshotV1`, `ShadowTicketV1`, `WorkMapNodeV1`, `WorkMapEdgeV1`, `ControlPlaneEventPageV1`, media-type constants, and all numeric/string bounds.
- Consumes: `EvidenceOutcome` and `FactoryRunState` only as closed value unions; no store or HTTP types.

- [ ] **Step 1: Write compile-time and runtime invariant tests**

```ts
expect(CONTROL_PLANE_MEDIA_TYPE).toBe("application/vnd.agentos.control-plane+json;v=1");
expect(WORK_MAP_RENDER_BUDGET).toEqual({ maxNodes: 250, maxEdges: 500 });
expect(CONTROL_PLANE_EVENT_PAGE_LIMIT).toBe(250);
```

Add `@ts-expect-error` fixtures proving `shadow_would_dispatch` cannot be assigned to an operational `task_run` and a `shadow_ticket` cannot carry run/PR/runner fields.

- [ ] **Step 2: Run and verify RED**

Run: `cd server && npm test -- control-plane-read-model.test.ts && npm run typecheck`

- [ ] **Step 3: Implement the exact discriminated unions**

Define the envelope from **Binding architecture decisions** verbatim. `WorkMapNodeV1` variants have closed `details` objects. Operational variants include exact stage, evidence outcome, and safe identifiers but remain contract shapes only. `WorkMapEdgeV1.relationship` is one of `contains`, `executes`, `delegates_to`, `evaluates`, `produces`, `blocks`, `waits_on`, `hands_off_to`.

- [ ] **Step 4: Verify contract tests**

Run: `cd server && npm test -- control-plane-read-model.test.ts && npm run typecheck && npm run build`

- [ ] **Step 5: Commit**

```bash
git add server/src/domain/control-plane-read-model.ts server/test/domain/control-plane-read-model.test.ts
git commit -m "feat: define control plane v1 read contract"
```

---

### Task 3: Read one coherent canonical projection source

**Files:**
- Modify: `server/src/store/factory-store.ts`
- Modify: `server/src/store/postgres-factory-store.ts`
- Test: `server/test/integration/postgres-factory-store.test.ts`
- Test: `server/test/support/factory-fixtures.ts`

**Interfaces:**
- Produces: `FactoryStore.readControlPlaneSource(): Promise<ControlPlaneProjectionSource>`.
- Consumes: the latest source poll, its linked complete evaluation, ordered decisions, admission snapshots, matching observations, open episode count, and the event high-water mark.

- [ ] **Step 1: Write a failing coherent-read integration test**

```ts
const source = await store.readControlPlaneSource();
expect(source.sourcePoll?.value.evaluationID).toBe(source.evaluation?.value.id ?? null);
expect(source.rows[0]).toMatchObject({ decision: { value: { action: "would_dispatch" } } });
expect(source.asOfSequence).toBe(confirmedSequence);
```

Also force a missing observation join and assert the source preserves a typed `joinFailure` digest instead of exposing the raw issue ID.

- [ ] **Step 2: Run and verify RED**

Run: `cd server && npm run test:integration -- postgres-factory-store.test.ts`

- [ ] **Step 3: Implement the repeatable-read join**

Use one `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` transaction. Read the latest poll, linked evaluation, ordered decisions, admission snapshots, observations, open count, and maximum committed event sequence. Return rows in evaluation position order; do not call existing public store methods from inside the transaction.

- [ ] **Step 4: Verify concurrency and rollback cases**

Run: `cd server && npm run test:integration -- postgres-factory-store.test.ts && npm run typecheck`

Expected: concurrent append is either entirely before or entirely after the read boundary; no row mixes cursors or evaluations.

- [ ] **Step 5: Commit**

```bash
git add server/src/store server/test/integration/postgres-factory-store.test.ts server/test/support/factory-fixtures.ts
git commit -m "feat: read coherent control plane projection source"
```

---

### Task 4: Project truthful ticket stages and the current Work Map

**Files:**
- Create: `server/src/control-plane/control-plane-projector.ts`
- Test: `server/test/control-plane/control-plane-projector.test.ts`

**Interfaces:**
- Produces: `ControlPlaneProjector.project(source, generatedAt): ControlPlaneSnapshotV1`.
- Consumes: `ControlPlaneProjectionSource` from Task 3 and the contract from Task 2.

- [ ] **Step 1: Write failing projection tests**

```ts
expect(snapshot.tickets.map((ticket) => ticket.stage)).toEqual([
  "shadow_would_dispatch", "shadow_held", "shadow_needs_attention",
]);
expect(snapshot.counters).toMatchObject({ activeTasks: null, readyForHuman: null, onlineRunners: null });
expect(new Set(snapshot.workMap.nodes.map((node) => node.kind))).toEqual(new Set(["project", "shadow_ticket"]));
expect(JSON.stringify(snapshot)).not.toMatch(/description|acceptanceCriteria|worktree|token|PRIVATE/);
```

Add cases for no poll, incomplete latest poll retaining the prior complete projection, a missing join, duplicate IDs, `UNKNOWN`, deterministic ordering, opaque stable IDs, and canonical dependency edges only when both endpoints are present.

- [ ] **Step 2: Run and verify RED**

Run: `cd server && npm test -- control-plane-projector.test.ts`

- [ ] **Step 3: Implement the pure projector**

Map actions exactly: `would_dispatch -> shadow_would_dispatch`, `hold -> shadow_held`, `needs_attention -> shadow_needs_attention`. Create one allow-listed FileCopia project node, one `contains` edge per safe ticket, and only canonical dependency edges. Derive blocker inbox items only from held/attention findings; never emit approval/question/resolved items. Compute `snapshotID` as SHA-256 over schema/version, poll/evaluation digests, ordered safe row digests, and `asOfSequence`.

- [ ] **Step 4: Verify deterministic and redaction gates**

Run: `cd server && npm test -- control-plane-projector.test.ts && npm run typecheck && npm run build`

- [ ] **Step 5: Commit**

```bash
git add server/src/control-plane server/test/control-plane
git commit -m "feat: project truthful shadow control plane state"
```

---

### Task 5: Add disabled-by-default snapshot and event routes

**Files:**
- Create: `server/src/http/control-plane-routes.ts`
- Modify: `server/src/http/app.ts`
- Modify: `server/src/http/server.ts`
- Modify: `server/src/config.ts`
- Test: `server/test/http/control-plane-routes.test.ts`
- Test: `server/test/config.test.ts`

**Interfaces:**
- Produces: `GET /v1/control-plane/snapshot` and `GET /v1/control-plane/events?after=N&limit=M` only when exposure is enabled.
- Consumes: `FactoryStore.readControlPlaneSource()`, `ControlPlaneProjector`, and generic ordered canonical events.

- [ ] **Step 1: Write failing route and activation tests**

```ts
expect(createApp({ store, exposeControlPlane: false }).hasRoute({ method: "GET", url: "/v1/control-plane/snapshot" })).toBe(false);
expect(() => loadConfig({ ...base, AGENTOS_LOCAL_READ_EXPOSURE: "unsafe_loopback_dev", HOST: "0.0.0.0" })).toThrow(/127\.0\.0\.1/);
expect(response.headers["content-type"]).toContain("application/vnd.agentos.control-plane+json;v=1");
expect(response.headers["cache-control"]).toBe("no-store");
```

Test GET-only routing, 1–250 event bounds, strictly greater ordered sequences, duplicate filtering, gap flags, opaque/no payload events, 406 on an explicit unsupported vendor version, response-size bounds, and compatibility of `/v1/factory/*`.

- [ ] **Step 2: Run and verify RED**

Run: `cd server && npm test -- control-plane-routes.test.ts config.test.ts`

- [ ] **Step 3: Implement the local-development read channel**

Map every committed canonical event to `{sequence, occurredAt, kind:"projection_invalidated"}`. Set `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and the vendor media type. Do not install CORS, auth claims, mutation methods, or event payload pass-through. Bootstrap registers routes only for the exact opt-in and exact loopback host.

- [ ] **Step 4: Verify security-facing route behavior**

Run: `cd server && npm test -- control-plane-routes.test.ts factory-routes.test.ts config.test.ts && npm run typecheck && npm run build`

- [ ] **Step 5: Commit**

```bash
git add server/src/http server/src/config.ts server/test/http/control-plane-routes.test.ts server/test/config.test.ts
git commit -m "feat: expose gated control plane read model"
```

---

### Task 6: Add strict client validation and cross-stack fixtures

**Files:**
- Modify: `ui/package.json`
- Modify: `ui/package-lock.json`
- Create: `ui/src/domain/control-plane-v1.ts`
- Create: `ui/src/data/control-plane-fixtures.ts`
- Create: `server/test/fixtures/control-plane-v1.shadow.json`
- Test: `ui/src/domain/control-plane-v1.test.ts`
- Test: `server/test/http/control-plane-contract-fixture.test.ts`

**Interfaces:**
- Produces: `parseControlPlaneSnapshot(input)`, `parseControlPlaneEventPage(input)`, `createShadowControlPlaneFixture()`, and `createWorkMapBudgetFixture()`.
- Consumes: the exact Task 2 property names and bounds.

- [ ] **Step 1: Add Zod 4.4.3 and failing parser tests**

```ts
expect(parseControlPlaneSnapshot(golden).schema).toBe("agentos.control-plane");
expect(() => parseControlPlaneSnapshot({ ...golden, version: 2 })).toThrow();
expect(() => parseControlPlaneSnapshot({ ...golden, secret: "leak" })).toThrow();
expect(() => parseControlPlaneSnapshot(danglingEdgeFixture)).toThrow();
```

Reject non-ISO timestamps, non-safe sequences, non-hex digests, duplicate IDs, unknown node/event kinds, overlong strings, more than 1,000/2,000 source graph records, and any operational node while availability is `not_implemented`.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- control-plane-v1.test.ts`

- [ ] **Step 3: Implement strict schemas and fixtures**

Use `.strict()` at every object level. The normal fixture contains only FileCopia project/shadow-ticket data and visibly identifies `factory_shadow_fixture`. The budget fixture identifies `work_map_budget_fixture`, sets each synthetic operational availability to `fixture_only`, is deterministic, may exercise every node kind because it is explicitly synthetic, and contains enough source data for projection to produce exactly 250 nodes/500 edges. Cross-object refinements forbid `fixture_only` on either non-budget source kind.

- [ ] **Step 4: Prove both stacks accept the same golden snapshot**

Run: `cd server && npm test -- control-plane-contract-fixture.test.ts && cd ../ui && npm test -- control-plane-v1.test.ts && npm run typecheck`

- [ ] **Step 5: Commit**

```bash
git add ui/package.json ui/package-lock.json ui/src/domain ui/src/data server/test/fixtures server/test/http/control-plane-contract-fixture.test.ts
git commit -m "feat: validate control plane v1 fixtures"
```

---

### Task 7: Build the repository and recovery state machine

**Files:**
- Modify: `ui/src/repositories/control-centre-repository.ts`
- Replace: `ui/src/repositories/preview-control-centre-repository.ts`
- Create: `ui/src/repositories/fixture-control-plane-repository.ts`
- Create: `ui/src/repositories/create-control-plane-repository.ts`
- Create: `ui/src/repositories/control-plane-session.ts`
- Create: `ui/src/vite-env.d.ts`
- Test: `ui/src/repositories/fixture-control-plane-repository.test.ts`
- Test: `ui/src/repositories/create-control-plane-repository.test.ts`
- Test: `ui/src/repositories/control-plane-session.test.ts`

**Interfaces:**
- Produces: `ControlPlaneRepository.loadSnapshot(signal)`, `ControlPlaneRepository.events(after, signal)`, `createControlPlaneRepository(mode)`, and `ControlPlaneSession` states `loading | loaded | reconciling | stale | failed`.
- Consumes: validated snapshots/event pages from Task 6.

- [ ] **Step 1: Write failing recovery tests**

```ts
expect(applyEventPage(confirmed, duplicatePage).confirmedSequence).toBe(42);
expect(applyEventPage(confirmed, gapPage)).toMatchObject({ status: "reconciling", reconnectRequired: true });
expect(afterDisconnect).toMatchObject({ status: "stale", snapshot: confirmed.snapshot });
expect(firstLoadFailure).toMatchObject({ status: "failed", snapshot: null });
```

Cover cancellation, unknown/invalid event rejection, one reload per contiguous invalidation page, refusing a refreshed snapshot behind the invalidation cursor, preserving last-confirmed state, and never substituting fixture data after a repository error.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- fixture-control-plane-repository.test.ts control-plane-session.test.ts`

- [ ] **Step 3: Implement the deep session module**

The fixture adapter parses raw JSON before returning. `ControlPlaneSession` owns the cursor and recovery loop; React sees immutable state and `load/retry/dispose`, not transport details. Remove `createLocalDraft` from the repository interface and remove all clone logic that reconstructs the old fixture model.

`createControlPlaneRepository(import.meta.env.VITE_AGENTOS_FIXTURE_MODE ?? "factory_shadow")` accepts only `factory_shadow` and `work_map_budget`; an unknown value throws before rendering. This is an explicit fixture selector, never an error fallback. Declare the two-value environment type in `ui/src/vite-env.d.ts`.

- [ ] **Step 4: Verify repository behavior**

Run: `cd ui && npm test -- fixture-control-plane-repository.test.ts create-control-plane-repository.test.ts control-plane-session.test.ts && npm run typecheck`

- [ ] **Step 5: Commit**

```bash
git add ui/src/repositories
git commit -m "feat: recover validated control plane snapshots"
```

---

### Task 8: Port graph filtering, aggregation, and hard budgets

**Files:**
- Create: `ui/src/features/work-map/domain/graph.ts`
- Create: `ui/src/features/work-map/domain/projection.ts`
- Test: `ui/src/features/work-map/domain/projection.test.ts`

**Interfaces:**
- Produces: `projectWorkMap(snapshot, filter, expansion, now, budget)`, `DEFAULT_WORK_MAP_FILTER`, and `DEFAULT_RENDER_BUDGET`.
- Consumes: validated `WorkMapSnapshotV1`; no React or storage.

- [ ] **Step 1: Write failing semantic-parity tests**

Port the native assertions for stable sorting, ancestor retention, live/24h/7d/30d/all ranges, query/status/kind/project/task/agent/runner/gate intersections, no orphan edges, deterministic history grouping, overflow provenance, and exact hard limits. Ordered server invalidations remain owned by Task 7; do not add unused graph-mutation events to V1.

```ts
const projected = projectWorkMap(budgetFixture.workMap, filter, expansion, now, { maxNodes: 250, maxEdges: 500 });
expect(projected.nodes).toHaveLength(250);
expect(projected.edges).toHaveLength(500);
expect(projected.edges.every((edge) => projected.nodeIDs.has(edge.sourceID) && projected.nodeIDs.has(edge.targetID))).toBe(true);
```

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- projection.test.ts`

- [ ] **Step 3: Implement the pure projection**

Collapse oldest completed operational subgraphs first, never shadow held/attention or live/blocking/waiting nodes. Create deterministic client-only `history_group` then `overflow_group` nodes with member/edge provenance. Search only identifier/title safe fields. Expansion and focus still obey 250/500.

- [ ] **Step 4: Verify deterministic budget behavior**

Run: `cd ui && npm test -- projection.test.ts && npm run typecheck`

- [ ] **Step 5: Commit**

```bash
git add ui/src/features/work-map/domain
git commit -m "feat: project bounded work map graphs"
```

---

### Task 9: Port layout, physics, keyboard navigation, and preferences

**Files:**
- Create: `ui/src/features/work-map/domain/geometry.ts`
- Create: `ui/src/features/work-map/domain/layout.ts`
- Create: `ui/src/features/work-map/domain/physics.ts`
- Create: `ui/src/features/work-map/domain/navigation.ts`
- Create: `ui/src/features/work-map/domain/preferences.ts`
- Test: `ui/src/features/work-map/domain/layout.test.ts`
- Test: `ui/src/features/work-map/domain/physics.test.ts`
- Test: `ui/src/features/work-map/domain/navigation.test.ts`
- Test: `ui/src/features/work-map/domain/preferences.test.ts`

**Interfaces:**
- Produces: deterministic constellation/project layouts, viewport transforms, bounded drag resolution, nearest-connected keyboard navigation, and safe presentation preference storage.
- Consumes: Task 8 projection only.

- [ ] **Step 1: Write failing parity and repair tests**

Assert project ring placement; task roots at `x=-420`, attempts before gates, gates at `x=280`, artifacts/human input at `x=520`; pin precedence; no lane overlap; `0.35...2.5` pointer-anchored zoom; 8-pixel drag threshold; one screen-to-scene conversion; connected unpinned neighbor yielding capped at 24 points; 240-point release cap; non-finite rejection; stable-ID keyboard tie-break; malformed preference reset.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- layout.test.ts physics.test.ts navigation.test.ts preferences.test.ts`

- [ ] **Step 3: Implement the transport-neutral algorithms**

```ts
export const WORK_MAP_MOTION = {
  dragThreshold: 8,
  minScale: 0.35,
  maxScale: 2.5,
  neighbourMaximumStep: 24,
  maximumReleaseProjection: 240,
  springResponseSeconds: 0.35,
  springDampingRatio: 1,
} as const;
```

Use pointer client coordinates as the only gesture input. Store keys are versioned and contain only filter, constellation/project viewports, and pins. Invalid or foreign keys produce defaults without throwing.

- [ ] **Step 4: Verify pure modules**

Run: `cd ui && npm test -- layout.test.ts physics.test.ts navigation.test.ts preferences.test.ts && npm run typecheck`

- [ ] **Step 5: Commit**

```bash
git add ui/src/features/work-map/domain
git commit -m "feat: add work map layout and interaction model"
```

---

### Task 10: Build the Work Map controller and recovery presentation

**Files:**
- Create: `ui/src/features/work-map/use-work-map-controller.ts`
- Create: `ui/src/features/work-map/use-work-map-controller.test.tsx`

**Interfaces:**
- Produces: one controller for scene, selection, focus stack, aggregate expansion, filters, viewport, pins, follow, layout checkpoints, and repository freshness.
- Consumes: `ControlPlaneSession`, Tasks 8–9 pure modules, and browser media preferences.

- [ ] **Step 1: Write failing controller tests**

Test initial constellation, project focus, local focus, aggregate expansion, Escape order (`follow -> local focus -> aggregate -> project`), selection removal repair, surviving pin/position preservation, manual pan/zoom stopping follow, stale projection preservation, non-finite layout pause, reset recovery, and immediate Reduced Motion updates.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- use-work-map-controller.test.tsx`

- [ ] **Step 3: Implement the controller**

Keep canonical snapshot/event state inside `ControlPlaneSession`; controller state is presentation-only. Use `matchMedia('(prefers-reduced-motion: reduce)')`, `prefers-contrast`, and `prefers-reduced-transparency` where supported, with conservative fallbacks. Never expose raw parser/network errors; map them to bounded status codes/copy.

- [ ] **Step 4: Verify controller behavior**

Run: `cd ui && npm test -- use-work-map-controller.test.tsx && npm run typecheck`

- [ ] **Step 5: Commit**

```bash
git add ui/src/features/work-map/use-work-map-controller.ts ui/src/features/work-map/use-work-map-controller.test.tsx
git commit -m "feat: coordinate work map presentation state"
```

---

### Task 11: Render constellation, focused graph, inspector, and states

**Files:**
- Create: `ui/src/features/work-map/WorkMapView.tsx`
- Create: `ui/src/features/work-map/work-map.css`
- Create: `ui/src/features/work-map/components/WorkMapCanvas.tsx`
- Create: `ui/src/features/work-map/components/WorkMapNodeButton.tsx`
- Create: `ui/src/features/work-map/components/WorkMapControls.tsx`
- Create: `ui/src/features/work-map/components/WorkMapInspector.tsx`
- Create: `ui/src/features/work-map/components/WorkMapStatus.tsx`
- Create: `ui/src/features/work-map/components/ProjectConstellation.tsx`
- Create: `ui/src/features/work-map/components/FocusedProjectGraph.tsx`
- Test: `ui/src/features/work-map/WorkMapView.test.tsx`

**Interfaces:**
- Produces: the first non-placeholder Tauri Work Map surface.
- Consumes: Task 10 controller only; child views do not access repositories.

- [ ] **Step 1: Write failing rendered tests**

Assert a project constellation, project focus, ticket stage text, `UNKNOWN` attention treatment, inspector incoming/outgoing text, filters/search/clear, loading/empty/stale/reconciling/layout-paused/retry states, aggregate breadcrumb, canvas accessibility-hidden, and node buttons with type/title/status/project accessible names.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- WorkMapView.test.tsx`

- [ ] **Step 3: Implement semantic HTML over Canvas**

Canvas draws grid, patterned directional edges, and arrowheads with `pointer-events:none`. Absolutely positioned `<button>` nodes render above it. Use icons/text/borders in addition to colour. The inspector shows only closed typed fields; restricted nodes show a bounded safe summary. At narrow width the inspector becomes an in-flow/drawer region without covering controls.

- [ ] **Step 4: Verify rendering and lint**

Run: `cd ui && npm test -- WorkMapView.test.tsx && npm run typecheck && npm run lint`

- [ ] **Step 5: Commit**

```bash
git add ui/src/features/work-map
git commit -m "feat: render the Tauri work map"
```

---

### Task 12: Complete pointer, keyboard, and accessibility interaction parity

**Files:**
- Modify: `ui/src/features/work-map/components/WorkMapNodeButton.tsx`
- Modify: `ui/src/features/work-map/components/ProjectConstellation.tsx`
- Modify: `ui/src/features/work-map/components/FocusedProjectGraph.tsx`
- Modify: `ui/src/features/work-map/components/WorkMapControls.tsx`
- Modify: `ui/src/features/work-map/WorkMapView.test.tsx`
- Test: `ui/src/features/work-map/work-map-interactions.test.tsx`

**Interfaces:**
- Produces: complete select/inspect/focus/pan/zoom/drag/pin/follow/reset and keyboard behavior.
- Consumes: Task 9 gesture math and Task 10 intents.

- [ ] **Step 1: Write failing interaction tests**

Cover click select; double-click and Space focus; Return inspect; context Inspect/Focus/Pin; exact Escape unwind; background pan; wheel/toolbar zoom anchored at pointer; recenter; 8-pixel threshold; 1:1 drag at scale; no click after drag; pin/unpin; confirmed reset dialog; arrow navigation to nearest connected node; Tab order; manual navigation stopping follow; reduced-motion immediate settle; visible focus; non-colour edge/status cues.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- work-map-interactions.test.tsx WorkMapView.test.tsx`

- [ ] **Step 3: Implement Pointer Events and named actions**

Use pointer capture from `pointerdown` through `pointerup/cancel`; never derive movement from moving local element coordinates. Prevent browser scroll only while a handled graph gesture is active. Reset requires the existing shadcn/Base UI `Dialog`; no new bespoke modal primitive. Restore focus to the invoking node/control after close or scene unwind.

- [ ] **Step 4: Verify accessibility-focused suite**

Run: `cd ui && npm test -- work-map-interactions.test.tsx WorkMapView.test.tsx && npm run typecheck && npm run lint`

- [ ] **Step 5: Commit**

```bash
git add ui/src/features/work-map
git commit -m "feat: complete work map interaction parity"
```

---

### Task 13: Integrate truthful control-centre surfaces and remove fabricated operations

**Files:**
- Modify: `ui/src/App.tsx`
- Modify: `ui/src/App.test.tsx`
- Modify: `ui/src/components/preview-components.tsx`
- Modify: `ui/src/domain/control-plane.ts`
- Modify: `ui/src/domain/run-state.ts`
- Modify: `ui/src/domain/preview-policy.ts`
- Modify: `ui/src/features/overview/OverviewView.tsx`
- Modify: `ui/src/features/inbox/InboxView.tsx`
- Modify: `ui/src/features/tasks/TasksView.tsx`
- Modify: `ui/src/features/runners/RunnersView.tsx`
- Modify: `ui/src/features/projects/ProjectsView.tsx`
- Delete: `ui/src/data/preview-control-centre-fixture.ts`
- Delete: `ui/src/data/preview-control-centre-fixture.test.ts`
- Delete: `ui/src/repositories/preview-control-centre-repository.test.ts`
- Test: `ui/src/features/control-plane-shadow-semantics.test.tsx`

**Interfaces:**
- Produces: one app shell driven by `ControlPlaneSession`, with `WorkMapView` as the Work Map route.
- Consumes: Tasks 6–7 and 11–12.

- [ ] **Step 1: Write failing truthfulness tests**

```ts
expect(screen.getByText("Shadow candidate")).toBeInTheDocument();
expect(screen.queryByText(/running|ready for human|online runner/i)).not.toBeInTheDocument();
expect(screen.getByText(/runner state is not observed/i)).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "Work Map" })).toBeInTheDocument();
expect(screen.queryByText(/preview deferred/i)).not.toBeInTheDocument();
```

Assert nullable counters render `Unavailable`, incomplete poll freshness is prominent, inbox contains only unresolved shadow blockers, project default branch/gates remain unknown, and no New Task/draft/mutation control remains.

- [ ] **Step 2: Run and verify RED**

Run: `cd ui && npm test -- App.test.tsx control-plane-shadow-semantics.test.tsx`

- [ ] **Step 3: Integrate and delete the misleading model**

Default through `createControlPlaneRepository(import.meta.env.VITE_AGENTOS_FIXTURE_MODE ?? "factory_shadow")`. Replace fixture revision/run-state copy with source/freshness/availability copy. Delete `WorkMapDeferredNotice` and local draft creation. Keep the source label `Repository fixture — FileCopia shadow` visible in header, banner, Work Map, and footer.

- [ ] **Step 4: Run the complete frontend gate**

Run: `cd ui && npm test && npm run typecheck && npm run lint && npm run build`

- [ ] **Step 5: Commit**

```bash
git add ui/src
git commit -m "feat: surface truthful shadow control plane stages"
```

---

### Task 14: Prove the network gate remains closed

**Files:**
- Modify: `script/verify_tauri_preview.sh`
- Modify: `ui/src-tauri/tauri.conf.json`
- Modify: `ui/src-tauri/capabilities/default.json`
- Test: `server/test/integration-runner-safety.test.ts`
- Test: `ui/src/App.test.tsx`

**Interfaces:**
- Produces: a fail-closed static security gate for the implemented architecture.
- Consumes: server activation config and built UI assets.

- [ ] **Step 1: Add failing policy assertions**

The verification script must assert the exact production `connect-src 'self'`, empty permissions, no plugins/commands, no transport calls/markers in source or bundle, no embedded token/key strings, and no `ApiControlPlaneRepository`/`HttpControlPlaneTransport` implementation. Server safety tests assert all new routes are GET-only, disabled by default, and refuse non-loopback opt-in.

- [ ] **Step 2: Run the new checks against the integrated state**

Run: `./script/verify_tauri_preview.sh`

Expected: PASS with the exact closed-network configuration. Any failure is fixed by removing the new transport/capability, not by widening policy.

- [ ] **Step 3: Keep configuration intentionally unchanged**

If Task 13 did not alter CSP/capabilities, preserve their bytes and update only the verifier. If any dependency introduced a transport marker, remove the transport rather than widening CSP or permissions. Record in test names and comments that loopback opt-in is unauthenticated and not a production/security boundary.

- [ ] **Step 4: Run security and cross-stack gates**

Run: `cd server && npm test -- integration-runner-safety.test.ts control-plane-routes.test.ts && cd .. && ./script/verify_tauri_preview.sh`

- [ ] **Step 5: Commit**

```bash
git add script/verify_tauri_preview.sh ui/src-tauri server/test/integration-runner-safety.test.ts ui/src/App.test.tsx
git commit -m "test: keep Tauri control plane transport closed"
```

---

### Task 15: Browser, packaged-Tauri, performance, and final evidence

**Files:**
- Create: `ui/src/features/work-map/work-map-budget.acceptance.test.tsx`
- Create: `docs/assets/tauri-work-map-acceptance/.gitkeep`
- Modify: `docs/runbooks/tauri-preview.md`
- Modify: `README.md`

**Interfaces:**
- Produces: reproducible acceptance evidence and an exact PASS/FAIL/UNKNOWN matrix.
- Consumes: the complete server/UI implementation and existing build scripts.

- [ ] **Step 1: Add the exact deterministic acceptance test**

```ts
const result = projectWorkMap(
  createWorkMapBudgetFixture().workMap,
  DEFAULT_WORK_MAP_FILTER,
  NO_EXPANSION,
  FIXED_NOW,
  DEFAULT_RENDER_BUDGET,
);
expect(result.nodes).toHaveLength(250);
expect(result.edges).toHaveLength(500);
```

Also assert every node kind/relationship is represented in the explicitly synthetic fixture, no dangling edges exist, and the rendered DOM has 250 semantic node buttons with one non-interactive canvas.

- [ ] **Step 2: Run all automated cross-stack gates**

Run:

```bash
cd server
npm test
npm run test:integration
npm run test:acceptance
npm run typecheck
npm run build
cd ../ui
npm test
npm run typecheck
npm run lint
npm run build
cd ..
./script/verify_tauri_preview.sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  CLANG_MODULE_CACHE_PATH="$PWD/.build/clang-module-cache" \
  SWIFTPM_MODULECACHE_OVERRIDE="$PWD/.build/swiftpm-module-cache" \
  swift test --disable-sandbox -q
```

Expected: all suites pass. Swift remains a reference regression, not evidence that the React map passed.

- [ ] **Step 3: Perform browser-rendered QA**

Start the local Vite app with `VITE_AGENTOS_FIXTURE_MODE=factory_shadow npm run dev`, inspect every route at exact `1280x800` and `390x844`, and save screenshots under `docs/assets/tauri-work-map-acceptance/`. Restart with `VITE_AGENTOS_FIXTURE_MODE=work_map_budget npm run dev` for the budget fixture. Exercise select/inspect, project/local/aggregate focus and Escape, pan/zoom/recenter, drag/pin/reset/follow, search and every filter, stale/reconciling/layout-paused/retry, restricted/UNKNOWN, keyboard Tab/Arrows/Return/Space, visible focus, and narrow-width inspector behavior. Record actual viewport dimensions in the runbook.

- [ ] **Step 4: Perform packaged Tauri and performance QA**

Build the ordinary package with `VITE_AGENTOS_FIXTURE_MODE=factory_shadow ./script/build_tauri_preview.sh`, launch only the distinct `AgentOS Tauri Preview.app`, and verify the SwiftUI bundle hash remains unchanged. Then build the acceptance package with `VITE_AGENTOS_FIXTURE_MODE=work_map_budget ./script/build_tauri_preview.sh`. Directly exercise pointer, wheel, keyboard, focus restoration, context menu, reset confirmation, reduced motion, increased contrast, reduced transparency, and accessibility names/actions. On the exact 250/500 acceptance fixture, capture a continuous pan and drag sample and press-feedback timing. Mark FPS/latency PASS only with measured average `>=55 FPS` and feedback `<100 ms`; otherwise record FAIL or UNKNOWN with the measurement limitation.

- [ ] **Step 5: Document exact evidence and residual UNKNOWNs**

The runbook table must include: contract, source-poll completeness, redaction, event recovery, browser `1280x800`, browser `390x844`, packaged pointer, packaged keyboard, accessibility tree, reduced motion/contrast/transparency, exact 250/500, FPS, press latency, CSP/capabilities, Swift regression, and server/full-stack suites. Explicitly retain UNKNOWN for authenticated transport, live Tauri canonical data, operational records, signing/notarization/updater, default cutover, merge/deploy/provider/IAM/production, and any direct gate not actually observed.

- [ ] **Step 6: Final contradiction and placeholder scan**

Run:

```bash
rg -n "would_dispatch.*running|would_dispatch.*ready_for_human|fetch\s*\(|invoke\s*\(|WebSocket|XMLHttpRequest" \
  docs/superpowers/plans/2026-08-17-agentos-operational-control-plane-and-work-map.md \
  server/src ui/src ui/src-tauri script
git diff --check
git status --short
```

Expected: no placeholder or forbidden transport/mapping match, no whitespace errors, and only intended implementation/evidence files.

- [ ] **Step 7: Commit**

```bash
git add README.md docs/runbooks/tauri-preview.md docs/assets/tauri-work-map-acceptance ui/src/features/work-map/work-map-budget.acceptance.test.tsx
git commit -m "test: verify operational control plane work map"
```

---

## Acceptance matrix

| Gate | Required proof |
| --- | --- |
| Canonical truth | Complete and incomplete source polls persist; latest complete decisions remain historical; current source freshness is explicit. |
| Contract | Both stacks accept the same V1 golden payload; malformed/extra/unknown/oversized data fails closed. |
| Shadow semantics | Only `shadow_*` stages appear; `would_dispatch` never increments active/ready counts or creates a runner/run/PR. |
| Operational availability | Run/attempt/evidence/artifact/runner/human-input dimensions state `not_implemented` or `not_observed`; nullable counters render unavailable. |
| Snapshot coherence | Projection rows and cursor come from one repeatable-read boundary; stable snapshot IDs and ordering replay deterministically. |
| Event recovery | Duplicates ignored; contiguous invalidations cause one reload; gaps/invalid events freeze the last confirmed state; stale snapshot cannot advance. |
| Security | New routes disabled by default; unsafe opt-in restricted to `127.0.0.1`; no auth claim; Tauri has no transport/CSP/native capability. |
| Projection | Ancestors retained, no dangling edges, deterministic history/overflow provenance, every rendered graph `<=250/500`. |
| Exact fixture | Acceptance fixture renders exactly 250 semantic nodes and 500 canvas edges. |
| Layout/physics | Deterministic positions, pins win, task lanes do not overlap, scale `0.35...2.5`, one coordinate conversion, 240-point release cap, finite recovery. |
| Interaction | Select/inspect/focus/pan/zoom/recenter/drag/pin/follow/reset/search/filter and Escape order work with pointer and keyboard. |
| Accessibility | Semantic buttons, deterministic Tab/arrow navigation, Return/Space, named actions, visible focus, text relationship lists, non-colour cues. |
| Adaptive preferences | Reduced Motion is immediate; contrast/transparency remain legible; only presentation preferences persist. |
| Browser visual | Exact `1280x800` and `390x844` captures cover constellation, focused graph, attention/UNKNOWN, history overflow, and stale/recovery states. |
| Packaged Tauri | Direct native pointer/keyboard/accessibility checks pass without changing the SwiftUI bundle or default. |
| Performance | Fresh packaged exact-250/500 sample measures `>=55 FPS` average and `<100 ms` press feedback, or remains explicitly FAIL/UNKNOWN. |
| Regression | Server unit/integration/acceptance/type/build, frontend test/type/lint/build, Tauri locked Rust/build verification, and Swift reference tests pass. |

## Preflight contradictions, feasibility, and blockers

1. **“Operational Work Map” conflicts with the current shadow-only persistence if interpreted as live runs.** Resolution: this plan delivers a real, fully interactive operational-control visualization, but its current data truth is explicitly `factory_shadow`. It does not call shadow tickets runs. Operational node variants remain unavailable until canonical tables exist.
2. **The app must surface canonical shadow stages, but an unauthenticated loopback channel cannot be activated safely.** Resolution: the server endpoint proves canonical projection under an explicit disabled-by-default local-development gate; the packaged Tauri app uses a runtime-validated repository fixture with the same contract. Live canonical Tauri data remains blocked on a separate authenticated local-read design.
3. **The native reference models `taskRun` but current canonical records contain no task run.** Resolution: V1 adds `shadow_ticket` and ports native graph behavior, not its preview claims. The current projector is tested to emit no `task_run`, `agent_attempt`, `gate`, `artifact`, `runner`, or `human_input` node.
4. **Granular graph events cannot be derived truthfully from the existing generic event payloads.** Resolution: V1 events are ordered projection invalidations. The client reloads a coherent snapshot; typed node mutations require a later contract version backed by canonical operational events.
5. **The exact 250/500 fixture needs operational shapes that do not exist canonically.** Resolution: it is an explicitly synthetic acceptance fixture with a distinct source kind and visible label. It validates rendering/interaction only and is never counted as operational evidence.
6. **Packaged native performance and accessibility evidence cannot be guaranteed by source changes.** Resolution: implementation is feasible, but FPS, press latency, VoiceOver/accessibility-tree, and direct pointer gates remain UNKNOWN until Task 15 observes them. Automated projection timings cannot close them.
7. **No repository-level blocker prevents the plan.** Existing server store seams, V1-safe route patterns, Tauri repository injection, deterministic Swift reference algorithms, empty Tauri permissions, and restrictive CSP support the staged design. The only deliberate blocker is authenticated live Tauri transport, excluded to preserve the security gate.

## Completion boundary

This plan is complete only when the server truthfully projects canonical shadow tickets/stages, the Tauri placeholder is replaced by the full fixture-backed Work Map, cross-stack validation and recovery pass, the 250/500 hard limit is proven, browser and packaged evidence is recorded without overclaiming, and the network activation gate remains closed.

Completion does **not** authorize live client transport, canonical operational persistence, claims, dispatch, runner control, PR publication, merge, deployment, provider/IAM work, production activation, signing/notarization/updater work, default cutover, push, or pull-request publication.
