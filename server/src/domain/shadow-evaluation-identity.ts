import { canonicalEvidenceDigest } from "./admission-reviewer.js";
import type { AdmissionSnapshot, ImplementationReservation } from "./factory-records.js";
import { admissionSnapshotID, shadowDecisionID, shadowEvaluationID, type AdmissionSnapshotID, type ShadowEvaluationID } from "./ids.js";

/**
 * Canonicalises the frozen facts that can affect admission and scheduling.
 * Provider IDs and read timestamps are deliberately not facts: retaining either
 * would turn an unchanged provider replay into a new admission decision.
 */
export function canonicalAdmissionSnapshotID(snapshot: AdmissionSnapshot): AdmissionSnapshotID {
  return admissionSnapshotID(`admission:${canonicalEvidenceDigest({
    issueID: snapshot.issueID,
    episodeID: snapshot.episodeID,
    sourceRevision: snapshot.sourceRevision,
    sourceDigest: snapshot.sourceDigest,
    repository: snapshot.repository,
    baseSHA: snapshot.baseSHA,
    policyDigest: snapshot.policyDigest,
    checks: snapshot.checks,
    requiredEvidence: [...(snapshot.requiredEvidence ?? [])].sort(),
    dependencies: [...(snapshot.dependencies ?? [])].sort(),
    activeBranchOwner: snapshot.activeBranchOwner ?? null,
    predictedChangedFiles: [...snapshot.predictedChangedFiles].sort(),
    namedHumanOnlyTransitions: [...(snapshot.namedHumanOnlyTransitions ?? [])].sort(),
  })}`);
}

export function canonicalShadowEvaluationID(input: Readonly<{
  capacity: number;
  admissionSnapshotIDs: readonly string[];
  activeReservations: readonly ImplementationReservation[];
  evaluationIdentity?: string;
}>): ShadowEvaluationID {
  return shadowEvaluationID(`shadow-evaluation:${canonicalShadowEvaluationDigest(input)}`);
}

export function canonicalShadowEvaluationDigest(input: Readonly<{
  capacity: number;
  admissionSnapshotIDs: readonly string[];
  activeReservations: readonly ImplementationReservation[];
  evaluationIdentity?: string;
}>): string {
  return canonicalEvidenceDigest({
    capacity: input.capacity,
    admissionSnapshotIDs: input.admissionSnapshotIDs,
    activeReservations: canonicalReservations(input.activeReservations),
    ...(input.evaluationIdentity === undefined ? {} : { evaluationIdentity: input.evaluationIdentity }),
  });
}

export function canonicalShadowDecisionID(
  evaluationID: ShadowEvaluationID,
  snapshotID: AdmissionSnapshotID,
) {
  return shadowDecisionID(`shadow-decision:${canonicalEvidenceDigest({ evaluationID, snapshotID })}`);
}

export function canonicalReservationsDigest(reservations: readonly ImplementationReservation[]): string {
  return canonicalEvidenceDigest(canonicalReservations(reservations));
}

function canonicalReservations(reservations: readonly ImplementationReservation[]): readonly unknown[] {
  return reservations
    .map(schedulingReservation)
    .sort((left, right) => canonicalEvidenceDigest(left).localeCompare(canonicalEvidenceDigest(right)));
}

function schedulingReservation(reservation: ImplementationReservation): unknown {
  return {
    issueID: reservation.issueID,
    episodeID: reservation.episodeID ?? null,
    repository: reservation.repository,
    baseSHA: reservation.baseSHA,
    branch: reservation.branch,
    declaredDependencies: [...reservation.declaredDependencies].sort(),
    predictedChangedFiles: [...reservation.predictedChangedFiles].sort(),
    runState: reservation.runState,
    releasedAt: reservation.releasedAt ?? null,
  };
}
