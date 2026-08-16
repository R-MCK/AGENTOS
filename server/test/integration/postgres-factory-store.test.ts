import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isoTimestamp, issueID, shadowDecisionID } from "../../src/domain/ids.js";
import { PostgresFactoryStore } from "../../src/store/postgres-factory-store.js";
import { createIntegrationPool, resetFactoryDatabase } from "../support/postgres.js";
import { admissionSnapshot, issue } from "../support/factory-fixtures.js";

const pool = createIntegrationPool();
const store = new PostgresFactoryStore(pool);

beforeAll(async () => {
  await resetFactoryDatabase(pool);
});

beforeEach(async () => {
  await resetFactoryDatabase(pool);
});

afterAll(async () => {
  await pool.end();
});

describe("PostgresFactoryStore", () => {
  it("atomically records one episode transition and ordered event", async () => {
    const observation = issue();
    const [a, b] = await Promise.all([
      store.observeIssue(observation),
      store.observeIssue(observation),
    ]);

    expect(new Set([a.episode?.id, b.episode?.id]).size).toBe(1);
    expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1]);
  });

  it("rolls back an invalid observation without an episode or event", async () => {
    await expect(store.observeIssue(issue({ sourceRevision: "" }))).rejects.toThrow();

    expect(await store.openEpisodes()).toEqual([]);
    expect(await store.eventsAfter(0)).toEqual([]);
  });

  it("returns the winning canonical result for a duplicate observation", async () => {
    const first = await store.observeIssue(issue({ title: "canonical title" }));
    const replay = await store.observeIssue(issue({ title: "ignored replay title" }));

    expect(replay.observation.title).toBe("canonical title");
    expect(replay.episode).toEqual(first.episode);
    expect(await store.eventsAfter(0)).toHaveLength(1);
  });

  it("does not close an open episode after an incomplete poll", async () => {
    await store.observeIssue(issue());
    const result = await store.observeIssue(
      issue({
        labels: [],
        sourceRevision: "rev-incomplete",
        observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
      }),
      { complete: false },
    );

    expect(result.episode?.endedAt).toBeNull();
    expect(await store.openEpisodes()).toHaveLength(1);
    expect(await store.eventsAfter(0)).toHaveLength(1);
  });

  it("opens the next episode after a complete ineligible observation closes the prior one", async () => {
    await store.observeIssue(issue());
    await store.observeIssue(issue({
      labels: [],
      sourceRevision: "rev-ineligible",
      observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
    }));

    const reopened = await store.observeIssue(issue({
      sourceRevision: "rev-reeligible",
      observedAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
    }));

    expect(reopened.episode?.id).toBe(2);
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual([
      "eligibility_episode_opened",
      "eligibility_episode_closed",
      "eligibility_episode_opened",
    ]);
  });

  it("preserves JSON payloads and their SHA-256 digests", async () => {
    const snapshot = admissionSnapshot({
      predictedChangedFiles: ["server/src/store/factory-store.ts"],
      checks: [{ name: "ownership", outcome: "PASS", evidence: [{ nested: ["one", 2, true] }] }],
    });

    await store.observeIssue(issue());
    await store.recordAdmissionSnapshot(snapshot);
    const [event] = await store.eventsAfter(1);

    expect(event?.payload).toEqual({
      episodeID: snapshot.episodeID,
      issueID: snapshot.issueID,
      snapshotID: snapshot.id,
    });
    expect(event?.payloadDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(await store.admissionSnapshot(snapshot.id)).toEqual(snapshot);
  });

  it("returns event records strictly after the requested sequence in order", async () => {
    const first = admissionSnapshot();
    const second = admissionSnapshot({
      id: "snapshot-2" as typeof first.id,
      issueID: issueID("issue-2"),
      episodeID: 1 as typeof first.episodeID,
    });

    await store.observeIssue(issue());
    await store.observeIssue(issue({
      issueID: issueID("issue-2"),
      identifier: "FIL-2",
      sourceRevision: "rev-2",
      observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
    }));
    await store.recordAdmissionSnapshot(first);
    await store.recordAdmissionSnapshot(second);
    await store.recordShadowDecision({
      id: shadowDecisionID("decision-1"),
      issueID: first.issueID,
      episodeID: first.episodeID,
      createdAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-digest-1",
      findings: [],
    });

    expect((await store.eventsAfter(2)).map((event) => event.sequence)).toEqual([3, 4, 5]);
  });
});
