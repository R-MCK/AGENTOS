import type {
  AdmissionFindingID,
  AdmissionSnapshotID,
  AttemptID,
  ControlPlaneEventID,
  EligibilityEpisodeID,
  FactoryRunID,
  ImplementationReservationID,
  ISOTimestamp,
  LinearIssueID,
  ShadowDecisionID,
  ShadowEvaluationID,
} from "./ids.js";

export type FactorySourcePoll = Readonly<{
  id: string;
  scope: "filecopia";
  observedAt: ISOTimestamp;
  complete: boolean;
  observedIssueCount: number;
  observationSetDigest: string;
  evaluationID: ShadowEvaluationID | null;
}>;

export type FactoryRunState =
  | "observed"
  | "reviewing"
  | "queued"
  | "preparing"
  | "running"
  | "validating"
  | "remediating"
  | "publishing_pr"
  | "ready_for_human"
  | "needs_attention"
  | "awaiting_input"
  | "failed"
  | "cancelled"
  | "lost";

export type EvidenceOutcome = "PASS" | "FAIL" | "UNKNOWN";
export type AdmissionFindingSeverity = "info" | "warning" | "error";

export type JSONPrimitive = string | number | boolean | null;
export type JSONValue = JSONPrimitive | readonly JSONValue[] | { readonly [key: string]: JSONValue };

export type IssueRelationship = Readonly<{
  issueID: LinearIssueID;
  kind: "blocks" | "blocked_by" | "relates_to" | "duplicate_of" | string;
}>;

/** The source projection is deliberately independent of a Linear API response shape. */
export type LinearIssueObservation = Readonly<{
  issueID: LinearIssueID;
  identifier: string;
  teamID: string;
  projectID: string;
  title?: string;
  description?: string | null;
  acceptanceCriteria?: string | null;
  labels: readonly string[];
  assigneeID: string | null;
  status?: string;
  statusType: string;
  priority: number | null;
  sourceRevision: string;
  observedAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
  relationships?: readonly IssueRelationship[];
}>;

export type EligibilityEpisode = Readonly<{
  id: EligibilityEpisodeID;
  issueID: LinearIssueID;
  sourceRevision: string;
  startedAt: ISOTimestamp;
  endedAt: ISOTimestamp | null;
  admissionKey: string;
}>;

export type AdmissionFinding = Readonly<{
  id?: AdmissionFindingID;
  name: string;
  outcome: EvidenceOutcome;
  summary?: string;
  code?: string;
  severity?: AdmissionFindingSeverity;
  evidence?: readonly JSONValue[];
}>;

export type AdmissionSnapshot = Readonly<{
  id: AdmissionSnapshotID;
  issueID: LinearIssueID;
  episodeID: EligibilityEpisodeID;
  frozenAt: ISOTimestamp;
  sourceRevision: string;
  sourceDigest: string;
  repository: string;
  baseSHA: string;
  policyDigest: string;
  checks: readonly AdmissionFinding[];
  dependencies?: readonly LinearIssueID[];
  predictedChangedFiles: readonly string[];
  activeBranchOwner?: string | null;
  requiredEvidence?: readonly string[];
  namedHumanOnlyTransitions?: readonly string[];
}>;

export type ShadowDecision = Readonly<{
  id: ShadowDecisionID;
  evaluationID: ShadowEvaluationID;
  admissionSnapshotID: AdmissionSnapshotID;
  issueID: LinearIssueID;
  episodeID: EligibilityEpisodeID;
  runID?: FactoryRunID;
  createdAt: ISOTimestamp;
  outcome: EvidenceOutcome;
  action: "would_dispatch" | "hold" | "needs_attention";
  hypotheticalSlot?: number | null;
  evidenceDigest: string;
  findings: readonly AdmissionFinding[];
  reason?: string;
}>;

/** One complete, ordered, fixed-capacity shadow scheduling evaluation. */
export type ShadowEvaluation = Readonly<{
  id: ShadowEvaluationID;
  evaluatedAt: ISOTimestamp;
  capacity: number;
  admissionSnapshotIDs: readonly AdmissionSnapshotID[];
  activeReservationsDigest: string;
}>;

export type ImplementationReservation = Readonly<{
  id: ImplementationReservationID;
  issueID: LinearIssueID;
  episodeID?: EligibilityEpisodeID;
  runID: FactoryRunID;
  repository: string;
  baseSHA: string;
  branch: string;
  worktree: string;
  declaredDependencies: readonly LinearIssueID[];
  predictedChangedFiles: readonly string[];
  /** Only preparing and running reservations consume an implementation slot. */
  runState: FactoryRunState;
  reservedAt: ISOTimestamp;
  releasedAt?: ISOTimestamp | null;
}>;

export type ControlPlaneEvent = Readonly<{
  id: ControlPlaneEventID;
  sequence: number;
  occurredAt: ISOTimestamp;
  kind: string;
  aggregateType: string;
  aggregateID: string;
  payload: JSONValue;
  payloadDigest: string;
}>;

export type EvidenceEnvelope = Readonly<{
  runID: FactoryRunID;
  attemptID: AttemptID;
  projectID?: string;
  skillName: string;
  sourceRevision: string;
  contentDigest: string;
  repositorySHA: string;
  policyDigest: string;
  startedAt: ISOTimestamp;
  finishedAt: ISOTimestamp;
  outcome: EvidenceOutcome;
  findings: readonly AdmissionFinding[];
  artifactReferences?: readonly string[];
  residualRisk?: string;
  producer: Readonly<{
    identity: string;
    integrity: string;
  }>;
}>;
