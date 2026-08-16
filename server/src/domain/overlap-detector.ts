import type { AdmissionFinding, AdmissionSnapshot, ImplementationReservation } from "./factory-records.js";

export type OverlapDecision = Readonly<{
  overlaps: boolean;
  findings: readonly AdmissionFinding[];
}>;

/**
 * Compares a frozen candidate with current implementation reservations. A
 * released reservation is historical evidence rather than a live blocker.
 */
export function evaluateOverlap(
  snapshot: AdmissionSnapshot,
  active: readonly ImplementationReservation[],
): OverlapDecision {
  const findings = active
    .filter((reservation) => reservation.releasedAt === null || reservation.releasedAt === undefined)
    .flatMap((reservation) => overlapFindings(snapshot, reservation));

  return { overlaps: findings.length > 0, findings };
}

function overlapFindings(
  snapshot: AdmissionSnapshot,
  reservation: ImplementationReservation,
): readonly AdmissionFinding[] {
  const findings: AdmissionFinding[] = [];

  if (hasDependencyConflict(snapshot, reservation)) {
    findings.push(overlapFinding("active_dependency", reservation, "Candidate and active implementation are dependency-related."));
  }

  if (sameRepository(snapshot, reservation) && snapshot.activeBranchOwner?.trim() === reservation.branch.trim()) {
    findings.push(overlapFinding("branch_owner", reservation, "Candidate branch ownership is held by an active implementation."));
  }

  if (sameRepository(snapshot, reservation) && hasPathConflict(snapshot.predictedChangedFiles, reservation.predictedChangedFiles)) {
    findings.push(overlapFinding("predicted_path_overlap", reservation, "Predicted changed files overlap an active implementation."));
  }

  return findings;
}

function sameRepository(snapshot: AdmissionSnapshot, reservation: ImplementationReservation): boolean {
  return snapshot.repository === reservation.repository;
}

function hasDependencyConflict(snapshot: AdmissionSnapshot, reservation: ImplementationReservation): boolean {
  return (snapshot.dependencies ?? []).some((dependency) => dependency === reservation.issueID)
    || reservation.declaredDependencies.some((dependency) => dependency === snapshot.issueID);
}

function hasPathConflict(candidatePaths: readonly string[], reservedPaths: readonly string[]): boolean {
  return candidatePaths.some((candidatePath) => reservedPaths.some((reservedPath) => {
    const candidate = normalizeRepositoryPath(candidatePath);
    const reserved = normalizeRepositoryPath(reservedPath);
    return candidate.length > 0
      && reserved.length > 0
      && (candidate === reserved || candidate.startsWith(`${reserved}/`) || reserved.startsWith(`${candidate}/`));
  }));
}

function normalizeRepositoryPath(path: string): string {
  const segments: string[] = [];
  for (const segment of path.trim().replaceAll("\\", "/").split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join("/");
}

function overlapFinding(name: string, reservation: ImplementationReservation, summary: string): AdmissionFinding {
  return {
    name,
    outcome: "FAIL",
    code: "semantic_overlap",
    severity: "error",
    summary,
    evidence: [reservation.id, reservation.issueID, reservation.runID],
  };
}
