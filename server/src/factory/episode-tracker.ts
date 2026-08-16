import { admissionKey } from "../domain/factory-lifecycle.js";
import type { EligibilityEpisode, LinearIssueObservation } from "../domain/factory-records.js";
import { evaluateEligibility } from "../domain/eligibility-policy.js";
import { episodeID } from "../domain/ids.js";
import type { EligibilityEpisodeID } from "../domain/ids.js";

export type PollResult = Readonly<{
  complete: boolean;
}>;

export type EpisodeTransition =
  | { kind: "open"; episode: EligibilityEpisode }
  | { kind: "continue"; episode: EligibilityEpisode }
  | { kind: "close"; episodeID: EligibilityEpisodeID; endedAt: string }
  | { kind: "none"; reason: "ineligible" | "poll_incomplete" };

/**
 * Computes the next episode command without writing storage. An incomplete
 * source poll is deliberately authoritative for neither opening nor closing.
 */
export function trackEpisode(
  observation: LinearIssueObservation,
  previous: EligibilityEpisode | null,
  poll: PollResult,
): EpisodeTransition {
  if (!poll.complete) {
    return { kind: "none", reason: "poll_incomplete" };
  }

  const eligibility = evaluateEligibility(observation);
  const active = previous !== null && previous.endedAt === null;

  if (!eligibility.eligible) {
    if (!active || previous === null) {
      return { kind: "none", reason: "ineligible" };
    }

    return {
      kind: "close",
      episodeID: previous.id,
      endedAt: observation.observedAt,
    };
  }

  if (active && previous !== null) {
    return { kind: "continue", episode: previous };
  }

  const nextID = episodeID((previous?.id ?? 0) + 1);
  const episode: EligibilityEpisode = {
    id: nextID,
    issueID: observation.issueID,
    sourceRevision: observation.sourceRevision,
    startedAt: observation.observedAt,
    endedAt: null,
    admissionKey: admissionKey(observation.issueID, nextID),
  };

  return { kind: "open", episode };
}
