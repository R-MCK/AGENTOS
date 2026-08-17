import { describe, expect, it } from "vitest";
import type { LinearReadAdapterContract } from "../../src/adapters/linear-read-adapter.js";
import type { AdmissionFactsProvider } from "../../src/factory/admission-facts-provider.js";
import { ShadowFactory } from "../../src/factory/shadow-factory.js";
import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  FactorySourcePoll,
  LinearIssueObservation,
  ShadowDecision,
  ShadowEvaluation,
} from "../../src/domain/factory-records.js";
import {
  admissionSnapshotID,
  episodeID,
  isoTimestamp,
  issueID,
  type ISOTimestamp,
  type LinearIssueID,
  shadowDecisionID,
  type AdmissionSnapshotID,
  type ShadowDecisionID,
  type ShadowEvaluationID,
} from "../../src/domain/ids.js";
import type { EpisodeTransition, PollResult } from "../../src/factory/episode-tracker.js";
import type { CanonicalRecord, ControlPlaneProjectionSource, FactorySnapshotRead, FactoryStore, ObserveIssueResult } from "../../src/store/factory-store.js";
import { issue } from "../support/factory-fixtures.js";
import { FakeLinearReadAdapter } from "../support/fake-linear-read-adapter.js";

const CLOCK = isoTimestamp("2026-08-16T12:00:00.000Z");

