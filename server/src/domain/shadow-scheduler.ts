import {
  canonicalEvidenceDigest,
  evaluateAdmission,
  type AdmissionReviewResult,
} from "./admission-reviewer.js";
import { evaluateOverlap, type OverlapDecision } from "./overlap-detector.js";
import type {
  AdmissionFinding,
  AdmissionSnapshot,
  EvidenceOutcome,
  ImplementationReservation,
} from "./factory-records.js";
import {
  implementationReservationID,
  runID,
  type EligibilityEpisodeID,
  type LinearIssueID,
} from "./ids.js";

export type ShadowScheduleInput = Readonly<{
  snapshots: readonly AdmissionSnapshot[];
  activeReservations: readonly ImplementationReservation[];
  capacity: number;
}>;

export type ShadowScheduleDecision = Readonly<{
  issueID: LinearIssueID;
  episodeID: EligibilityEpisodeID;
  outcome: EvidenceOutcome;
  action: "would_dispatch" | "hold" | "needs_attention";
  hypotheticalSlot: number | null;
  evidenceDigest: string;
  findings: readonly AdmissionFinding[];
  reason: "admission_not_dispatchable" | "semantic_overlap" | "capacity_exhausted" | null;
}>;

export type ShadowSchedule = Readonly<{
  capacity: number;
  activeImplementationCount: number;
  decisions: readonly ShadowScheduleDecision[];
}>;

/**
 * Produces shadow-only dispatch decisions. Reservations are the sole source of
 * occupied slots; reviewing and held snapshots only receive a decision. The
 * input order is the deterministic Task-3 eligibility order.
 */
export function buildShadowSchedule(input: ShadowScheduleInput): ShadowSchedule {
  assertCapacity(input.capacity);

  const activeImplementationCount = input.activeReservations.filter(
    isCapacityConsuming,
  ).length;
  const batchReservations = input.snapshots.map((snapshot) => ({
    snapshotID: snapshot.id,
    reservation: provisionalReservation(snapshot),
  }));
  const provisionalReservations: ImplementationReservation[] = [];
  let dispatched = 0;

  const decisions = input.snapshots.map((snapshot) => {
      const admission = evaluateAdmission(snapshot);
      if (!admission.dispatchable) {
        return scheduleDecision(snapshot, admission, null, "needs_attention", null, "admission_not_dispatchable");
      }

      // A dependency prevents the dependent candidate, not the prerequisite,
      // from receiving a hypothetical slot. Looking only at this snapshot's
      // declared dependencies preserves that direction during a fresh batch.
      const batchDependencyFindings = evaluateOverlap(
        snapshot,
        batchReservations
          .filter((candidate) => candidate.snapshotID !== snapshot.id)
          .filter((candidate) => (snapshot.dependencies ?? []).includes(candidate.reservation.issueID))
          .map((candidate) => candidate.reservation),
      ).findings.filter((finding) => finding.name === "active_dependency");
      if (batchDependencyFindings.length > 0) {
        return scheduleDecision(
          snapshot,
          admission,
          { overlaps: true, findings: batchDependencyFindings },
          "hold",
          null,
          "semantic_overlap",
        );
      }

      const overlap = evaluateOverlap(snapshot, [...input.activeReservations, ...provisionalReservations]);
      if (overlap.overlaps) {
        return scheduleDecision(snapshot, admission, overlap, "hold", null, "semantic_overlap");
      }

      if (activeImplementationCount + dispatched >= input.capacity) {
        return scheduleDecision(snapshot, admission, overlap, "hold", null, "capacity_exhausted");
      }

      dispatched += 1;
      provisionalReservations.push(provisionalReservation(snapshot));
      return scheduleDecision(snapshot, admission, overlap, "would_dispatch", activeImplementationCount + dispatched, null);
    });

  return { capacity: input.capacity, activeImplementationCount, decisions };
}

function assertCapacity(capacity: number): void {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 3) {
    throw new Error("shadow scheduling capacity must be an integer from 1 through 3");
  }
}

function isCapacityConsuming(reservation: ImplementationReservation): boolean {
  return (reservation.releasedAt === null || reservation.releasedAt === undefined)
    && (reservation.runState === "preparing" || reservation.runState === "running");
}

function scheduleDecision(
  snapshot: AdmissionSnapshot,
  admission: AdmissionReviewResult,
  overlap: OverlapDecision | null,
  action: ShadowScheduleDecision["action"],
  hypotheticalSlot: number | null,
  reason: ShadowScheduleDecision["reason"],
): ShadowScheduleDecision {
  const findings = [...admission.findings, ...(overlap?.findings ?? [])];
  return {
    issueID: snapshot.issueID,
    episodeID: snapshot.episodeID,
    outcome: admission.outcome,
    action,
    hypotheticalSlot,
    evidenceDigest: canonicalEvidenceDigest({ admission: admission.evidenceDigest, findings, reason }),
    findings,
    reason,
  };
}

function provisionalReservation(snapshot: AdmissionSnapshot): ImplementationReservation {
  return {
    id: implementationReservationID(`shadow:${snapshot.id}`),
    issueID: snapshot.issueID,
    episodeID: snapshot.episodeID,
    runID: runID(`shadow:${snapshot.issueID}:${snapshot.episodeID}`),
    repository: snapshot.repository,
    baseSHA: snapshot.baseSHA,
    branch: `shadow:${snapshot.issueID}`,
    worktree: "shadow-schedule",
    declaredDependencies: snapshot.dependencies ?? [],
    predictedChangedFiles: snapshot.predictedChangedFiles,
    runState: "preparing",
    reservedAt: snapshot.frozenAt,
  };
}
