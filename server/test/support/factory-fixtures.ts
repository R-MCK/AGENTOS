import {
  admissionSnapshotID,
  episodeID,
  implementationReservationID,
  isoTimestamp,
  issueID,
  runID,
} from "../../src/domain/ids.js";
import type {
  AdmissionSnapshot,
  ImplementationReservation,
  LinearIssueObservation,
} from "../../src/domain/factory-records.js";
import type { EligibleCandidate } from "../../src/domain/eligibility-policy.js";
import type { PollResult } from "../../src/factory/episode-tracker.js";

export const OBSERVED_AT = isoTimestamp("2026-08-16T09:00:00.000Z");

export function issue(
  overrides: Partial<LinearIssueObservation> = {},
): LinearIssueObservation {
  return {
    issueID: issueID("issue-1"),
    identifier: "FIL-1",
    teamID: "team-filecopia",
    projectID: "project-filecopia",
    labels: ["triaged"],
    assigneeID: null,
    statusType: "started",
    priority: 2,
    sourceRevision: "rev-1",
    observedAt: OBSERVED_AT,
    ...overrides,
  };
}

export function candidate(
  overrides: Partial<EligibleCandidate> = {},
): EligibleCandidate {
  return {
    ...issue(overrides),
    eligibilityStartedAt: OBSERVED_AT,
    ...overrides,
  };
}

export function poll(overrides: Partial<PollResult> = {}): PollResult {
  return { complete: true, ...overrides };
}

export function admissionSnapshot(
  overrides: Partial<AdmissionSnapshot> = {},
): AdmissionSnapshot {
  return {
    id: admissionSnapshotID("snapshot-1"),
    issueID: issueID("issue-1"),
    episodeID: episodeID(1),
    frozenAt: OBSERVED_AT,
    sourceRevision: "revision-1",
    sourceDigest: "source-digest-1",
    repository: "filecopia/dms",
    baseSHA: "base-sha-1",
    policyDigest: "policy-digest-1",
    checks: [{ name: "ownership", outcome: "PASS" }],
    predictedChangedFiles: [],
    ...overrides,
  };
}

export function implementationReservation(
  overrides: Partial<ImplementationReservation> = {},
): ImplementationReservation {
  return {
    id: implementationReservationID("reservation-1"),
    issueID: issueID("issue-2"),
    episodeID: episodeID(2),
    runID: runID("run-2"),
    repository: "filecopia/dms",
    baseSHA: "base-sha-1",
    branch: "codex/FIL-2-policy",
    worktree: "/worktrees/FIL-2",
    declaredDependencies: [],
    predictedChangedFiles: [],
    runState: "preparing",
    reservedAt: OBSERVED_AT,
    ...overrides,
  };
}