describe("FileCopia shadow factory", () => {
  it("evaluates candidates without any mutation capability", async () => {
    const linear = new FakeLinearReadAdapter([
      issue({ issueID: issueID("issue-1"), identifier: "FIL-1", priority: 1 }),
      issue({ issueID: issueID("issue-2"), identifier: "FIL-2", priority: 2 }),
      issue({ issueID: issueID("issue-3"), identifier: "FIL-3", priority: 3 }),
    ]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());

    const summary = await shadowFactory.evaluateOnce(CLOCK);

    expect(summary.wouldDispatch).toHaveLength(3);
    expect((linear as unknown as { mutationCalls?: unknown }).mutationCalls).toBeUndefined();
    expect((shadowFactory as unknown as { startCalls?: unknown }).startCalls).toBeUndefined();
  });

  it("does not close episodes after an incomplete poll", async () => {
    const candidate = issue();
    const linear = new FakeLinearReadAdapter([candidate]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());
    await shadowFactory.evaluateOnce(CLOCK);

    linear.nextResult = { complete: false, issues: [] };
    const summary = await shadowFactory.evaluateOnce(CLOCK);

    expect(summary.wouldDispatch).toEqual([]);
    expect(summary.pollComplete).toBe(false);
    expect(await store.openEpisodes()).toHaveLength(1);
    expect(store.sourcePolls.at(-1)).toMatchObject({
      complete: false,
      observedIssueCount: 0,
      evaluationID: null,
    });
  });

  it("rejects a concurrent poll before it reads Linear or reconciles state", async () => {
    const linear = new BlockingLinearReadAdapter({ complete: false, issues: [] });
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());

    const first = shadowFactory.evaluateOnce(CLOCK);
    await linear.firstReadStarted;
    try {
      await expect(shadowFactory.evaluateOnce(CLOCK)).rejects.toMatchObject({ name: "ShadowPollInProgressError" });
      expect(linear.candidateRequests).toHaveLength(1);
      expect(store.completePollReconciliations).toEqual([]);
      expect(await store.openEpisodes()).toEqual([]);
    } finally {
      linear.releaseFirstRead();
    }
    await first;

    linear.nextResult = { complete: true, issues: [issue()] };
    await shadowFactory.evaluateOnce(CLOCK);
    expect(linear.candidateRequests).toHaveLength(2);
  });

  it("reconciles absence only after a complete exact-scope poll", async () => {
    const linear = new FakeLinearReadAdapter([issue()]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());

    await shadowFactory.evaluateOnce(CLOCK);
    linear.nextResult = { complete: false, issues: [] };
    await shadowFactory.evaluateOnce(CLOCK);

    expect(store.completePollReconciliations).toEqual([[issue().issueID]]);
  });

  it("never dispatches a partial poll even when it contains an eligible candidate", async () => {
    const candidate = issue();
    const linear = new FakeLinearReadAdapter([candidate]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());
    await shadowFactory.evaluateOnce(CLOCK);

    linear.nextResult = {
      complete: false,
      issues: [issue({ sourceRevision: "partial-revision", observedAt: CLOCK })],
    };
    const summary = await shadowFactory.evaluateOnce(CLOCK);

    expect(summary.wouldDispatch).toEqual([]);
    expect(store.snapshots).toHaveLength(1);
    expect(store.decisions).toHaveLength(1);
  });

  it("does not duplicate canonical transitions, snapshots, or decisions when reevaluated", async () => {
    const linear = new FakeLinearReadAdapter([issue()]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider());

    const first = await shadowFactory.evaluateOnce(CLOCK);
    const replay = await shadowFactory.evaluateOnce(CLOCK);

    expect(replay).toEqual(first);
    expect(await store.openEpisodes()).toHaveLength(1);
    expect(store.episodeOpenEvents).toBe(1);
    expect(store.snapshots).toHaveLength(1);
    expect(store.decisions).toHaveLength(1);
  });

  it("replays an empty complete poll with a canonical evaluation timestamp", async () => {
    const linear = new FakeLinearReadAdapter([]);
    const store = new MemoryFactoryStore();
    let currentTime = CLOCK;
    const shadowFactory = new ShadowFactory({
      linear,
      store,
      admissionFacts: new FixedAdmissionFactsProvider(),
      now: () => currentTime,
      capacity: 3,
    });

    const first = await shadowFactory.evaluateOnce(CLOCK);
    currentTime = isoTimestamp("2026-08-16T12:01:00.000Z");
    const replay = await shadowFactory.evaluateOnce(CLOCK);

    expect(replay).toEqual(first);
    expect(store.evaluations).toHaveLength(1);
  });

  it("owns canonical replay identity when the facts provider returns fresh snapshot IDs", async () => {
    const linear = new FakeLinearReadAdapter([issue()]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FreshIDAdmissionFactsProvider());

    await shadowFactory.evaluateOnce(CLOCK);
    await shadowFactory.evaluateOnce(CLOCK);

    expect(store.snapshots).toHaveLength(1);
    expect(store.decisions).toHaveLength(1);
  });

  it("keeps prior rows historical when frozen facts change under the same Linear revision", async () => {
    const linear = new FakeLinearReadAdapter([issue()]);
    const store = new MemoryFactoryStore();
    const facts = new MutableAdmissionFactsProvider();

    await factory(linear, store, facts).evaluateOnce(CLOCK);
    facts.baseSHA = "base-sha-2";
    await factory(linear, store, facts).evaluateOnce(CLOCK);

    expect(store.snapshots).toHaveLength(2);
    expect(store.evaluations).toHaveLength(2);
    expect(store.decisions).toHaveLength(2);
  });

  it("creates a distinct evaluation when capacity or ordered competition changes", async () => {
    const linear = new FakeLinearReadAdapter([issue(), issue({ issueID: issueID("issue-2"), identifier: "FIL-2", priority: 3 })]);
    const store = new MemoryFactoryStore();
    const facts = new FixedAdmissionFactsProvider();

    await factory(linear, store, facts, 1).evaluateOnce(CLOCK);
    await factory(linear, store, facts, 2).evaluateOnce(CLOCK);
    linear.nextResult = { complete: true, issues: [issue()] };
    await factory(linear, store, facts, 2).evaluateOnce(CLOCK);

    expect(store.evaluations).toHaveLength(3);
    expect(new Set(store.decisions.map((decision) => decision.evaluationID)).size).toBe(3);
  });

  it("keeps collision-shaped admission tuples distinct while each replay remains stable", async () => {
    const first = issue({
      issueID: issueID("issue"),
      identifier: "FIL-1",
      sourceRevision: "2:revision",
      observedAt: CLOCK,
      priority: 1,
    });
    const second = issue({
      issueID: issueID("issue:1"),
      identifier: "FIL-2",
      sourceRevision: "revision",
      observedAt: CLOCK,
      priority: 2,
    });
    const linear = new FakeLinearReadAdapter([first, second]);
    const store = new MemoryFactoryStore();
    store.episodes.set(second.issueID, {
      id: episodeID(2),
      issueID: second.issueID,
      sourceRevision: "previous-revision",
      startedAt: CLOCK,
      endedAt: null,
      admissionKey: "linear:issue:1:2",
    });
    const shadowFactory = factory(linear, store, new CollisionAdmissionFactsProvider());

    await shadowFactory.evaluateOnce(CLOCK);
    await shadowFactory.evaluateOnce(CLOCK);

    expect(store.snapshots).toHaveLength(2);
    expect(new Set(store.snapshots.map((snapshot) => snapshot.id)).size).toBe(2);
    expect(store.decisions).toHaveLength(2);
    expect(new Set(store.decisions.map((decision) => decision.id)).size).toBe(2);
  });

  it("holds UNKNOWN admission facts and does not allocate a hypothetical slot", async () => {
    const linear = new FakeLinearReadAdapter([issue()]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider({
      checks: [{ name: "repository", outcome: "UNKNOWN", summary: "Repository state could not be read." }],
    }));

    const summary = await shadowFactory.evaluateOnce(CLOCK);

    expect(summary.wouldDispatch).toEqual([]);
    expect(summary.needsAttention).toEqual([
      expect.objectContaining({ action: "needs_attention", outcome: "UNKNOWN", hypotheticalSlot: null }),
    ]);
  });

  it("persists relevant overlap evidence and holds the later candidate", async () => {
    const linear = new FakeLinearReadAdapter([
      issue({ issueID: issueID("issue-1"), identifier: "FIL-1", priority: 1 }),
      issue({ issueID: issueID("issue-2"), identifier: "FIL-2", priority: 2 }),
    ]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider({
      pathsByIssue: {
        "issue-1": ["server/src/domain/"],
        "issue-2": ["server/src/domain/admission-reviewer.ts"],
      },
    }));

    const summary = await shadowFactory.evaluateOnce(CLOCK);

    expect(summary.wouldDispatch).toHaveLength(1);
    expect(summary.holds).toEqual([
      expect.objectContaining({ issueID: "issue-2", action: "hold", reason: "semantic_overlap" }),
    ]);
    expect(store.decisions[1]?.findings).toContainEqual(expect.objectContaining({
      name: "predicted_path_overlap",
      outcome: "FAIL",
    }));
  });

  it("returns safe summaries that omit raw Linear and admission text", async () => {
    const linear = new FakeLinearReadAdapter([issue({
      title: "PRIVATE title must not leave Linear",
      description: "PRIVATE description must not leave Linear",
      acceptanceCriteria: "PRIVATE acceptance criteria must not leave Linear",
    })]);
    const store = new MemoryFactoryStore();
    const shadowFactory = factory(linear, store, new FixedAdmissionFactsProvider({
      checks: [{ name: "policy", outcome: "PASS", summary: "PRIVATE admission evidence must not be summarised." }],
    }));

    const summary = await shadowFactory.evaluateOnce(CLOCK);
    const rendered = JSON.stringify(summary);

    expect(rendered).not.toContain("PRIVATE");
    expect(summary.decisions[0]).toEqual(expect.objectContaining({ issueID: "issue-1", identifier: "FIL-1" }));
  });
});

