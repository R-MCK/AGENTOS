import type { LinearIssueObservation } from "./factory-records.js";
import type { ISOTimestamp } from "./ids.js";

/** The configured FileCopia scope for the shadow foundation. */
export const FILECOPIA_TEAM_ID = "team-filecopia";
export const FILECOPIA_PROJECT_ID = "project-filecopia";

export type EligibilityDecision = Readonly<{
  eligible: boolean;
  reason?: "eligible" | "outside_filecopia" | "missing_triaged_label" | "assigned" | "terminal";
}>;

export type EligibilityPolicyOptions = Readonly<{
  teamID?: string;
  projectID?: string;
}>;

export type EligibleCandidate = Pick<LinearIssueObservation, "identifier" | "priority"> &
  Readonly<{
    eligibilityStartedAt: ISOTimestamp;
  }>;

const TERMINAL_STATUS_TYPES = new Set([
  "completed",
  "canceled",
  "cancelled",
  "closed",
  "archived",
  "duplicate",
]);

export function evaluateEligibility(
  issue: LinearIssueObservation,
  options: EligibilityPolicyOptions = {},
): EligibilityDecision {
  if (issue.teamID !== (options.teamID ?? FILECOPIA_TEAM_ID)) {
    return { eligible: false, reason: "outside_filecopia" };
  }

  if (issue.projectID !== (options.projectID ?? FILECOPIA_PROJECT_ID)) {
    return { eligible: false, reason: "outside_filecopia" };
  }

  if (!issue.labels.includes("triaged")) {
    return { eligible: false, reason: "missing_triaged_label" };
  }

  if (issue.assigneeID !== null) {
    return { eligible: false, reason: "assigned" };
  }

  if (TERMINAL_STATUS_TYPES.has(issue.statusType)) {
    return { eligible: false, reason: "terminal" };
  }

  return { eligible: true, reason: "eligible" };
}

/**
 * Linear priority numbers are ordered from 1 (urgent) through 4 (low); no
 * priority is represented by null and sorts after explicitly prioritised work.
 */
export function compareEligibleCandidates(
  a: EligibleCandidate,
  b: EligibleCandidate,
): number {
  const priorityDifference = priorityRank(a.priority) - priorityRank(b.priority);
  if (priorityDifference !== 0) {
    return priorityDifference;
  }

  if (a.eligibilityStartedAt < b.eligibilityStartedAt) return -1;
  if (a.eligibilityStartedAt > b.eligibilityStartedAt) return 1;

  if (a.identifier < b.identifier) return -1;
  if (a.identifier > b.identifier) return 1;
  return 0;
}

function priorityRank(priority: number | null): number {
  return priority === null || !Number.isFinite(priority) ? Number.POSITIVE_INFINITY : priority;
}
