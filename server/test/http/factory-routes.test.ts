import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createApp } from "../../src/http/app.js";
import type { CanonicalRecord, FactoryStore, ObserveIssueResult } from "../../src/store/factory-store.js";
import type { AdmissionSnapshot, ControlPlaneEvent, EligibilityEpisode, LinearIssueObservation, ShadowDecision } from "../../src/domain/factory-records.js";
import type { AdmissionSnapshotID, LinearIssueID, ShadowDecisionID } from "../../src/domain/ids.js";
import { admissionSnapshot, issue } from "../support/factory-fixtures.js";
import { admissionSnapshotID, episodeID, shadowDecisionID, isoTimestamp } from "../../src/domain/ids.js";
import type { PollResult } from "../../src/factory/episode-tracker.js";

describe("read-only factory HTTP API", () => {
  it("serves a shadow snapshot and only read routes", async () => {
    const store = new MemoryFactoryStore();
    store.addObservation(issue({ title: "Canonical title" }));
    store.addSnapshot(admissionSnapshot({ id: admissionSnapshotID("snapshot-1"), episodeID: episodeID(1) }));
    store.addDecision({
      id: shadowDecisionID("decision-1"),
      issueID: issue().issueID,
      episodeID: 1 as never,
      createdAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-digest",
      findings: [{ name: "ownership", outcome: "PASS" }],
    });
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
    expect(store.recentEventLimits).toEqual([101]);
    expect(store.openEpisodeCountCalls).toBe(1);
    expect(store.openEpisodesCalls).toBe(0);

    const routes = app.printRoutes();
    expect(routes).not.toMatch(/(POST|PUT|PATCH|DELETE).*\/v1\/factory/);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect((await app.inject({ method, url: "/v1/factory/snapshot" })).statusCode).toBe(404);
    }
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

  it("uses direct decision reads and fails closed when canonical identity is incomplete", async () => {
    const store = new MemoryFactoryStore();
    const decision: ShadowDecision = {
      id: shadowDecisionID("decision-direct"),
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
    store.addObservation(issue({ title: "Canonical title" }));
    const app = createApp({ store });

    const direct = await app.inject({ method: "GET", url: "/v1/factory/decisions/decision-direct" });
    expect(direct.statusCode).toBe(200);
    expect(direct.json().decision).toMatchObject({ identifier: "FIL-1", title: "Canonical title" });
    expect(store.eventLimits).toEqual([]);

    const missingStore = new MemoryFactoryStore();
    missingStore.addDecision(decision);
    missingStore.addObservation(issue({ title: undefined }));
    const missingApp = createApp({ store: missingStore });
    const missing = await missingApp.inject({ method: "GET", url: "/v1/factory/decisions/decision-direct" });
    expect(missing.statusCode).toBe(503);
    expect(missing.json()).toMatchObject({ error: "canonical_identity_unavailable", incomplete: true });
    await app.close();
    await missingApp.close();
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
      issueID: longIssueID as LinearIssueID,
      episodeID: episodeID(1),
      createdAt: isoTimestamp("2026-08-16T10:00:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "e".repeat(4_096),
      findings: [],
    };
    store.addObservation(issue({ issueID: longIssueID as LinearIssueID, identifier: "FIL-LONG", title: "Safe title" }));
    store.addSnapshot(snapshot);
    store.addDecision(decision);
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
    occurredAt: isoTimestamp(`2026-08-16T10:00:0${sequence}.000Z`),
    kind,
    aggregateType: "factory",
    aggregateID: "aggregate-1",
    payload: payload as never,
    payloadDigest: `digest-${sequence}`,
  };
}

class MemoryFactoryStore implements FactoryStore {
  readonly events: ControlPlaneEvent[] = [];
  readonly decisions = new Map<ShadowDecisionID, CanonicalRecord<ShadowDecision>>();
  readonly snapshots = new Map<AdmissionSnapshotID, CanonicalRecord<AdmissionSnapshot>>();
  readonly observations = new Map<LinearIssueID, CanonicalRecord<LinearIssueObservation>>();
  eventLimits: number[] = [];
  recentEventLimits: number[] = [];
  openEpisodeCountCalls = 0;
  openEpisodesCalls = 0;

  addDecision(value: ShadowDecision): void {
    this.decisions.set(value.id, { value, payloadDigest: "decision-digest" });
  }

  addSnapshot(value: AdmissionSnapshot): void {
    this.snapshots.set(value.id, { value, payloadDigest: "snapshot-digest" });
  }

  addObservation(value: LinearIssueObservation): void {
    this.observations.set(value.issueID, { value, payloadDigest: "observation-digest" });
  }

  async observeIssue(_observation: ReturnType<typeof issue>, _poll?: PollResult): Promise<ObserveIssueResult> {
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
  async recordAdmissionSnapshot(_snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>> { throw new Error("not used"); }
  async admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null> { return this.snapshots.get(id) ?? null; }
  async recordShadowDecision(_decision: ShadowDecision): Promise<CanonicalRecord<ShadowDecision>> { throw new Error("not used"); }
  async shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null> { return this.decisions.get(id) ?? null; }
  async latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]> {
    return issueIDs.flatMap((id) => {
      const observation = this.observations.get(id);
      return observation === undefined ? [] : [observation];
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