function factory(
  linear: LinearReadAdapterContract,
  store: FactoryStore,
  admissionFacts: AdmissionFactsProvider,
  capacity = 3,
): ShadowFactory {
  return new ShadowFactory({
    linear,
    store,
    admissionFacts,
    now: () => CLOCK,
    capacity,
  });
}

class FixedAdmissionFactsProvider implements AdmissionFactsProvider {
  constructor(private readonly options: Readonly<{
    checks?: AdmissionSnapshot["checks"];
    pathsByIssue?: Readonly<Record<string, readonly string[]>>;
  }> = {}) {}

  async freeze(candidate: LinearIssueObservation): Promise<AdmissionSnapshot> {
    return {
      id: admissionSnapshotID(`snapshot:${candidate.issueID}`),
      issueID: candidate.issueID,
      episodeID: episodeID(1),
      frozenAt: CLOCK,
      sourceRevision: candidate.sourceRevision,
      sourceDigest: `source:${candidate.sourceRevision}`,
      repository: "filecopia/dms",
      baseSHA: "base-sha-1",
      policyDigest: "policy-digest-1",
      checks: this.options.checks ?? [{ name: "policy", outcome: "PASS" }],
      predictedChangedFiles: this.options.pathsByIssue?.[candidate.issueID] ?? [],
    };
  }
}

class FreshIDAdmissionFactsProvider extends FixedAdmissionFactsProvider {
  private count = 0;

  override async freeze(candidate: LinearIssueObservation): Promise<AdmissionSnapshot> {
    const snapshot = await super.freeze(candidate);
    this.count += 1;
    return { ...snapshot, id: admissionSnapshotID(`provider-allocated-${this.count}`) };
  }
}

