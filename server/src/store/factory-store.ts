import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  LinearIssueObservation,
  ShadowDecision,
} from "../domain/factory-records.js";
import type { AdmissionSnapshotID, LinearIssueID, ShadowDecisionID } from "../domain/ids.js";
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

/** Transport-level bounds shared by the HTTP read model and store adapters. */
export const DEFAULT_EVENT_PAGE_SIZE = 100;
export const MAX_EVENT_PAGE_SIZE = 250;
export const MAX_STORE_EVENT_READ = MAX_EVENT_PAGE_SIZE + 1;
export const MAX_OBSERVATION_ISSUES = 250;

/** Canonical persistence boundary for the strictly read-only shadow factory. */
export interface FactoryStore {
  observeIssue(observation: LinearIssueObservation, poll?: PollResult): Promise<ObserveIssueResult>;
  openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]>;
  openEpisodeCount(): Promise<number>;
  recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>>;
  admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null>;
  recordShadowDecision(decision: ShadowDecision): Promise<CanonicalRecord<ShadowDecision>>;
  shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null>;
  latestIssueObservations(issueIDs: readonly LinearIssueID[]): Promise<readonly CanonicalRecord<LinearIssueObservation>[]>;
  eventsAfter(sequence: number, limit?: number): Promise<readonly ControlPlaneEvent[]>;
  recentEvents(limit?: number): Promise<readonly ControlPlaneEvent[]>;
}
