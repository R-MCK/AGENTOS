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
  observation: LinearIssueObservation;
  episode: EligibilityEpisode | null;
  transition: EpisodeTransition;
}>;

/** Canonical persistence boundary for the strictly read-only shadow factory. */
export interface FactoryStore {
  observeIssue(observation: LinearIssueObservation, poll?: PollResult): Promise<ObserveIssueResult>;
  openEpisodes(): Promise<readonly EligibilityEpisode[]>;
  recordAdmissionSnapshot(snapshot: AdmissionSnapshot): Promise<AdmissionSnapshot>;
  admissionSnapshot(id: AdmissionSnapshotID): Promise<AdmissionSnapshot | null>;
  recordShadowDecision(decision: ShadowDecision): Promise<ShadowDecision>;
  shadowDecision(id: ShadowDecisionID): Promise<ShadowDecision | null>;
  eventsAfter(sequence: number): Promise<readonly ControlPlaneEvent[]>;
}
