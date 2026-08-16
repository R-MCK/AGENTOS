import { describe, expect, it } from "vitest";
import { createApp } from "../../src/http/app.js";
import type { CanonicalRecord, FactoryStore, ObserveIssueResult } from "../../src/store/factory-store.js";
import type { AdmissionSnapshot, ControlPlaneEvent, EligibilityEpisode, ShadowDecision } from "../../src/domain/factory-records.js";
import type { AdmissionSnapshotID, ShadowDecisionID } from "../../src/domain/ids.js";
import { admissionSnapshot, issue } from "../support/factory-fixtures.js";
import { admissionSnapshotID, episodeID, shadowDecisionID, isoTimestamp } from "../../src/domain/ids.js";
import type { PollResult } from "../../src/factory/episode-tracker.js";

describe("read-only factory HTTP API", () => {
  it("serves a shadow snapshot and only read routes", async () => {
    const store = new MemoryFactoryStore();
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
    expect(response.json().candidates[0]).toMatchObject({ identifier: "FIL-1", title: "Safe title", hypotheticalSlot: 1 });
    expect(response.json()).not.toHaveProperty("description");
    expect(response.json()).not.toHaveProperty("environmentVariables");
    expect(response.json()).not.toHaveProperty("worktree");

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
    expect(response.json()).toMatchObject({ gapDetected: false, reconnectRequired: false, nextAfter: 4 });

    const gap = await app.inject({ method: "GET", url: "/v1/events?after=2" });
    expect(gap.json()).toMatchObject({ gapDetected: true, reconnectRequired: true });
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
    expect(safe.json().events[0].payload).toEqual({ issueID: "issue-1", title: "Safe title" });
    await app.close();
  });
});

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

  addDecision(value: ShadowDecision): void {
    this.decisions.set(value.id, { value, payloadDigest: "decision-digest" });
  }

  addSnapshot(value: AdmissionSnapshot): void {
    this.snapshots.set(value.id, { value, payloadDigest: "snapshot-digest" });
  }

  async observeIssue(_observation: ReturnType<typeof issue>, _poll?: PollResult): Promise<ObserveIssueResult> {
    throw new Error("not used by read-only API");
  }

  async openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]> { return []; }
  async recordAdmissionSnapshot(_snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>> { throw new Error("not used"); }
  async admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null> { return this.snapshots.get(id) ?? null; }
  async recordShadowDecision(_decision: ShadowDecision): Promise<CanonicalRecord<ShadowDecision>> { throw new Error("not used"); }
  async shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null> { return this.decisions.get(id) ?? null; }
  async eventsAfter(sequence: number): Promise<readonly ControlPlaneEvent[]> { return this.events.filter((event) => event.sequence > sequence); }
}
