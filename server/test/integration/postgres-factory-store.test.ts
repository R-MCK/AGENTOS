import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { admissionSnapshotID, episodeID, isoTimestamp, issueID, shadowDecisionID, shadowEvaluationID } from "../../src/domain/ids.js";
import { canonicalSourcePollID } from "../../src/domain/source-poll-identity.js";
import { PostgresFactoryStore } from "../../src/store/postgres-factory-store.js";
import { applyMigrations } from "../../src/store/migrate.js";
import {
  createIsolatedIntegrationDatabase,
  resetFactoryDatabase,
  type IsolatedIntegrationDatabase,
} from "../support/postgres.js";
import { admissionSnapshot, issue } from "../support/factory-fixtures.js";

let database: IsolatedIntegrationDatabase;
let pool: Pool;
let store: PostgresFactoryStore;

beforeAll(async () => {
  database = await createIsolatedIntegrationDatabase("postgres_factory_store");
  pool = database.pool;
  store = new PostgresFactoryStore(pool);
});

beforeEach(async () => {
  await resetFactoryDatabase(pool);
});

afterAll(async () => {
  await database.dispose();
});

describe("PostgresFactoryStore", () => {
  it("keeps canonical domain tables distinct from transactional cursor metadata", async () => {
    const result = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> 'control_plane_event_cursor_metadata'
      ORDER BY table_name
    `);

    expect(result.rows.map((row) => row.table_name)).toEqual([
      "admission_snapshots",
      "control_plane_events",
      "eligibility_episodes",
      "factory_source_polls",
      "linear_issue_observations",
      "shadow_decisions",
      "shadow_evaluations",
    ]);
    const metadata = await pool.query<{ next_sequence: string }>(
      "SELECT next_sequence::text FROM control_plane_event_cursor_metadata WHERE singleton = true",
    );
    expect(metadata.rows).toEqual([{ next_sequence: "1" }]);
  });

  it("atomically records one episode transition and ordered event", async () => {
    const observation = issue();
    const [a, b] = await Promise.all([
      store.observeIssue(observation),
      store.observeIssue(observation),
    ]);

    expect(new Set([a.episode?.value.id, b.episode?.value.id]).size).toBe(1);
    expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1]);
  });

  it("reuses a rolled-back cursor and keeps committed concurrent events contiguous", async () => {
    const aborted = await pool.connect();
    try {
      await aborted.query("BEGIN");
      await aborted.query("UPDATE control_plane_event_cursor_metadata SET next_sequence = next_sequence + 1 WHERE singleton = true");
      await aborted.query("ROLLBACK");
    } finally {
      aborted.release();
    }

    await Promise.all([
      store.observeIssue(issue()),
      store.observeIssue(issue({ issueID: issueID("issue-concurrent"), identifier: "FIL-CONCURRENT", sourceRevision: "rev-concurrent" })),
    ]);

    expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1, 2]);
    expect((await store.eventsAfter(1)).map((event) => event.sequence)).toEqual([2]);
  });

  it("does not burn a cursor when the real event insert fails after allocation", async () => {
    await pool.query(`
      CREATE FUNCTION reject_control_plane_event_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'forced event insert failure';
      END;
      $$;
      CREATE TRIGGER reject_control_plane_event_insert
      BEFORE INSERT ON control_plane_events
      FOR EACH ROW EXECUTE FUNCTION reject_control_plane_event_insert();
    `);
    try {
      await expect(store.observeIssue(issue())).rejects.toThrow(/forced event insert failure/);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS reject_control_plane_event_insert ON control_plane_events");
      await pool.query("DROP FUNCTION IF EXISTS reject_control_plane_event_insert()");
    }

    await store.observeIssue(issue());
    expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1]);
  });

  it("persists an incomplete source poll without creating a complete evaluation", async () => {
    const identity = {
      scope: "filecopia" as const,
      observedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
      complete: false as const,
      observedIssueCount: 1,
      observationSetDigest: "a".repeat(64),
      evaluationID: null,
    };
    const poll = {
      ...identity,
      id: canonicalSourcePollID(identity),
      evaluationID: null,
    } as const;

    expect(await store.recordIncompleteSourcePoll(poll)).toMatchObject({ value: poll });
    expect(await store.latestSourcePoll()).toMatchObject({ value: { complete: false, observedIssueCount: 1, evaluationID: null } });
    expect(await store.latestCompleteShadowEvaluation()).toBeNull();
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual(["factory_source_poll_recorded"]);
    expect((await store.eventsAfter(0))[0]?.payload).not.toHaveProperty("issueID");
  });

  it("commits a complete source poll with its evaluation and decisions atomically", async () => {
    await store.observeIssue(issue());
    const snapshot = admissionSnapshot();
    await store.recordAdmissionSnapshot(snapshot);
    const evaluation = evaluationFor(snapshot, "evaluation-source-poll");
    const decision = decisionFor(evaluation, snapshot, "decision-source-poll");
    const identity = {
      scope: "filecopia" as const,
      observedAt: evaluation.evaluatedAt,
      complete: true as const,
      observedIssueCount: 1,
      observationSetDigest: "b".repeat(64),
      evaluationID: evaluation.id,
    };
    const poll = { ...identity, id: canonicalSourcePollID(identity), evaluationID: evaluation.id } as const;

    await store.recordShadowEvaluation(evaluation, [decision], poll);

    expect(await store.latestSourcePoll()).toMatchObject({ value: poll });
    expect(await store.latestCompleteShadowEvaluation()).toMatchObject({ value: evaluation });
  });

  it("rolls back the complete poll and evaluation when a decision insert fails", async () => {
    await store.observeIssue(issue());
    const snapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-atomic-failure") });
    await store.recordAdmissionSnapshot(snapshot);
    const evaluation = evaluationFor(snapshot, "evaluation-atomic-failure");
    const decision = decisionFor(evaluation, snapshot, "decision-atomic-failure");
    const identity = {
      scope: "filecopia" as const,
      observedAt: evaluation.evaluatedAt,
      complete: true as const,
      observedIssueCount: 1,
      observationSetDigest: "c".repeat(64),
      evaluationID: evaluation.id,
    };
    const poll = { ...identity, id: canonicalSourcePollID(identity), evaluationID: evaluation.id } as const;
    await pool.query(`
      CREATE FUNCTION reject_shadow_decision_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'forced shadow decision insert failure';
      END;
      $$;
      CREATE TRIGGER reject_shadow_decision_insert
      BEFORE INSERT ON shadow_decisions
      FOR EACH ROW EXECUTE FUNCTION reject_shadow_decision_insert();
    `);
    try {
      await expect(store.recordShadowEvaluation(evaluation, [decision], poll)).rejects.toThrow(/forced shadow decision insert failure/);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS reject_shadow_decision_insert ON shadow_decisions");
      await pool.query("DROP FUNCTION IF EXISTS reject_shadow_decision_insert()");
    }

    expect(await store.latestSourcePoll()).toBeNull();
    expect(await store.latestCompleteShadowEvaluation()).toBeNull();
    expect(await store.eventsAfter(0)).toHaveLength(2);

    await store.recordShadowEvaluation(evaluation, [decision], poll);
    expect((await store.eventsAfter(0)).map((event) => event.sequence)).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps distinct source-poll history when facts or ineligible observations change", async () => {
    const first = emptyEvaluation("evaluation-history", "2026-08-16T09:00:00.000Z");
    const firstPoll = sourcePollFor(first, "first-observation");
    await store.recordShadowEvaluation(first, [], firstPoll);

    const changedFacts = emptyEvaluation("evaluation-history-changed", "2026-08-16T09:01:00.000Z");
    await store.recordShadowEvaluation(changedFacts, [], sourcePollFor(changedFacts, "changed-facts"));

    const changedIneligiblePoll = {
      ...sourcePollFor(first, "changed-ineligible-row"),
      observedIssueCount: 2,
      id: canonicalSourcePollID({ ...sourcePollFor(first, "changed-ineligible-row"), observedIssueCount: 2 }),
    } as const;
    await store.recordShadowEvaluation(first, [], changedIneligiblePoll);

    const polls = await pool.query<{ evaluation_id: string | null }>(
      "SELECT evaluation_id FROM factory_source_polls ORDER BY created_at ASC, id ASC",
    );
    expect(polls.rows).toHaveLength(3);
    expect(polls.rows.every((row) => row.evaluation_id === first.id || row.evaluation_id === changedFacts.id)).toBe(true);
  });

  it("acquires a non-blocking exclusive session lease for full poll execution", async () => {
    const first = await store.tryAcquirePollExecutionLease();
    const concurrent = await store.tryAcquirePollExecutionLease();

    expect(first).not.toBeNull();
    expect(concurrent).toBeNull();
    await first?.release();

    const later = await store.tryAcquirePollExecutionLease();
    expect(later).not.toBeNull();
    await later?.release();
  });

  it("does not queue a poll lease behind a saturated max-1 pool and clears the local gate", async () => {
    const singleConnectionPool = await maxOnePoolForCurrentDatabase(pool);
    const singleConnectionStore = new PostgresFactoryStore(singleConnectionPool);
    try {
      const nonPollClient = await singleConnectionPool.connect();
      let queuedAttempt: Promise<Awaited<ReturnType<PostgresFactoryStore["tryAcquirePollExecutionLease"]>>> | undefined;
      try {
        queuedAttempt = singleConnectionStore.tryAcquirePollExecutionLease();
        expect(await settlesPromptly(queuedAttempt)).toBeNull();
      } finally {
        nonPollClient.release();
        await queuedAttempt?.then((lease) => lease?.release());
      }

      const later = await singleConnectionStore.tryAcquirePollExecutionLease();
      expect(later).not.toBeNull();
      await later?.release();
    } finally {
      await singleConnectionPool.end();
    }
  });

  it("clears the local gate after a lease-acquisition error", async () => {
    const endedPool = await maxOnePoolForCurrentDatabase(pool);
    await endedPool.end();
    const unavailableStore = new PostgresFactoryStore(endedPool);

    await expect(unavailableStore.tryAcquirePollExecutionLease()).rejects.toThrow();

    const later = await store.tryAcquirePollExecutionLease();
    expect(later).not.toBeNull();
    await later?.release();
  });

  it("rolls back an invalid observation without an episode or event", async () => {
    await expect(store.observeIssue(issue({ sourceRevision: "" }))).rejects.toThrow();

    expect(await store.openEpisodes()).toEqual([]);
    expect(await store.openEpisodeCount()).toBe(0);
    expect(await store.eventsAfter(0)).toEqual([]);
  });

  it("returns the winning canonical result for an identical duplicate observation", async () => {
    const first = await store.observeIssue(issue({ title: "canonical title" }));
    const replay = await store.observeIssue(issue({ title: "canonical title" }));

    expect(replay.observation.value.title).toBe("canonical title");
    expect(replay.episode).toEqual(first.episode);
    expect(await store.eventsAfter(0)).toHaveLength(1);
  });

  it("fails closed when a duplicate observation revision has a different canonical payload", async () => {
    await store.observeIssue(issue({ title: "canonical title" }));

    await expect(store.observeIssue(issue({ title: "different title" }))).rejects.toThrow(/different payload digest/);
    expect(await store.eventsAfter(0)).toHaveLength(1);
  });

  it("re-evaluates an incomplete observation when an identical complete poll later confirms it", async () => {
    const observation = issue();
    await store.observeIssue(observation, { complete: false });

    const complete = await store.observeIssue(observation, { complete: true });
    const replay = await store.observeIssue(observation, { complete: true });

    expect(complete.transition.kind).toBe("open");
    expect(replay.transition.kind).toBe("continue");
    expect(await store.openEpisodeCount()).toBe(1);
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual(["eligibility_episode_opened"]);
  });

  it("re-evaluates an incomplete ineligible observation and closes an existing episode once", async () => {
    await store.observeIssue(issue());
    const ineligible = issue({
      labels: [],
      sourceRevision: "rev-ineligible",
      observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
    });
    await store.observeIssue(ineligible, { complete: false });

    const complete = await store.observeIssue(ineligible, { complete: true });
    const replay = await store.observeIssue(ineligible, { complete: true });

    expect(complete.transition.kind).toBe("close");
    expect(replay.transition.kind).toBe("none");
    expect(await store.openEpisodeCount()).toBe(0);
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual([
      "eligibility_episode_opened",
      "eligibility_episode_closed",
    ]);
  });

  it("reconciles absence only from complete polls and creates a new episode after return", async () => {
    const initial = issue();
    await store.observeIssue(initial);

    await store.reconcileCompletePoll([], isoTimestamp("2026-08-16T09:01:00.000Z"));
    await store.reconcileCompletePoll([], isoTimestamp("2026-08-16T09:01:00.000Z"));
    expect(await store.openEpisodeCount()).toBe(0);

    const returned = await store.observeIssue(issue({
      sourceRevision: "rev-returned",
      observedAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
    }));
    expect(returned.episode?.value.id).toBe(2);
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual([
      "eligibility_episode_opened",
      "eligibility_episode_closed",
      "eligibility_episode_opened",
    ]);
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

    expect(result.episode?.value.endedAt).toBeNull();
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

    expect(reopened.episode?.value.id).toBe(2);
    expect((await store.eventsAfter(0)).map((event) => event.kind)).toEqual([
      "eligibility_episode_opened",
      "eligibility_episode_closed",
      "eligibility_episode_opened",
    ]);
  });

  it("returns verifiable observation and episode payload digests", async () => {
    const observation = issue();
    const expectedEpisode = {
      id: episodeID(1),
      issueID: observation.issueID,
      sourceRevision: observation.sourceRevision,
      startedAt: observation.observedAt,
      endedAt: null,
      admissionKey: `linear:${observation.issueID}:1`,
    } as const;

    const result = await store.observeIssue(observation);

    expect(result.observation).toEqual(canonicalRecord(observation));
    expect(result.episode).toEqual(canonicalRecord(expectedEpisode));
    expect(await store.openEpisodes()).toEqual([canonicalRecord(expectedEpisode)]);
    expect(await store.openEpisodeCount()).toBe(1);
  });

  it("returns verifiable admission snapshot JSON payload digests", async () => {
    const snapshot = admissionSnapshot({
      predictedChangedFiles: ["server/src/store/factory-store.ts"],
      checks: [{ name: "ownership", outcome: "PASS", evidence: [{ nested: ["one", 2, true] }] }],
    });

    await store.observeIssue(issue());
    expect(await store.recordAdmissionSnapshot(snapshot)).toEqual(canonicalRecord(snapshot));
    const [event] = await store.eventsAfter(1);

    expect(event?.payload).toEqual({
      episodeID: snapshot.episodeID,
      issueID: snapshot.issueID,
      snapshotID: snapshot.id,
    });
    expect(event?.payloadDigest).toEqual(canonicalDigest(event?.payload));
    expect(await store.admissionSnapshot(snapshot.id)).toEqual(canonicalRecord(snapshot));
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
    const decision = {
      id: shadowDecisionID("decision-1"),
      evaluationID: shadowEvaluationID("evaluation-1"),
      admissionSnapshotID: first.id,
      issueID: first.issueID,
      episodeID: first.episodeID,
      createdAt: isoTimestamp("2026-08-16T09:02:00.000Z"),
      outcome: "PASS",
      action: "would_dispatch",
      hypotheticalSlot: 1,
      evidenceDigest: "evidence-digest-1",
      findings: [],
    } as const;
    const evaluation = {
      id: decision.evaluationID,
      evaluatedAt: decision.createdAt,
      capacity: 2,
      admissionSnapshotIDs: [first.id, second.id],
      activeReservationsDigest: "a".repeat(64),
    } as const;
    const secondDecision = { ...decision, id: shadowDecisionID("decision-2"), admissionSnapshotID: second.id, issueID: second.issueID, episodeID: second.episodeID };
    const poll = sourcePollFor(evaluation, "events");
    expect(await store.recordShadowEvaluation(evaluation, [decision, secondDecision], poll)).toMatchObject({
      value: evaluation,
      payloadDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(await store.shadowDecision(decision.id)).toEqual(canonicalRecord(decision));

    expect((await store.shadowDecisionsForEvaluation(evaluation.id)).map((record) => record.value.id)).toEqual([decision.id, secondDecision.id]);
  });

  it("reads one coherent projection source linked to its latest complete poll", async () => {
    const observation = issue();
    await store.observeIssue(observation);
    const snapshot = admissionSnapshot({ sourceRevision: observation.sourceRevision });
    await store.recordAdmissionSnapshot(snapshot);
    const evaluation = evaluationFor(snapshot, "projection-source");
    const decision = decisionFor(evaluation, snapshot, "projection-source");
    await store.recordShadowEvaluation(evaluation, [decision], sourcePollFor(evaluation, "projection-source"));
    const confirmedSequence = (await store.recentEvents(1)).at(-1)?.sequence ?? 0;

    const source = await store.readControlPlaneSource();

    expect(source.sourcePoll?.value.evaluationID).toBe(source.evaluation?.value.id ?? null);
    expect(source.completeSourcePoll).toEqual(source.sourcePoll);
    expect(source.evaluation).toEqual(canonicalRecord(evaluation));
    expect(source.rows).toEqual([{
      decision: canonicalRecord(decision),
      admissionSnapshot: canonicalRecord(snapshot),
      observation: canonicalRecord(observation),
      joinFailure: null,
    }]);
    expect(source.openEpisodeCount).toBe(1);
    expect(source.asOfSequence).toBe(confirmedSequence);
  });

  it("preserves a typed digest when an evaluation decision has no matching observation", async () => {
    await store.observeIssue(issue());
    const snapshot = admissionSnapshot({ sourceRevision: "missing-observation-revision" });
    await store.recordAdmissionSnapshot(snapshot);
    const evaluation = evaluationFor(snapshot, "projection-source-missing-observation");
    const decision = decisionFor(evaluation, snapshot, "projection-source-missing-observation");
    await store.recordShadowEvaluation(evaluation, [decision], sourcePollFor(evaluation, "projection-source-missing-observation"));

    const source = await store.readControlPlaneSource();
    const row = source.rows[0];

    expect(row).toMatchObject({
      decision: canonicalRecord(decision),
      admissionSnapshot: canonicalRecord(snapshot),
      observation: null,
      joinFailure: {
        kind: "missing_observation",
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
    expect(JSON.stringify(row?.joinFailure)).not.toContain(snapshot.issueID);
  });

  it("keeps the prior complete projection when the latest source poll is incomplete", async () => {
    const observation = issue();
    await store.observeIssue(observation);
    const snapshot = admissionSnapshot({ sourceRevision: observation.sourceRevision });
    await store.recordAdmissionSnapshot(snapshot);
    const evaluation = evaluationFor(snapshot, "projection-source-before-incomplete-poll");
    const decision = decisionFor(evaluation, snapshot, "projection-source-before-incomplete-poll");
    const completePoll = sourcePollFor(evaluation, "projection-source-before-incomplete-poll");
    await store.recordShadowEvaluation(evaluation, [decision], completePoll);
    const incompletePollIdentity = {
      scope: "filecopia" as const,
      observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
      complete: false as const,
      observedIssueCount: 1,
      observationSetDigest: canonicalDigest({ poll: "incomplete-after-complete" }),
      evaluationID: null,
    };
    const incompletePoll = { ...incompletePollIdentity, id: canonicalSourcePollID(incompletePollIdentity) };
    await store.recordIncompleteSourcePoll(incompletePoll);
    const confirmedSequence = (await store.recentEvents(1)).at(-1)?.sequence ?? 0;

    const source = await store.readControlPlaneSource();

    expect(source.sourcePoll).toEqual(canonicalRecord(incompletePoll));
    expect(source.completeSourcePoll).toEqual(canonicalRecord(completePoll));
    expect(source.evaluation).toEqual(canonicalRecord(evaluation));
    expect(source.rows).toEqual([{
      decision: canonicalRecord(decision),
      admissionSnapshot: canonicalRecord(snapshot),
      observation: canonicalRecord(observation),
      joinFailure: null,
    }]);
    expect(source.asOfSequence).toBe(confirmedSequence);
  });

  it("reads the latest canonical issue observation and applies event bounds", async () => {
    await store.observeIssue(issue({ title: "older title" }));
    await store.observeIssue(issue({
      title: "latest title",
      sourceRevision: "rev-latest",
      observedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
    }));

    const observations = await store.latestIssueObservations([issue().issueID]);
    expect(observations).toHaveLength(1);
    expect(observations[0]?.value.title).toBe("latest title");
    expect(await store.eventsAfter(0, 1)).toHaveLength(1);
    expect(await store.recentEvents(1)).toHaveLength(1);
  });

  it("fails closed when a canonical identifier is reused with a different payload digest", async () => {
    await store.observeIssue(issue());
    const snapshot = admissionSnapshot();
    await store.recordAdmissionSnapshot(snapshot);

    await expect(store.recordAdmissionSnapshot({ ...snapshot, baseSHA: "different-base" })).rejects.toThrow(/different payload digest/);

    const evaluation = {
      id: shadowEvaluationID("evaluation-conflict"),
      evaluatedAt: snapshot.frozenAt,
      capacity: 1,
      admissionSnapshotIDs: [snapshot.id],
      activeReservationsDigest: "a".repeat(64),
    } as const;
    const decision = {
      id: shadowDecisionID("decision-conflict"),
      evaluationID: evaluation.id,
      admissionSnapshotID: snapshot.id,
      issueID: snapshot.issueID,
      episodeID: snapshot.episodeID,
      createdAt: snapshot.frozenAt,
      outcome: "PASS" as const,
      action: "would_dispatch" as const,
      hypotheticalSlot: 1,
      evidenceDigest: "evidence",
      findings: [],
    } as const;
    await store.recordShadowEvaluation(evaluation, [decision], sourcePollFor(evaluation, "conflict"));
    const conflictingEvaluation = { ...evaluation, capacity: 2 };
    await expect(store.recordShadowEvaluation(conflictingEvaluation, [decision], sourcePollFor(conflictingEvaluation, "conflict"))).rejects.toThrow(/different payload digest/);
  });

  it("rejects an empty evaluation replay when its exact persisted timestamp differs", async () => {
    const evaluation = {
      id: shadowEvaluationID("evaluation-empty-conflict"),
      evaluatedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
      capacity: 1,
      admissionSnapshotIDs: [],
      activeReservationsDigest: "a".repeat(64),
    } as const;
    await store.recordShadowEvaluation(evaluation, [], sourcePollFor(evaluation, "empty-conflict"));

    await expect(store.recordShadowEvaluation({
      ...evaluation,
      evaluatedAt: isoTimestamp("2026-08-16T09:01:00.000Z"),
    }, [], sourcePollFor({ ...evaluation, evaluatedAt: isoTimestamp("2026-08-16T09:01:00.000Z") }, "empty-conflict"))).rejects.toThrow(/different payload digest/);
  });

  it("keeps the evaluation and reconnect cursor coherent across a concurrent commit", async () => {
    const first = emptyEvaluation("evaluation-coherent-first", "2026-08-16T09:00:00.000Z");
    const second = emptyEvaluation("evaluation-coherent-second", "2026-08-16T09:01:00.000Z");
    await store.recordShadowEvaluation(first, [], sourcePollFor(first, "coherent-first"));

    // This is the old route's split-read race: the evaluation is read before
    // a commit, while its cursor is read after that commit.
    const oldEvaluation = await store.latestCompleteShadowEvaluation();
    await store.recordShadowEvaluation(second, [], sourcePollFor(second, "coherent-second"));
    const oldCursor = (await store.recentEvents(1)).at(-1)?.sequence ?? 0;
    expect(oldEvaluation?.value.id).toBe(first.id);
    expect(oldCursor).toBe(4);

    await resetFactoryDatabase(pool);
    await store.recordShadowEvaluation(first, [], sourcePollFor(first, "coherent-first"));
    const evaluationRead = deferred<void>();
    const releaseEvaluationRead = deferred<void>();
    let blockedEvaluationQuery = false;
    const coordinatedPool = {
      connect: async () => {
        const client = await pool.connect();
        return {
          ...client,
          query: async (query: string | { text: string }, values?: unknown[]) => {
            const result = await client.query(query as never, values as never);
            const sql = typeof query === "string" ? query : query.text;
            if (!blockedEvaluationQuery && sql.includes("FROM shadow_evaluations ORDER BY materialization_sequence DESC")) {
              blockedEvaluationQuery = true;
              evaluationRead.resolve();
              await releaseEvaluationRead.promise;
            }
            return result;
          },
          release: client.release.bind(client),
        };
      },
    } as unknown as Pool;
    const coherentStore = new PostgresFactoryStore(coordinatedPool);
    const read = coherentStore.readSnapshot();
    await evaluationRead.promise;
    await store.recordShadowEvaluation(second, [], sourcePollFor(second, "coherent-second"));
    releaseEvaluationRead.resolve();
    const coherent = await read;

    expect(coherent.evaluation?.value.id).toBe(first.id);
    expect(coherent.lastSequence).toBe(2);
    expect(coherent.openEpisodeCount).toBe(0);
  });

  it("keeps the poll-linked projection source and cursor coherent across a concurrent commit", async () => {
    const first = emptyEvaluation("projection-source-coherent-first", "2026-08-16T09:00:00.000Z");
    const second = emptyEvaluation("projection-source-coherent-second", "2026-08-16T09:01:00.000Z");
    await store.recordShadowEvaluation(first, [], sourcePollFor(first, "projection-source-coherent-first"));

    const sourcePollRead = deferred<void>();
    const releaseSourcePollRead = deferred<void>();
    let blockedSourcePollQuery = false;
    const coordinatedPool = {
      connect: async () => {
        const client = await pool.connect();
        return {
          ...client,
          query: async (query: string | { text: string }, values?: unknown[]) => {
            const result = await client.query(query as never, values as never);
            const sql = typeof query === "string" ? query : query.text;
            if (!blockedSourcePollQuery && sql.includes("FROM factory_source_polls ORDER BY created_at DESC, id DESC")) {
              blockedSourcePollQuery = true;
              sourcePollRead.resolve();
              await releaseSourcePollRead.promise;
            }
            return result;
          },
          release: client.release.bind(client),
        };
      },
    } as unknown as Pool;
    const coherentStore = new PostgresFactoryStore(coordinatedPool);
    const read = coherentStore.readControlPlaneSource();
    await sourcePollRead.promise;
    await store.recordShadowEvaluation(second, [], sourcePollFor(second, "projection-source-coherent-second"));
    releaseSourcePollRead.resolve();
    const coherent = await read;

    expect(coherent.sourcePoll?.value.evaluationID).toBe(first.id);
    expect(coherent.evaluation?.value.id).toBe(first.id);
    expect(coherent.rows).toEqual([]);
    expect(coherent.asOfSequence).toBe(2);
  });

  it("returns the most recently materialized complete evaluation when frozen facts share a source timestamp", async () => {
    await store.observeIssue(issue());
    const firstSnapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-latest-one") });
    const secondSnapshot = admissionSnapshot({ id: admissionSnapshotID("snapshot-latest-two"), baseSHA: "later-frozen-fact" });
    await store.recordAdmissionSnapshot(firstSnapshot);
    await store.recordAdmissionSnapshot(secondSnapshot);
    const first = evaluationFor(firstSnapshot, "evaluation-latest-z");
    const second = evaluationFor(secondSnapshot, "evaluation-latest-a");
    await store.recordShadowEvaluation(first, [decisionFor(first, firstSnapshot, "decision-latest-one")], sourcePollFor(first, "latest-one"));
    await store.recordShadowEvaluation(second, [decisionFor(second, secondSnapshot, "decision-latest-two")], sourcePollFor(second, "latest-two"));
    await pool.query("UPDATE shadow_evaluations SET created_at = $1", [first.evaluatedAt]);

    expect((await store.latestCompleteShadowEvaluation())?.value.id).toBe(second.id);
  });

  it("upgrades pre-sequence evaluations in the former stable created-at and ID order", async () => {
    await pool.query("ALTER TABLE shadow_evaluations DROP CONSTRAINT shadow_evaluation_materialization_sequence_once");
    await pool.query("ALTER TABLE shadow_evaluations DROP COLUMN materialization_sequence");
    await pool.query("DROP SEQUENCE shadow_evaluation_materialization_sequence");
    const digest = "a".repeat(64);
    await pool.query(
      `INSERT INTO shadow_evaluations (id, evaluated_at, capacity, payload, payload_digest, created_at)
       VALUES
         ('evaluation-later', '2026-08-16T09:01:00.000Z', 1, '{}'::jsonb, $1, '2026-08-16T09:01:00.000Z'),
         ('evaluation-early-b', '2026-08-16T09:00:00.000Z', 1, '{}'::jsonb, $1, '2026-08-16T09:00:00.000Z'),
         ('evaluation-early-a', '2026-08-16T09:00:00.000Z', 1, '{}'::jsonb, $1, '2026-08-16T09:00:00.000Z')`,
      [digest],
    );

    // Controlled isolated fixture for a database that had only migrations 001
    // and 002 applied. Re-run 003 through 006 in their recorded historical order.
    await pool.query("DROP TABLE control_plane_event_cursor_metadata");
    await pool.query("DELETE FROM agentos_factory_metadata.migration_ledger WHERE filename IN ('003_shadow_evaluation_materialization_order.sql', '004_transactional_event_cursor.sql', '005_factory_source_polls.sql', '006_factory_source_poll_history.sql')");
    await applyMigrations(pool);
    const upgraded = await pool.query<{ id: string; materialization_sequence: string }>(
      "SELECT id, materialization_sequence::text FROM shadow_evaluations ORDER BY materialization_sequence",
    );
    const inserted = await pool.query<{ materialization_sequence: string }>(
      `INSERT INTO shadow_evaluations (id, evaluated_at, capacity, payload, payload_digest)
       VALUES ('evaluation-after-upgrade', '2026-08-16T09:02:00.000Z', 1, '{"id":"evaluation-after-upgrade"}'::jsonb, $1)
       RETURNING materialization_sequence::text`,
      [digest],
    );

    expect(upgraded.rows).toEqual([
      { id: "evaluation-early-a", materialization_sequence: "1" },
      { id: "evaluation-early-b", materialization_sequence: "2" },
      { id: "evaluation-later", materialization_sequence: "3" },
    ]);
    expect((await store.latestCompleteShadowEvaluation())?.value.id).toBe("evaluation-after-upgrade");
    expect(inserted.rows[0]?.materialization_sequence).toBe("4");
  });
});

function evaluationFor(snapshot: ReturnType<typeof admissionSnapshot>, suffix: string) {
  return {
    id: shadowEvaluationID(suffix),
    evaluatedAt: snapshot.frozenAt,
    capacity: 1,
    admissionSnapshotIDs: [snapshot.id],
    activeReservationsDigest: "a".repeat(64),
  } as const;
}

function emptyEvaluation(id: string, evaluatedAt: string) {
  return {
    id: shadowEvaluationID(id),
    evaluatedAt: isoTimestamp(evaluatedAt),
    capacity: 1,
    admissionSnapshotIDs: [],
    activeReservationsDigest: "a".repeat(64),
  } as const;
}

function sourcePollFor(evaluation: { id: ReturnType<typeof shadowEvaluationID>; evaluatedAt: ReturnType<typeof isoTimestamp>; admissionSnapshotIDs: readonly unknown[] }, suffix: string) {
  const identity = {
    scope: "filecopia" as const,
    observedAt: evaluation.evaluatedAt,
    complete: true as const,
    observedIssueCount: evaluation.admissionSnapshotIDs.length,
    observationSetDigest: canonicalDigest({ suffix, evaluationID: evaluation.id }),
    evaluationID: evaluation.id,
  } as const;
  return { ...identity, id: canonicalSourcePollID(identity) } as const;
}

function decisionFor(
  evaluation: ReturnType<typeof evaluationFor>,
  snapshot: ReturnType<typeof admissionSnapshot>,
  suffix: string,
) {
  return {
    id: shadowDecisionID(suffix),
    evaluationID: evaluation.id,
    admissionSnapshotID: snapshot.id,
    issueID: snapshot.issueID,
    episodeID: snapshot.episodeID,
    createdAt: evaluation.evaluatedAt,
    outcome: "PASS" as const,
    action: "would_dispatch" as const,
    hypotheticalSlot: 1,
    evidenceDigest: suffix,
    findings: [],
  } as const;
}

function canonicalRecord<T>(value: T): Readonly<{ value: T; payloadDigest: string }> {
  return { value, payloadDigest: canonicalDigest(value) };
}

function canonicalDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJSON(value)).digest("hex");
}

function canonicalJSON(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(",")}]`;

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJSON(record[key])}`)
    .join(",")}}`;
}

async function maxOnePoolForCurrentDatabase(source: Pool): Promise<Pool> {
  const databaseName = (await source.query<{ database_name: string }>("SELECT current_database() AS database_name")).rows[0]?.database_name;
  if (databaseName === undefined) throw new Error("integration database did not report its name");
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://agentos:agentos@127.0.0.1:55432/agentos");
  url.pathname = `/${databaseName}`;
  return new Pool({ connectionString: url.toString(), max: 1 });
}

async function settlesPromptly<T>(promise: Promise<T>): Promise<T | "timed_out"> {
  return Promise.race([
    promise,
    new Promise<"timed_out">((resolve) => { setTimeout(() => resolve("timed_out"), 50); }),
  ]);
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T | PromiseLike<T>): void } {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}