class MutableAdmissionFactsProvider extends FixedAdmissionFactsProvider {
  baseSHA = "base-sha-1";

  override async freeze(candidate: LinearIssueObservation): Promise<AdmissionSnapshot> {
    return { ...(await super.freeze(candidate)), baseSHA: this.baseSHA };
  }
}

class CollisionAdmissionFactsProvider extends FixedAdmissionFactsProvider {
  override async freeze(candidate: LinearIssueObservation): Promise<AdmissionSnapshot> {
    const snapshot = await super.freeze(candidate);
    return {
      ...snapshot,
      episodeID: candidate.issueID === issueID("issue:1") ? episodeID(2) : episodeID(1),
    };
  }
}

class MemoryFactoryStore implements FactoryStore {
  readonly episodes = new Map<string, EligibilityEpisode>();
  readonly observations = new Map<string, CanonicalRecord<LinearIssueObservation>>();
  readonly snapshotRecords = new Map<AdmissionSnapshotID, CanonicalRecord<AdmissionSnapshot>>();
  readonly decisionRecords = new Map<ShadowDecisionID, CanonicalRecord<ShadowDecision>>();
  readonly evaluationRecords = new Map<ShadowEvaluationID, CanonicalRecord<ShadowEvaluation>>();
  readonly sourcePollRecords = new Map<string, CanonicalRecord<FactorySourcePoll>>();
  episodeOpenEvents = 0;
  readonly completePollReconciliations: LinearIssueID[][] = [];
  private pollLeaseHeld = false;

  get snapshots(): readonly AdmissionSnapshot[] {
    return [...this.snapshotRecords.values()].map((record) => record.value);
  }

  get decisions(): readonly ShadowDecision[] {
    return [...this.decisionRecords.values()].map((record) => record.value);
  }

  get evaluations(): readonly ShadowEvaluation[] {
    return [...this.evaluationRecords.values()].map((record) => record.value);
  }

  get sourcePolls(): readonly FactorySourcePoll[] {
    return [...this.sourcePollRecords.values()].map((record) => record.value);
  }


  async observeIssue(observation: LinearIssueObservation, poll: PollResult = { complete: true }): Promise<ObserveIssueResult> {
    const observationKey = `${observation.issueID}:${observation.sourceRevision}`;
    const priorObservation = this.observations.get(observationKey);
    const previous = this.episodes.get(observation.issueID) ?? null;
    if (priorObservation !== undefined) {
      return {
        observation: priorObservation,
        episode: previous === null ? null : canonical(previous),
        transition: previous === null ? { kind: "none", reason: "ineligible" } : { kind: "continue", episode: previous },
      };
    }

    this.observations.set(observationKey, canonical(observation));
    if (!poll.complete) {
      return { observation: canonical(observation), episode: previous === null ? null : canonical(previous), transition: { kind: "none", reason: "poll_incomplete" } };
    }
    const eligible = observation.labels.includes("triaged") && observation.assigneeID === null;
    if (!eligible) return { observation: canonical(observation), episode: previous === null ? null : canonical(previous), transition: { kind: "none", reason: "ineligible" } };
    if (previous !== null) return { observation: canonical(observation), episode: canonical(previous), transition: { kind: "continue", episode: previous } };

    const episode: EligibilityEpisode = {
      id: episodeID(1),
      issueID: observation.issueID,
      sourceRevision: observation.sourceRevision,
      startedAt: observation.observedAt,
      endedAt: null,
      admissionKey: `linear:${observation.issueID}:1`,
    };
    this.episodes.set(observation.issueID, episode);
    this.episodeOpenEvents += 1;
    return { observation: canonical(observation), episode: canonical(episode), transition: { kind: "open", episode } };
  }

