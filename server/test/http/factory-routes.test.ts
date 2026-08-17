import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createApp } from "../../src/http/app.js";
import type { CanonicalRecord, ControlPlaneProjectionSource, FactorySnapshotRead, FactoryStore, ObserveIssueResult } from "../../src/store/factory-store.js";
import type { AdmissionSnapshot, ControlPlaneEvent, EligibilityEpisode, FactorySourcePoll, LinearIssueObservation, ShadowDecision, ShadowEvaluation } from "../../src/domain/factory-records.js";
import type { AdmissionSnapshotID, ISOTimestamp, LinearIssueID, ShadowDecisionID, ShadowEvaluationID } from "../../src/domain/ids.js";
import { admissionSnapshot, issue } from "../support/factory-fixtures.js";
import { admissionSnapshotID, episodeID, shadowDecisionID, shadowEvaluationID, isoTimestamp } from "../../src/domain/ids.js";
import type { PollResult } from "../../src/factory/episode-tracker.js";

describe("read-only factory HTTP API", () => {
  it("serves a shadow snapshot and only read routes", async () => {
    const store = new MemoryFactoryStore();
    store.addObservation(issue({ title: "Canonical title", sourceRevision: "revision-1" }));
    const snapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-1"), episodeID: episodeID(1) });
    store.addSnapshot(snapshot);
    const decision: ShadowDecision = {
      id: shadowDecisionID("decision-1"),
      evaluationID: shadowEvaluationID("evaluation-1"),
      admissionSnapshotID: snapshot.id,
      issueID: issue().issueID,
      episodeID: 1 as never,
      createdAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-digest",
      findings: [{ name: "ownership", outcome: "PASS" }],
    };
    store.addDecision(decision);
    store.addEvaluation(evaluation(decision.evaluationID, [snapshot.id]), [decision]);
    store.events.push(event(1, "shadow_decision_recorded", {
      decisionID: "decision-1",
      issueID: "issue-1",
      identifier: "FIL-1",
      title: "Safe title",
    }), event(2, "admission_snapshot_recorded", { snapshotID: "snapshot-1", issueID: "issue-1", episodeID: 1 }));
    const app = createApp({ store, now: () => isoTimestamp("2026-08-16T10:01:00.000Z") });

    const response = await app.inject({ method: "GET", url: "/v1/factory/snapshot" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ mode: "shadow", authority: "read_only", lastSequence: 2 });
    expect(response.json().candidates[0]).toMatchObject({ identifier: "FIL-1", title: "Canonical title", hypotheticalSlot: 1 });
    expect(response.json().decisions[0]).toMatchObject({
      disposition: "would_dispatch",
    });
    expect(response.json().decisions[0].admissionKeyDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(response.json().decisions[0]).not.toHaveProperty("admissionKey");
    expect(response.json()).not.toHaveProperty("description");
    expect(response.json()).not.toHaveProperty("environmentVariables");
    expect(response.json()).not.toHaveProperty("worktree");
    expect(store.recentEventLimits).toEqual([]);
    expect(store.openEpisodeCountCalls).toBe(1);
    expect(store.openEpisodesCalls).toBe(0);

    const routes = app.printRoutes();
    expect(routes).not.toMatch(/(POST|PUT|PATCH|DELETE).*\/v1\/factory/);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect((await app.inject({ method, url: "/v1/factory/snapshot" })).statusCode).toBe(404);
    }
    await app.close();
  });

  it("uses the store's coherent read contract for the returned cursor and open count", async () => {
    const store = new MemoryFactoryStore();
    const snapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-coherent") });
    const decision: ShadowDecision = {
      id: shadowDecisionID("decision-coherent"),
      evaluationID: shadowEvaluationID("evaluation-coherent"),
      admissionSnapshotID: snapshot.id,
      issueID: snapshot.issueID,
      episodeID: episodeID(1),
      createdAt: snapshot.frozenAt,
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-coherent",
      findings: [],
    };
    store.addSnapshot(snapshot);
    store.addObservation(issue({ sourceRevision: snapshot.sourceRevision }));
    store.addEvaluation(evaluation(decision.evaluationID, [snapshot.id]), [decision]);
    store.coherentRead = {
      evaluation: store.evaluations.get(decision.evaluationID) ?? null,
      decisions: [store.decisions.get(decision.id)!],
      openEpisodeCount: 7,
      lastSequence: 77,
    };
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/factory/snapshot" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ openEpisodes: 7, lastSequence: 77 });
    expect(store.coherentReadCalls).toBe(1);
    expect(store.recentEventLimits).toEqual([]);
    expect(store.openEpisodeCountCalls).toBe(0);
    await app.close();
  });

  it("returns only events after the cursor in sequence order and detects gaps", async () => {
    const store = new MemoryFactoryStore();
    store.events.push(event(2, "one", { issueID: "issue-1" }), event(4, "two", { issueID: "issue-1" }));
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/events?after=1" });
    expect(response.statusCode).toBe(200);
    expect(response.json().events.every((item: { sequence: number }) => item.sequence > 1)).toBe(true);
    expect(response.json().events.map((item: { sequence: number }) => item.sequence)).toEqual([2, 4]);
    expect(response.json()).toMatchObject({ gapDetected: true, reconnectRequired: true, nextAfter: 4 });

    const gap = await app.inject({ method: "GET", url: "/v1/events?after=2" });
    expect(gap.json()).toMatchObject({ gapDetected: true, reconnectRequired: true });
    const bounded = await app.inject({ method: "GET", url: "/v1/events?after=1&limit=1" });
    expect(bounded.json()).toMatchObject({ hasMore: true, truncated: true });
    expect(store.eventLimits.at(-1)).toBe(2);
    await app.close();
  });

  it("keeps a contiguous reconnect stream gap-free and never exposes an aggregate ID", async () => {
    const store = new MemoryFactoryStore();
    const sensitiveID = "issue-super-sensitive-".repeat(40);
    store.events.push(
      { ...event(2, "one", { issueID: sensitiveID }), aggregateID: sensitiveID },
      { ...event(3, "two", { issueID: sensitiveID }), aggregateID: sensitiveID },
    );
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/events?after=1" });
    const body = response.json();
    expect(body).toMatchObject({ gapDetected: false, reconnectRequired: false, nextAfter: 3 });
    expect(body.events.map((item: { sequence: number }) => item.sequence)).toEqual([2, 3]);
    expect(body.events.map((item: { aggregateID: string }) => item.aggregateID)).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}$/),
      expect.stringMatching(/^[a-f0-9]{64}$/),
    ]);
    expect(JSON.stringify(body)).not.toContain(sensitiveID);
    await app.close();
  });

  it("uses direct decision reads and fails closed when canonical identity is incomplete", async () => {
    const store = new MemoryFactoryStore();
    const decision: ShadowDecision = {
      id: shadowDecisionID("decision-direct"),
      evaluationID: shadowEvaluationID("evaluation-direct"),
      admissionSnapshotID: admissionSnapshotID("snapshot-direct"),
      issueID: issue().issueID,
      episodeID: episodeID(1),
      createdAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-digest",
      findings: [],
    };
    store.addDecision(decision);
    store.addSnapshot(admissionSnapshot({ id: decision.admissionSnapshotID, sourceRevision: "rev-1" }));
    store.addObservation(issue({ title: "Canonical title" }));
    const app = createApp({ store });

    const direct = await app.inject({ method: "GET", url: "/v1/factory/decisions/decision-direct" });
    expect(direct.statusCode).toBe(200);
    expect(direct.json().decision).toMatchObject({ identifier: "FIL-1", title: "Canonical title" });
    expect(store.eventLimits).toEqual([]);

    const missingStore = new MemoryFactoryStore();
    missingStore.addDecision(decision);
    missingStore.addSnapshot(admissionSnapshot({ id: decision.admissionSnapshotID, sourceRevision: "rev-1" }));
    missingStore.addObservation(issue({ title: undefined }));
    const missingApp = createApp({ store: missingStore });
    const missing = await missingApp.inject({ method: "GET", url: "/v1/factory/decisions/decision-direct" });
    expect(missing.statusCode).toBe(503);
    expect(missing.json()).toMatchObject({ error: "canonical_identity_unavailable", incomplete: true });
    await app.close();
    await missingApp.close();
  });

  it("materializes only the latest complete evaluation with its exact snapshot and domain admission outcome", async () => {
    const store = new MemoryFactoryStore();
    const oldSnapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-old"), sourceRevision: "old", checks: [{ name: "policy", outcome: "PASS" }] });
    const currentSnapshot = admissionSnapshot({
      id: admissionSnapshotID("snapshot-current"),
      sourceRevision: "current",
      requiredEvidence: ["security"],
      checks: [{ name: "policy", outcome: "PASS" }],
    });
    const oldDecision: ShadowDecision = {
      id: shadowDecisionID("decision-old"), evaluationID: shadowEvaluationID("evaluation-old"), admissionSnapshotID: oldSnapshot.id,
      issueID: oldSnapshot.issueID, episodeID: oldSnapshot.episodeID, createdAt: oldSnapshot.frozenAt,
      outcome: "PASS", action: "would_dispatch", hypotheticalSlot: 1, evidenceDigest: "old", findings: [],
    };
    const currentDecision: ShadowDecision = {
      id: shadowDecisionID("decision-current"), evaluationID: shadowEvaluationID("evaluation-current"), admissionSnapshotID: currentSnapshot.id,
      issueID: currentSnapshot.issueID, episodeID: currentSnapshot.episodeID, createdAt: currentSnapshot.frozenAt,
      outcome: "UNKNOWN", action: "needs_attention", hypotheticalSlot: null, evidenceDigest: "current", findings: [],
    };
    store.addSnapshot(oldSnapshot);
    store.addSnapshot(currentSnapshot);
    store.addObservation(issue({ title: "Old title", sourceRevision: "old" }));
    store.addObservation(issue({ title: "Current title", sourceRevision: "current" }));
    store.addEvaluation(evaluation(oldDecision.evaluationID, [oldSnapshot.id]), [oldDecision]);
    store.addEvaluation(evaluation(currentDecision.evaluationID, [currentSnapshot.id]), [currentDecision]);
    for (let index = 1; index <= 125; index += 1) store.events.push(event(index, "historical", {}));
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/factory/snapshot" });

    expect(response.statusCode).toBe(200);
    expect(response.json().decisions).toHaveLength(1);
    expect(response.json().decisions[0]).toMatchObject({ id: "decision-current", title: "Current title", admissionOutcome: "UNKNOWN" });
    expect(response.json().truncated).toBe(false);
    expect(store.recentEventLimits).toEqual([]);
    await app.close();
  });

  it("redacts event payloads and rejects unsafe cursors", async () => {
    const store = new MemoryFactoryStore();
    store.events.push(event(1, "shadow_decision_recorded", {
      issueID: "issue-1",
      title: "Safe title",
      token: "secret-token",
      description: "private description",
      path: "/private/worktree",
    }));
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/events?after=-1" });
    expect(response.statusCode).toBe(400);
    const safe = await app.inject({ method: "GET", url: "/v1/events" });
    expect(safe.statusCode).toBe(200);
    expect(safe.json().events[0].payload).toEqual({
      issueIDDigest: digest("issue-1"),
      title: "Safe title",
    });
    await app.close();
  });

  it("bounds long external identifiers and exposes only an opaque admission-key digest", async () => {
    const longIssueID = `issue-${"x".repeat(4_096)}`;
    const longDecisionID = `decision-${"y".repeat(4_096)}`;
    const store = new MemoryFactoryStore();
    const snapshot = admissionSnapshot({
      id: admissionSnapshotID(`snapshot-${"z".repeat(4_096)}`),
      issueID: longIssueID as LinearIssueID,
      episodeID: episodeID(1),
    });
    const decision: ShadowDecision = {
      id: longDecisionID as ShadowDecisionID,
      evaluationID: shadowEvaluationID("evaluation-long"),
      admissionSnapshotID: snapshot.id,
      issueID: longIssueID as LinearIssueID,
      episodeID: episodeID(1),
      createdAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "e".repeat(4_096),
      findings: [],
    };
    store.addObservation(issue({ issueID: longIssueID as LinearIssueID, identifier: "FIL-LONG", title: "Safe title", sourceRevision: "revision-1" }));
    store.addSnapshot(snapshot);
    store.addDecision(decision);
    store.addEvaluation(evaluation(decision.evaluationID, [snapshot.id]), [decision]);
    store.events.push(
      event(1, "shadow_decision_recorded", { decisionID: longDecisionID, issueID: longIssueID, episodeID: 1 }),
      event(2, "admission_snapshot_recorded", { snapshotID: snapshot.id, issueID: longIssueID, episodeID: 1 }),
    );
    const app = createApp({ store });

    const response = await app.inject({ method: "GET", url: "/v1/factory/snapshot" });
    const body = response.json();
    const events = await app.inject({ method: "GET", url: "/v1/events" });

    expect(response.statusCode).toBe(200);
    expect(events.statusCode).toBe(200);
    expect(body.decisions[0]?.admissionKeyDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(body.decisions[0]).not.toHaveProperty("admissionKey");
    for (const transport of [body, events.json()]) {
      expect(JSON.stringify(transport)).not.toContain(longIssueID);
      expect(JSON.stringify(transport)).not.toContain(longDecisionID);
      for (const value of stringsIn(transport)) expect(value.length).toBeLessThanOrEqual(501);
    }
    await app.close();
  });
});

