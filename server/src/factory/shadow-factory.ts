import type { LinearReadAdapterContract } from "../adapters/linear-read-adapter.js";
import {
  FILECOPIA_PROJECT_ID,
  FILECOPIA_TEAM_ID,
  compareEligibleCandidates,
  evaluateEligibility,
} from "../domain/eligibility-policy.js";
import { canonicalEvidenceDigest } from "../domain/admission-reviewer.js";
import type {
  AdmissionSnapshot,
  EvidenceOutcome,
  FactorySourcePoll,
  LinearIssueObservation,
  ShadowDecision,
  ShadowEvaluation,
} from "../domain/factory-records.js";
import { type ISOTimestamp } from "../domain/ids.js";
import {
  canonicalAdmissionSnapshotID,
  canonicalReservationsDigest,
  canonicalShadowDecisionID,
  canonicalShadowEvaluationID,
} from "../domain/shadow-evaluation-identity.js";
import { canonicalSourcePollID, type SourcePollIdentityInput } from "../domain/source-poll-identity.js";
import { buildShadowSchedule } from "../domain/shadow-scheduler.js";
import type { FactoryStore } from "../store/factory-store.js";
import type { AdmissionFactsProvider } from "./admission-facts-provider.js";

export type SafeShadowDecisionSummary = Readonly<{
  issueID: string;
  identifier: string;
  episodeID: number;
  outcome: EvidenceOutcome;
  action: ShadowDecision["action"];
  hypotheticalSlot: number | null;
  reason?: string;
  evidenceDigest: string;
}>;

/** A transport-safe result: it intentionally contains no Linear issue content. */
export type ShadowEvaluationSummary = Readonly<{
  mode: "shadow";
  evaluatedAt: ISOTimestamp;
  pollComplete: boolean;
  observedIssueCount: number;
  decisions: readonly SafeShadowDecisionSummary[];
  wouldDispatch: readonly SafeShadowDecisionSummary[];
  holds: readonly SafeShadowDecisionSummary[];
  needsAttention: readonly SafeShadowDecisionSummary[];
}>;

export type ShadowFactoryOptions = Readonly<{
  linear: LinearReadAdapterContract;
  store: FactoryStore;
  admissionFacts: AdmissionFactsProvider;
  now: () => ISOTimestamp;
  capacity: number;
}>;

/** A concurrent caller must retry from a new source read, never queue a stale poll. */
export class ShadowPollInProgressError extends Error {
  override readonly name = "ShadowPollInProgressError";
}

type ObservedCandidate = Readonly<{
  observation: LinearIssueObservation;
  episodeID: number;
  admissionKey: string;
  eligibilityStartedAt: ISOTimestamp;
}>;

/**
 * Evaluates FileCopia work only in shadow mode. The dependency graph contains
 * read-only Linear/fact boundaries plus canonical persistence; no external
 * mutation adapter or execution gateway is accepted here.
 */
export class ShadowFactory {
  constructor(private readonly options: ShadowFactoryOptions) {}

  async evaluateOnce(evaluationIdentity: ISOTimestamp): Promise<ShadowEvaluationSummary> {
    const lease = await this.options.store.tryAcquirePollExecutionLease();
    if (lease === null) throw new ShadowPollInProgressError("a FileCopia shadow poll is already in progress");
    try {
      return await this.evaluateWithLease(evaluationIdentity);
    } finally {
      await lease.release();
    }
  }