  async openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]> {
    return [...this.episodes.values()].filter((episode) => episode.endedAt === null).map(canonical);
  }

  async openEpisodeCount(): Promise<number> {
    return (await this.openEpisodes()).length;
  }

  async readSnapshot(): Promise<FactorySnapshotRead> {
    const evaluation = [...this.evaluationRecords.values()].at(-1) ?? null;
    return {
      evaluation,
      decisions: evaluation === null ? [] : [...this.decisionRecords.values()].filter((decision) => decision.value.evaluationID === evaluation.value.id),
      openEpisodeCount: await this.openEpisodeCount(),
      lastSequence: 0,
    };
  }

  async readControlPlaneSource(): Promise<ControlPlaneProjectionSource> {
    return {
      sourcePoll: null,
      completeSourcePoll: null,
      evaluation: null,
      rows: [],
      openEpisodeCount: await this.openEpisodeCount(),
      asOfSequence: 0,
    };
  }

  async reconcileCompletePoll(issueIDs: readonly LinearIssueID[], _completedAt: ISOTimestamp): Promise<void> {
    this.completePollReconciliations.push([...issueIDs]);
  }

  async tryAcquirePollExecutionLease(): Promise<{ release(): Promise<void> } | null> {
    if (this.pollLeaseHeld) return null;
    this.pollLeaseHeld = true;
    return { release: async () => { this.pollLeaseHeld = false; } };
  }

  async recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>> {
    const current = this.snapshotRecords.get(snapshot.id);
    if (current !== undefined) return current;
    const record = canonical(snapshot);
    this.snapshotRecords.set(snapshot.id, record);
    return record;
  }

  async admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null> {
    return this.snapshotRecords.get(id) ?? null;
  }

  async recordIncompleteSourcePoll(poll: FactorySourcePoll): Promise<CanonicalRecord<FactorySourcePoll>> {
    const current = this.sourcePollRecords.get(poll.id);
    if (current !== undefined) return current;
    const record = canonical(poll);
    this.sourcePollRecords.set(poll.id, record);
    return record;
  }

  async recordShadowEvaluation(evaluation: ShadowEvaluation, decisions: readonly ShadowDecision[], poll: FactorySourcePoll): Promise<CanonicalRecord<ShadowEvaluation>> {
    const current = this.evaluationRecords.get(evaluation.id);
    if (current !== undefined) {
      if (!this.sourcePollRecords.has(poll.id)) this.sourcePollRecords.set(poll.id, canonical(poll));
      return current;
    }
    const record = canonical(evaluation);
    this.evaluationRecords.set(evaluation.id, record);
    for (const decision of decisions) this.decisionRecords.set(decision.id, canonical(decision));
    this.sourcePollRecords.set(poll.id, canonical(poll));
    return record;
  }

  async latestSourcePoll(): Promise<CanonicalRecord<FactorySourcePoll> | null> {
    return [...this.sourcePollRecords.values()].at(-1) ?? null;
  }

  async latestCompleteShadowEvaluation(): Promise<CanonicalRecord<ShadowEvaluation> | null> {
    return [...this.evaluationRecords.values()].at(-1) ?? null;
  }

  async shadowDecisionsForEvaluation(evaluationID: ShadowEvaluationID): Promise<readonly CanonicalRecord<ShadowDecision>[]> {
    return [...this.decisionRecords.values()].filter((decision) => decision.value.evaluationID === evaluationID);
  }

  async shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null> {
    return this.decisionRecords.get(id) ?? null;
  }

  async issueObservation(issueID: LinearIssueID, sourceRevision: string): Promise<CanonicalRecord<LinearIssueObservation> | null> {
    return this.observations.get(`${issueID}:${sourceRevision}`) ?? null;
  }

  async latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]> {
    return issueIDs.flatMap((id) => [...this.observations.values()].filter((observation) => observation.value.issueID === id));
  }

  async eventsAfter(_sequence: number, _limit = 251): Promise<readonly ControlPlaneEvent[]> {
    return [];
  }

  async recentEvents(_limit = 251): Promise<readonly ControlPlaneEvent[]> {
    return [];
  }
}

class BlockingLinearReadAdapter extends FakeLinearReadAdapter {
  private release?: () => void;
  private markFirstReadStarted?: () => void;
  readonly firstReadStarted: Promise<void>;

  constructor(result: import("../../src/adapters/linear-read-adapter.js").LinearPollResult) {
    super();
    this.nextResult = result;
    this.firstReadStarted = new Promise((resolve) => { this.markFirstReadStarted = resolve; });
  }

  override async listCandidates(request: import("../../src/adapters/linear-read-adapter.js").LinearCandidateRequest) {
    this.candidateRequests.push({ ...request });
    if (this.candidateRequests.length > 2) throw new Error("unexpected concurrent Linear read");
    if (this.candidateRequests.length === 1) {
      this.markFirstReadStarted?.();
      await new Promise<void>((resolve) => { this.release = resolve; });
    }
    return this.nextResult!;
  }

  releaseFirstRead(): void {
    this.release?.();
  }
}

function canonical<T>(value: T): CanonicalRecord<T> {
  return { value, payloadDigest: "test-digest" };
}
