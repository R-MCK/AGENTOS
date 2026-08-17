import { canonicalEvidenceDigest } from "./admission-reviewer.js";
import type { ISOTimestamp, ShadowEvaluationID } from "./ids.js";

/** Stable, canonical facts that identify one source-poll observation set. */
export type SourcePollIdentityInput = Readonly<{
  scope: "filecopia";
  observedAt: ISOTimestamp;
  complete: boolean;
  observedIssueCount: number;
  observationSetDigest: string;
  evaluationID?: ShadowEvaluationID | null;
}>;

/**
 * Derives a replay-safe opaque identity from source facts only. The source
 * scope is explicit so an identity cannot accidentally cross factory bounds.
 */
export function canonicalSourcePollID(input: SourcePollIdentityInput): string {
  return `source-poll:${canonicalEvidenceDigest({
    scope: input.scope,
    observedAt: input.observedAt,
    complete: input.complete,
    observedIssueCount: input.observedIssueCount,
    observationSetDigest: input.observationSetDigest,
    evaluationID: input.evaluationID ?? null,
  })}`;
}