  private async evaluateWithLease(evaluationIdentity: ISOTimestamp): Promise<ShadowEvaluationSummary> {
    const poll = await this.options.linear.listCandidates({
      teamID: FILECOPIA_TEAM_ID,
      projectID: FILECOPIA_PROJECT_ID,
    });
    const observed = await this.observePoll(poll.issues, poll.complete);
    const sourcePollIdentity = buildSourcePollIdentity(poll.issues, poll.complete, evaluationIdentity);

    // A partial view can establish neither a complete candidate set nor safe
    // capacity/overlap facts. Observations are retained, but nothing advances.
    if (!poll.complete) {
      await this.options.store.recordIncompleteSourcePoll({
        ...sourcePollIdentity,
        id: canonicalSourcePollID(sourcePollIdentity),
        evaluationID: null,
      });
      return summary(this.options.now(), false, poll.issues.length, []);
    }

    await this.options.store.reconcileCompletePoll(
      poll.issues.map((issue) => issue.issueID),
      this.options.now(),
    );

    const candidates = observed
      .filter(isEligibleCandidate)
      .sort(compareObservedCandidates);
    const snapshots: AdmissionSnapshot[] = [];
    for (const candidate of candidates) {
      snapshots.push(await this.freezeCanonicalSnapshot(candidate));
    }
    // Task 5 deliberately deferred durable implementation reservations. In
    // this foundation the scheduler therefore detects only overlap within this
    // complete deterministic poll; later execution work must reconcile live runs.
    const schedule = buildShadowSchedule({
      snapshots,
      activeReservations: [],
      capacity: this.options.capacity,
    });
    const evaluation: ShadowEvaluation = {
      id: canonicalShadowEvaluationID({
        capacity: this.options.capacity,
        admissionSnapshotIDs: snapshots.map((snapshot) => snapshot.id),
        activeReservations: [],
        ...(snapshots.length === 0 && evaluationIdentity !== undefined ? { evaluationIdentity } : {}),
      }),
      // The timestamp is a deterministic part of the already-frozen source
      // facts, rather than a fresh clock read that would make a replay conflict.
      evaluatedAt: evaluationTime(snapshots, evaluationIdentity, this.options.now),
      capacity: this.options.capacity,
      admissionSnapshotIDs: snapshots.map((snapshot) => snapshot.id),
      activeReservationsDigest: canonicalReservationsDigest([]),
    };
    const decisions = schedule.decisions.map((scheduled) => {
      const snapshotID = snapshotIDFor(snapshots, scheduled.issueID, scheduled.episodeID);
      const decision: ShadowDecision = {
        id: canonicalShadowDecisionID(evaluation.id, snapshotID),
        evaluationID: evaluation.id,
        admissionSnapshotID: snapshotID,
        issueID: scheduled.issueID,
        episodeID: scheduled.episodeID,
        createdAt: evaluation.evaluatedAt,
        outcome: scheduled.outcome,
        action: scheduled.action,
        hypotheticalSlot: scheduled.hypotheticalSlot,
        evidenceDigest: scheduled.evidenceDigest,
        findings: scheduled.findings,
        ...(scheduled.reason === null ? {} : { reason: scheduled.reason }),
      };
      return decision;
    });
    const sourcePoll: FactorySourcePoll = {
      ...sourcePollIdentity,
      evaluationID: evaluation.id,
      id: canonicalSourcePollID({ ...sourcePollIdentity, evaluationID: evaluation.id }),
    };
    await this.options.store.recordShadowEvaluation(evaluation, decisions, sourcePoll);
    const identifiers = new Map(candidates.map((candidate) => [candidate.observation.issueID, candidate.observation.identifier]));

    return summary(evaluation.evaluatedAt, true, poll.issues.length, decisions.map((decision) => safeDecision(decision, identifiers.get(decision.issueID))));
  }

  private async observePoll(
    issues: readonly LinearIssueObservation[],
    complete: boolean,
  ): Promise<readonly ObservedCandidate[]> {
    const observed = [] as ObservedCandidate[];
    for (const issue of [...issues].sort(compareObservationIDs)) {
      const result = await this.options.store.observeIssue(issue, { complete });
      const episode = result.episode?.value;
      if (episode === undefined || episode.endedAt !== null) continue;
      observed.push({
        observation: result.observation.value,
        episodeID: episode.id,
        admissionKey: episode.admissionKey,
        eligibilityStartedAt: episode.startedAt,
      });
    }
    return observed;
  }

