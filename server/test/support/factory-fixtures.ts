import { isoTimestamp, issueID } from "../../src/domain/ids.js";
import type { LinearIssueObservation } from "../../src/domain/factory-records.js";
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
