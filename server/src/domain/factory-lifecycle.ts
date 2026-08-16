import type { EligibilityEpisodeID, LinearIssueID } from "./ids.js";
import type { FactoryRunState } from "./factory-records.js";

export type { EvidenceOutcome, FactoryRunState } from "./factory-records.js";

/**
 * Explicit lifecycle policy. A missing edge is intentional: terminal states and
 * post-PR human decisions have no automated transition out of them.
 */
export const RUN_TRANSITIONS: Readonly<Record<FactoryRunState, ReadonlySet<FactoryRunState>>> = {
  observed: new Set(["reviewing", "needs_attention", "cancelled", "failed", "lost"]),
  reviewing: new Set(["queued", "needs_attention", "awaiting_input", "cancelled", "failed", "lost"]),
  queued: new Set(["preparing", "needs_attention", "cancelled", "lost"]),
  preparing: new Set(["running", "needs_attention", "failed", "cancelled", "lost"]),
  running: new Set(["validating", "needs_attention", "failed", "cancelled", "lost"]),
  validating: new Set(["remediating", "publishing_pr", "needs_attention", "failed", "cancelled", "lost"]),
  remediating: new Set(["running", "validating", "needs_attention", "failed", "cancelled", "lost"]),
  publishing_pr: new Set(["ready_for_human", "needs_attention", "failed", "cancelled", "lost"]),
  ready_for_human: new Set(),
  needs_attention: new Set(["reviewing", "awaiting_input", "cancelled", "failed", "lost"]),
  awaiting_input: new Set(["reviewing", "needs_attention", "cancelled", "failed", "lost"]),
  failed: new Set(),
  cancelled: new Set(),
  lost: new Set(),
};

export function admissionKey(issue: LinearIssueID, episode: EligibilityEpisodeID): string {
  return `linear:${issue}:${episode}`;
}

export function transitionRun(current: FactoryRunState, next: FactoryRunState): FactoryRunState {
  if (!RUN_TRANSITIONS[current].has(next)) {
    throw new Error(`illegal factory run transition: ${current} -> ${next}`);
  }

  return next;
}