  private async freezeCanonicalSnapshot(candidate: ObservedCandidate): Promise<AdmissionSnapshot> {
    const snapshot = await this.options.admissionFacts.freeze(candidate.observation);
    assertSnapshotMatchesCandidate(snapshot, candidate);
    return (await this.options.store.recordAdmissionSnapshot({
      ...snapshot,
      // Admission providers supply facts, not canonical identity. Keeping the
      // identity under factory control makes replay idempotent even if a
      // provider allocates a fresh transient snapshot ID for each read.
      id: canonicalAdmissionSnapshotID(snapshot),
      frozenAt: candidate.observation.observedAt,
    })).value;
  }
}

function buildSourcePollIdentity(
  issues: readonly LinearIssueObservation[],
  complete: boolean,
  evaluationIdentity: ISOTimestamp,
): SourcePollIdentityInput {
  const observedAt = issues.map((issue) => issue.observedAt).sort().at(-1) ?? evaluationIdentity;
  return {
    scope: "filecopia",
    observedAt,
    complete,
    observedIssueCount: issues.length,
    evaluationID: null,
    observationSetDigest: canonicalEvidenceDigest(
      [...issues]
        .sort((left, right) => left.issueID.localeCompare(right.issueID))
        .map((issue) => ({ ...issue })),
    ),
  };
}

function compareObservationIDs(a: LinearIssueObservation, b: LinearIssueObservation): number {
  if (a.issueID < b.issueID) return -1;
  if (a.issueID > b.issueID) return 1;
  return 0;
}

function isEligibleCandidate(candidate: ObservedCandidate): boolean {
  return evaluateEligibility(candidate.observation).eligible;
}

function compareObservedCandidates(a: ObservedCandidate, b: ObservedCandidate): number {
  return compareEligibleCandidates(
    { ...a.observation, eligibilityStartedAt: a.eligibilityStartedAt },
    { ...b.observation, eligibilityStartedAt: b.eligibilityStartedAt },
  );
}

function assertSnapshotMatchesCandidate(snapshot: AdmissionSnapshot, candidate: ObservedCandidate): void {
  if (
    snapshot.issueID !== candidate.observation.issueID
    || snapshot.episodeID !== candidate.episodeID
    || snapshot.sourceRevision !== candidate.observation.sourceRevision
  ) {
    throw new Error("admission snapshot does not match the canonical eligibility episode");
  }
}

function snapshotIDFor(
  snapshots: readonly AdmissionSnapshot[],
  issueID: string,
  episodeID: number,
): AdmissionSnapshot["id"] {
  const snapshot = snapshots.find((candidate) => candidate.issueID === issueID && candidate.episodeID === episodeID);
  if (snapshot === undefined) throw new Error("scheduled snapshot was not found");
  return snapshot.id;
}

function evaluationTime(
  snapshots: readonly AdmissionSnapshot[],
  evaluationIdentity: ISOTimestamp | undefined,
  fallback: () => ISOTimestamp,
): ISOTimestamp {
  const latest = snapshots.map((snapshot) => snapshot.frozenAt).sort().at(-1);
  return latest ?? evaluationIdentity ?? fallback();
}

function safeDecision(
  decision: ShadowDecision,
  identifier: string | undefined,
): SafeShadowDecisionSummary {
  if (identifier === undefined) throw new Error("scheduled issue identifier was not found");
  return {
    issueID: decision.issueID,
    identifier,
    episodeID: decision.episodeID,
    outcome: decision.outcome,
    action: decision.action,
    hypotheticalSlot: decision.hypotheticalSlot ?? null,
    ...(decision.reason === undefined ? {} : { reason: decision.reason }),
    evidenceDigest: decision.evidenceDigest,
  };
}

function summary(
  evaluatedAt: ISOTimestamp,
  pollComplete: boolean,
  observedIssueCount: number,
  decisions: readonly SafeShadowDecisionSummary[],
): ShadowEvaluationSummary {
  return {
    mode: "shadow",
    evaluatedAt,
    pollComplete,
    observedIssueCount,
    decisions,
    wouldDispatch: decisions.filter((decision) => decision.action === "would_dispatch"),
    holds: decisions.filter((decision) => decision.action === "hold"),
    needsAttention: decisions.filter((decision) => decision.action === "needs_attention"),
  };
}