function* stringsIn(value: unknown): Generator<string> {
  if (typeof value === "string") {
    yield value;
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const nested of Array.isArray(value) ? value : Object.values(value)) yield* stringsIn(nested);
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function event(sequence: number, kind: string, payload: Record<string, unknown>): ControlPlaneEvent {
  return {
    id: `event-${sequence}` as never,
    sequence,
    occurredAt: isoTimestamp(`2026-08-16T10:${String(Math.floor(sequence / 60)).padStart(2, "0")}:${String(sequence % 60).padStart(2, "0")}.000Z`),
    kind,
    aggregateType: "factory",
    aggregateID: "aggregate-1",
    payload: payload as never,
    payloadDigest: `digest-${sequence}`,
  };
}

function evaluation(id: ShadowEvaluationID, admissionSnapshotIDs: readonly AdmissionSnapshotID[]): ShadowEvaluation {
  return {
    id,
    evaluatedAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
    capacity: 3,
    admissionSnapshotIDs,
    activeReservationsDigest: "a".repeat(64),
  };
}

class MemoryFactoryStore implements FactoryStore {
  readonly events: ControlPlaneEvent[] = [];
  readonly decisions = new Map<ShadowDecisionID, CanonicalRecord<ShadowDecision>>();
  readonly snapshots = new Map<AdmissionSnapshotID, CanonicalRecord<AdmissionSnapshot>>();
  readonly evaluations = new Map<ShadowEvaluationID, CanonicalRecord<ShadowEvaluation>>();
  readonly observations = new Map<LinearIssueID, CanonicalRecord<LinearIssueObservation>>();
  eventLimits: number[] = [];
  recentEventLimits: number[] = [];
  openEpisodeCountCalls = 0;
  openEpisodesCalls = 0;
  coherentReadCalls = 0;
  coherentRead?: FactorySnapshotRead;

  addDecision(value: ShadowDecision): void {
    this.decisions.set(value.id, { value, payloadDigest: "decision-digest" });
  }

  addSnapshot(value: AdmissionSnapshot): void {
    this.snapshots.set(value.id, { value, payloadDigest: "snapshot-digest" });
  }

  addObservation(value: LinearIssueObservation): void {
    this.observations.set(`${value.issueID}:${value.sourceRevision}` as LinearIssueID, { value, payloadDigest: "observation-digest" });
  }

  addEvaluation(value: ShadowEvaluation, decisions: readonly ShadowDecision[]): void {
    this.evaluations.set(value.id, { value, payloadDigest: "evaluation-digest" });
    for (const decision of decisions) this.addDecision(decision);
  }

  async observeIssue(_observation: ReturnType<typeof issue>, _poll?: PollResult): Promise<ObserveIssueResult> {
    throw new Error("not used by read-only API");
  }
  async reconcileCompletePoll(_presentIssueIDs: readonly LinearIssueID[], _completedAt: ISOTimestamp): Promise<void> {
    throw new Error("not used by read-only API");
  }
  async tryAcquirePollExecutionLease(): Promise<{ release(): Promise<void> } | null> {
    throw new Error("not used by read-only API");
  }

  async openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]> {
    this.openEpisodesCalls += 1;
    return [];
  }
  async openEpisodeCount(): Promise<number> {
    this.openEpisodeCountCalls += 1;
    return 0;
  }
  async readSnapshot(): Promise<FactorySnapshotRead> {
    this.coherentReadCalls += 1;
    if (this.coherentRead !== undefined) return this.coherentRead;
    const evaluation = [...this.evaluations.values()].at(-1) ?? null;
    return {
      evaluation,
      decisions: evaluation === null ? [] : [...this.decisions.values()].filter((decision) => decision.value.evaluationID === evaluation.value.id),
      openEpisodeCount: await this.openEpisodeCount(),
      lastSequence: this.events.at(-1)?.sequence ?? 0,
    };
  }
  async readControlPlaneSource(): Promise<ControlPlaneProjectionSource> {
    return {
      sourcePoll: null,
      completeSourcePoll: null,
      evaluation: null,
      rows: [],
      openEpisodeCount: await this.openEpisodeCount(),
      asOfSequence: this.events.at(-1)?.sequence ?? 0,
    };
  }
  async recordAdmissionSnapshot(_snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>> { throw new Error("not used"); }
  async admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null> { return this.snapshots.get(id) ?? null; }
  async recordIncompleteSourcePoll(_poll: FactorySourcePoll): Promise<CanonicalRecord<FactorySourcePoll>> { throw new Error("not used"); }
  async recordShadowEvaluation(_evaluation: ShadowEvaluation, _decisions: readonly ShadowDecision[], _poll: FactorySourcePoll): Promise<CanonicalRecord<ShadowEvaluation>> { throw new Error("not used"); }
  async latestSourcePoll(): Promise<CanonicalRecord<FactorySourcePoll> | null> { return null; }
  async latestCompleteShadowEvaluation(): Promise<CanonicalRecord<ShadowEvaluation> | null> { return [...this.evaluations.values()].at(-1) ?? null; }
  async shadowDecisionsForEvaluation(evaluationID: ShadowEvaluationID): Promise<readonly CanonicalRecord<ShadowDecision>[]> {
    return [...this.decisions.values()].filter((decision) => decision.value.evaluationID === evaluationID);
  }
  async shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null> { return this.decisions.get(id) ?? null; }
  async issueObservation(issueID: LinearIssueID, sourceRevision: string): Promise<CanonicalRecord<LinearIssueObservation> | null> {
    return this.observations.get(`${issueID}:${sourceRevision}` as LinearIssueID) ?? null;
  }
  async latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]> {
    return issueIDs.flatMap((id) => {
      return [...this.observations.values()].filter((observation) => observation.value.issueID === id);
    });
  }
  async eventsAfter(sequence: number, limit = 251): Promise<readonly ControlPlaneEvent[]> {
    this.eventLimits.push(limit);
    return this.events.filter((event) => event.sequence > sequence).slice(0, limit);
  }
  async recentEvents(limit = 251): Promise<readonly ControlPlaneEvent[]> {
    this.recentEventLimits.push(limit);
    return this.events.slice(-limit);
  }
}
