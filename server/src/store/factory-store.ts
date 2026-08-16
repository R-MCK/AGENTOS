import type {
  AdmissionSnapshot,
  ControlPlaneEvent,
  EligibilityEpisode,
  LinearIssueObservation,
  ShadowDecision,
} from "../domain/factory-records.js";
import type { AdmissionSnapshotID, ShadowDecisionID } from "../domain/ids.js";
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

/** Canonical persistence boundary for the strictly read-only shadow factory. */
export interface FactoryStore {
  observeIssue(observation: LinearIssueObservation, poll?: PollResult): Promise<ObserveIssueResult>;
  openEpisodes(): Promise<readonly CanonicalRecord<EligibilityEpisode>[]>;
  recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<CanonicalRecord<AdmissionSnapshot>>;
  admissionSnapshot(id: AdmissionSnapshotID): Promise<CanonicalRecord<AdmissionSnapshot> | null>;
  recordShadowDecision(decision: ShadowDecision): Promise<CanonicalRecord<ShadowDecision>>;
  shadowDecision(id: ShadowDecisionID): Promise<CanonicalRecord<ShadowDecision> | null>;
  eventsAfter(sequence: number): Promise<readonly ControlPlaneEvent[]>;
}
