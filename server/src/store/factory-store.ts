import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  FactorySourcePoll,
  LinearIssueObservation,
  ShadowDecision,
  ShadowEvaluation,
} from "../domain/factory-records.js";
import type { AdmissionSnapshotID, ISOTimestamp, LinearIssueID, ShadowDecisionID, ShadowEvaluationID } from "../domain/ids.js";
import type { EpisodeTransition, PollResult } from "../factory/episode-tracker.js";

export type ObserveIssueResult = Readonly<{
  observation: CanonicalRecord<LinearIssueObservation>;
  episode: CanonicalRecord<EligibilityEpisode> | null;
  transition: EpisodeTransition;
}>;

/** A canonical JSON record paired with the digest stored alongside it. */
export type CanonicalRecord<T> = Readonly<{
  value: T;
  payloadDigest: string;
}>;

/** A single coherent read model for the shadow snapshot and its reconnect cursor. */
export type FactorySnapshotRead = Readonly<{
  evaluation: CanonicalRecord<ShadowEvaluation> | null;
  decisions: readonly CanonicalRecord<ShadowDecision>[];
  openEpisodeCount: number;
  lastSequence: number;
}>;

/** A redacted diagnostic for an incomplete canonical join. */
export type ControlPlaneJoinFailure = Readonly<{
  kind: "missing_admission_snapshot" | "missing_observation";
  digest: string;
}>;

/** One ordered decision and the exact canonical facts needed to project it. */
export type ControlPlaneProjectionSourceRow = Readonly<{
  decision: CanonicalRecord<ShadowDecision>;
  admissionSnapshot: CanonicalRecord<AdmissionSnapshot> | null;
  observation: CanonicalRecord<LinearIssueObservation> | null;
  joinFailure: ControlPlaneJoinFailure | null;
}>;

/** A single repeatable-read source for the read-only control-plane projector. */
export type ControlPlaneProjectionSource = Readonly<{
  /** Latest poll, including incomplete polls, for freshness. */
  sourcePoll: CanonicalRecord<FactorySourcePoll> | null;
  /** Latest complete poll, which alone anchors the evaluated ticket projection. */
  completeSourcePoll: CanonicalRecord<FactorySourcePoll> | null;
  evaluation: CanonicalRecord<ShadowEvaluation> | null;
  rows: readonly ControlPlaneProjectionSourceRow[];
  openEpisodeCount: number;
  asOfSequence: number;
}>;

/** Exclusive ownership of one full source-poll execution, released in a finally block. */
export type PollExecutionLease = Readonly<{
  release(): Promise<void>;
}>;

/** Transport-level bounds shared by the HTTP read model and store adapters. */
export const DEFAULT_EVENT_PAGE_SIZE = 100;
export const MAX_EVENT_PAGE_SIZE = 250;
export const MAX_STORE_EVENT_READ = MAX_EVENT_PAGE_SIZE + 1;
export const MAX_OBSERVATION_ISSUES = 250;

/** Canonical persistence boundary for the strictly read-only shadow factory. */
export interface FactoryStore {
  /** Acquires immediately or returns null; it must never queue a stale poll. */
  tryAcquirePollExecutionLease(): Promise<PollExecutionLease | null>;
  observeIssue(observation: LinearIssueObservation, poll?: PollResult): Promise<ObserveIssueResult>;
  /** Closes only open episodes omitted from one complete, exact-scope source poll. */
  reconcileCompletePoll(presentIssueIDs: readonly LinearIssueID[], completedAt: ISOTimestamp): Promise<void>;
  openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]>;
  openEpisodeCount(): Promise<number>;
  /** Reads evaluation, decisions, open count, and cursor from one database snapshot. */
  readSnapshot(): Promise<FactorySnapshotRead>;
  /** Reads one source-poll-linked canonical projection input from one database snapshot. */
  readControlPlaneSource(): Promise<ControlPlaneProjectionSource>;
  recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>>;
  admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null>;
  recordIncompleteSourcePoll(poll: FactorySourcePoll): Promise<CanonicalRecord<FactorySourcePoll>>;
  recordShadowEvaluation(
    evaluation: ShadowEvaluation,
    decisions: readonly ShadowDecision[],
    poll: FactorySourcePoll,
  ): Promise<CanonicalRecord<ShadowEvaluation>>;
  latestSourcePoll(): Promise<CanonicalRecord<FactorySourcePoll> | null>;
  latestCompleteShadowEvaluation(): Promise<CanonicalRecord<ShadowEvaluation> | null>;
  shadowDecisionsForEvaluation(evaluationID: ShadowEvaluationID): Promise<readonly CanonicalRecord<ShadowDecision>[]>;
  shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null>;
  issueObservation(issueID: LinearIssueID, sourceRevision: string): Promise<CanonicalRecord<LinearIssueObservation> | null>;
  latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]>;
  eventsAfter(sequence: number, limit?: number): Promise<readonly ControlPlaneEvent[]>;
  recentEvents(limit?: number): Promise<readonly ControlPlaneEvent[]>;
}
